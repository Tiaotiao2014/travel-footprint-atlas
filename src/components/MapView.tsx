import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AttributionControl,
  Map as MLMap,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadCountyGeo, loadPrefGeo, type FeatureCollection } from '../lib/data';
import { bboxOfKeys, bboxOfPrefixed, type BBox } from '../lib/geo';
import { useAsync, useLit } from '../lib/hooks';
import {
  CHINA,
  cityGeoFile,
  codeOf,
  countyGeoFileForArea,
  levelOf,
  provinceGeoFile,
  type Level,
} from '../lib/keys';
import { BASEMAP_STYLE_URL, getSettings, useRefreshStatus, useSettings, type BasemapId } from '../lib/settings';
import { useBootStore, useUI } from '../lib/store';

// MapLibre v6 以独立模块 worker 运行；显式指定 URL，避免打包器改写 import.meta.url 后找不到 worker
setWorkerUrl(maplibreWorkerUrl);

const FALLBACK_STYLE = {
  version: 8,
  name: 'paper-fallback',
  sources: {},
  layers: [{ id: 'paper', type: 'background', paint: { 'background-color': '#e9e2d2' } }],
} as unknown as StyleSpecification;

const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

const SEAL = '#c0392a';
const SEAL_DEEP = '#8e2a1b';
const INK_LINE = '#6d6453';

type Mode = 'world' | 'prov' | 'pref' | 'county';


/** 按设置中的底图 id 取样式；paper 或网络失败时回退到内置纸面样式 */
async function loadStyleFor(id: BasemapId): Promise<StyleSpecification> {
  const url = BASEMAP_STYLE_URL[id];
  if (!url) return FALLBACK_STYLE;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 7000);
    const r = await fetch(url, { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (!r.ok) throw new Error('style ' + r.status);
    return (await r.json()) as StyleSpecification;
  } catch {
    return FALLBACK_STYLE;
  }
}

function fillLayer(id: string, source: string): Record<string, unknown> {
  return {
    id,
    type: 'fill',
    source,
    paint: {
      'fill-color': SEAL,
      'fill-opacity': [
        'case',
        ['boolean', ['feature-state', 's'], false],
        ['case', ['boolean', ['feature-state', 'v'], false], 0.9, 0.17],
        ['boolean', ['feature-state', 'v'], false],
        0.8,
        0,
      ],
      'fill-opacity-transition': { duration: 300, delay: 0 },
    },
  };
}

function lineLayer(id: string, source: string): Record<string, unknown> {
  return {
    id,
    type: 'line',
    source,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': [
        'case',
        ['boolean', ['feature-state', 's'], false],
        SEAL_DEEP,
        ['boolean', ['feature-state', 'v'], false],
        SEAL_DEEP,
        INK_LINE,
      ],
      'line-opacity': [
        'case',
        ['boolean', ['feature-state', 's'], false],
        1,
        ['boolean', ['feature-state', 'v'], false],
        0.9,
        0.5,
      ],
      'line-width': [
        'case',
        ['boolean', ['feature-state', 's'], false],
        2.4,
        ['boolean', ['feature-state', 'v'], false],
        1.15,
        0.6,
      ],
    },
  };
}

/** 选中高亮：仅精确匹配，或选中乡镇/村时回溯点亮其所属区县（地图最细只画到区县） */
function isSelectedFeature(k: string, selKey: string | null): boolean {
  if (!selKey) return false;
  if (k === selKey) return true;
  const kl = levelOf(k);
  const sl = levelOf(selKey);
  if (sl !== 'town' && sl !== 'village' && sl !== 'xiaoqu') return false;
  const kc = codeOf(k);
  const sc = codeOf(selKey);
  if (kl === 'county') return kc === sc.slice(0, 6);
  if (kl === 'city') return kc === sc.slice(0, 4);
  return false;
}

export default function MapView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const projectionRef = useRef<'globe' | 'mercator' | null>('globe');
  const syncRef = useRef<() => void>(() => {});
  const activeLayerRef = useRef('world-fill');
  const lastFitRef = useRef('');
  const readyRef = useRef(false);
  const chinaModeRef = useRef(false);
  const appliedBasemapRef = useRef<BasemapId | null>(null);
  /** 底图切换后自增，驱动数据回填 / 显隐 / 要素状态重新应用 */
  const [styleEpoch, setStyleEpoch] = useState(0);

  const meta = useBootStore((s) => s.meta)!;
  const worldGeo = useBootStore((s) => s.worldGeo);
  const chinaGeo = useBootStore((s) => s.chinaGeo);
  const special = meta.special;

  const ctxKeys = useUI((s) => s.ctxKeys);
  const navigate = useUI((s) => s.navigate);
  const selectedKey = useUI((s) => s.selectedKey);
  const selectedKeyRef = useRef<string | null>(null);
  selectedKeyRef.current = selectedKey;
  const lit = useLit();
  const basemap = useSettings((s) => s.settings.basemap);
  const refreshEnabled = useSettings((s) => s.settings.refreshEnabled);
  const refreshIntervalSec = useSettings((s) => s.settings.refreshIntervalSec);

  const ctxSig = ctxKeys.join('/');
  const lastKey = ctxKeys.length ? ctxKeys[ctxKeys.length - 1] : null;
  const lvl: Level | null = lastKey ? levelOf(lastKey) : null;
  const code = lastKey ? codeOf(lastKey) : '';
  const chinaMode = !!lastKey && !(lvl === 'country' && lastKey !== CHINA);
  chinaModeRef.current = chinaMode;

  const prefFile = useMemo(() => {
    if (!chinaMode || !lvl || lvl === 'country') return null;
    if (special.municipalities.includes(code.slice(0, 2))) {
      return lvl === 'province' ? provinceGeoFile(code) : null;
    }
    return provinceGeoFile(code);
  }, [chinaMode, lvl, code, special]);

  const cityFile = useMemo(() => {
    if (!chinaMode || !lvl) return null;
    if (lvl === 'city') return cityGeoFile(code, special);
    if (lvl === 'county' || lvl === 'town' || lvl === 'village' || lvl === 'xiaoqu') return countyGeoFileForArea(code, special);
    return null;
  }, [chinaMode, lvl, code, special]);

  const prefState = useAsync(prefFile, loadPrefGeo);
  const countyState = useAsync(cityFile, loadCountyGeo);
  const geoLoading = prefState.loading || countyState.loading;

  const layerMode: Mode = useMemo(() => {
    if (!chinaMode) return 'world';
    if (lvl === 'country') return 'prov';
    if (lvl === 'province') return prefState.data ? 'pref' : 'prov';
    if (countyState.data) return 'county';
    if (prefState.data) return 'pref';
    return 'prov';
  }, [chinaMode, lvl, prefState.data, countyState.data]);

  // 当前可点击的图层只取最上层那一个，避免下层要素被误选
  activeLayerRef.current =
    layerMode === 'county' ? 'county-fill' : layerMode === 'pref' ? 'pref-fill' : layerMode === 'prov' ? 'cnprov-fill' : 'world-fill';

  /* ------------------------------ 地图初始化 ------------------------------ */
  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;
    appliedBasemapRef.current = getSettings().basemap;

    (async () => {
      const style = await loadStyleFor(getSettings().basemap);
      if (cancelled || !containerRef.current) return;
      const { worldGeo: wGeo, chinaGeo: cGeo } = useBootStore.getState();
      const map = new MLMap({
        container,
        style,
        center: [92, 24],
        zoom: 1.55,
        minZoom: 0.7,
        maxZoom: 11.5,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 0,
        fadeDuration: 100,
      });
      mapRef.current = map;

      const pick = (point: { x: number; y: number }): string | null => {
        const feats = map.queryRenderedFeatures([point.x, point.y], { layers: [activeLayerRef.current] });
        for (const f of feats) {
          const k = f.properties?.k;
          if (typeof k === 'string' && k) return k;
        }
        return null;
      };

      // 把足迹图层安装到当前样式上（幂等；底图切换后可重复调用）
      const installOverlays = () => {
        if (map.getSource('world')) return;
        map.addSource('world', {
          type: 'geojson',
          data: wGeo ?? EMPTY_FC,
          promoteId: 'k',
          attribution: 'Natural Earth · world-atlas',
        });
        map.addSource('cnprov', {
          type: 'geojson',
          data: cGeo ?? EMPTY_FC,
          promoteId: 'k',
          attribution: 'DataV.GeoAtlas',
        });
        map.addSource('pref', { type: 'geojson', data: EMPTY_FC, promoteId: 'k' });
        map.addSource('county', { type: 'geojson', data: EMPTY_FC, promoteId: 'k' });

        const layers: Array<Record<string, unknown>> = [
          fillLayer('world-fill', 'world'),
          lineLayer('world-line', 'world'),
          fillLayer('cnprov-fill', 'cnprov'),
          lineLayer('cnprov-line', 'cnprov'),
          fillLayer('pref-fill', 'pref'),
          lineLayer('pref-line', 'pref'),
          fillLayer('county-fill', 'county'),
          lineLayer('county-line', 'county'),
        ];
        for (const l of layers) {
          map.addLayer(l as never);
        }
        for (const id of ['cnprov-fill', 'cnprov-line', 'pref-fill', 'pref-line', 'county-fill', 'county-line']) {
          map.setLayoutProperty(id, 'visibility', 'none');
        }
      };

      const onLoad = () => {
        if (cancelled) return;
        try {
          map.setProjection({ type: 'globe' });
        } catch {
          /* 旧渲染环境不支持球体时忽略 */
        }
        projectionRef.current = 'globe';
        installOverlays();

        map.on('click', (e: MapMouseEvent) => {
          useUI.getState().select(pick(e.point));
        });
        map.on('mousemove', (e: MapMouseEvent) => {
          const hit = pick(e.point);
          map.getCanvas().style.cursor = hit ? 'pointer' : '';
        });
        map.on('idle', () => syncRef.current());
        map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

        // 底图切换（setStyle）触发：重建图层，并让各 effect 重新写入数据 / 显隐 / 投影 / 要素状态
        map.on('style.load', () => {
          if (!readyRef.current) return;
          // 按当前视图直接恢复投影，避免切换/刷新时球体与平面来回闪
          const proj = chinaModeRef.current ? 'mercator' : 'globe';
          try {
            map.setProjection({ type: proj });
          } catch {
            /* ignore */
          }
          projectionRef.current = proj;
          installOverlays();
          setStyleEpoch((n) => n + 1);
        });

        readyRef.current = true;
        setReady(true);
      };

      if (map.loaded() && map.isStyleLoaded()) onLoad();
      else map.once('load', onLoad);
    })();

    return () => {
      cancelled = true;
      readyRef.current = false;
      const m = mapRef.current;
      mapRef.current = null;
      setReady(false);
      if (m) m.remove();
    };
  }, []);

  /* -------------------------------- 底图切换 -------------------------------- */
  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    if (!map) return;
    if (appliedBasemapRef.current === basemap) return;
    appliedBasemapRef.current = basemap;
    let stale = false;
    (async () => {
      const style = await loadStyleFor(basemap);
      if (stale || mapRef.current !== map) return;
      // style.load 事件里会重装足迹图层并回填状态
      map.setStyle(style, { diff: false });
    })();
    return () => {
      stale = true;
    };
  }, [ready, basemap]);

  /* ------------------------------ 定时自动刷新 ------------------------------ */
  useEffect(() => {
    if (!ready || !refreshEnabled) return;
    let busy = false;
    const timer = window.setInterval(async () => {
      // 仅在联网时刷新；离线时跳过本次，联网后仍按同一间隔继续
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const m = mapRef.current;
      if (!m || busy) return;
      busy = true;
      try {
        const style = await loadStyleFor(getSettings().basemap);
        if (mapRef.current !== m) return;
        // setStyle 触发 style.load → 重装图层、回填足迹状态；镜头位置保持不变
        m.setStyle(style, { diff: false });
        useRefreshStatus.getState().markRefreshed();
      } finally {
        busy = false;
      }
    }, Math.max(5, refreshIntervalSec) * 1000);
    return () => window.clearInterval(timer);
  }, [ready, refreshEnabled, refreshIntervalSec]);

  /* --------------------------- 边界数据写入 source --------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('pref') as GeoJSONSource | undefined)?.setData(prefState.data ?? EMPTY_FC);
    map.once('idle', () => syncRef.current());
  }, [ready, prefState.data, styleEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('county') as GeoJSONSource | undefined)?.setData(countyState.data ?? EMPTY_FC);
    map.once('idle', () => syncRef.current());
  }, [ready, countyState.data, styleEpoch]);

  /* ----------------------------- 图层显隐 + 投影 ----------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const vis = (id: string, on: boolean) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    };
    vis('world-fill', layerMode === 'world');
    vis('world-line', layerMode === 'world');
    vis('cnprov-fill', layerMode === 'prov');
    vis('cnprov-line', layerMode !== 'world');
    vis('pref-fill', layerMode === 'pref');
    vis('pref-line', layerMode === 'pref');
    vis('county-fill', layerMode === 'county');
    vis('county-line', layerMode === 'county');

    const want = chinaMode ? 'mercator' : 'globe';
    if (projectionRef.current !== want) {
      try {
        map.setProjection({ type: want });
        projectionRef.current = want;
      } catch {
        /* ignore */
      }
    }
  }, [ready, layerMode, chinaMode, styleEpoch]);

  /* ------------------------------- 要素状态同步 ------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    const sync = () => {
      const m = mapRef.current;
      if (!m) return;
      const apply = (source: string, fc: FeatureCollection | null | undefined) => {
        if (!fc) return;
        for (const f of fc.features) {
          const k = f.properties?.k;
          if (typeof k !== 'string' || !k) continue;
          try {
            m.setFeatureState({ source, id: k }, { v: lit.has(k), s: isSelectedFeature(k, selectedKeyRef.current) });
          } catch {
            /* 数据尚未进入 source 时忽略，idle 后会重试 */
          }
        }
      };
      apply('world', worldGeo);
      apply('cnprov', chinaGeo);
      apply('pref', prefState.data);
      apply('county', countyState.data);
    };
    syncRef.current = sync;
    if (!map || !ready) return;
    sync();
  }, [ready, lit, lastKey, prefState.data, countyState.data, worldGeo, chinaGeo, styleEpoch]);

  // 选中项变化时重新着色
  useEffect(() => {
    syncRef.current();
  }, [selectedKey]);

  /* --------------------------------- 镜头移动 -------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || geoLoading) return;

    let fitSig: string;
    if (!chinaMode) fitSig = lastKey ? 'country:' + lastKey : 'world';
    else if (lvl === 'country') fitSig = 'china';
    else if (lvl === 'province') fitSig = 'prov:' + code;
    else if (lvl === 'city') fitSig = 'city:' + code;
    else fitSig = 'area:' + code.slice(0, 6);
    if (lastFitRef.current === fitSig) return;
    lastFitRef.current = fitSig;

    if (!chinaMode) {
      if (!lastKey) {
        map.easeTo({ center: [92, 24], zoom: 1.55, duration: 1100 });
      } else {
        const bb = bboxOfKeys(worldGeo, [lastKey]);
        if (bb) map.fitBounds(bb, { padding: 90, maxZoom: 4.2, duration: 1200 });
      }
      return;
    }

    let bb: BBox | null = null;
    let maxZoom = 8;
    let padding = 70;
    if (lvl === 'country') {
      bb = bboxOfPrefixed(chinaGeo, 'p:');
      maxZoom = 4.2;
      padding = 36;
    } else if (lvl === 'province') {
      bb = prefState.data ? bboxOfPrefixed(prefState.data) : bboxOfKeys(chinaGeo, [lastKey!]);
      maxZoom = 7.4;
    } else if (lvl === 'city') {
      bb = countyState.data ? bboxOfPrefixed(countyState.data) : prefState.data ? bboxOfKeys(prefState.data, ['m:' + code]) : null;
      maxZoom = 8.4;
    } else if (lvl === 'county') {
      bb = bboxOfKeys(countyState.data, ['a:' + code]) || bboxOfKeys(prefState.data, ['a:' + code]);
      maxZoom = 9.9;
    } else {
      const area6 = code.slice(0, 6);
      bb =
        bboxOfKeys(countyState.data, ['a:' + area6]) ||
        bboxOfKeys(prefState.data, ['a:' + area6]) ||
        bboxOfKeys(prefState.data, ['m:' + code.slice(0, 4)]);
      maxZoom = 10.3;
    }
    if (bb) map.fitBounds(bb, { padding, maxZoom, duration: 1200 });
  }, [ready, geoLoading, ctxSig]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------------------------- 控件 ---------------------------------- */
  const isWorld = !lastKey;

  return (
    <>
      <div ref={containerRef} className="map" />
      {!ready && (
        <div className="map-veil" aria-hidden="true">
          <span>正在铺开地图…</span>
        </div>
      )}

      <div className="map-controls">
        <div className="ctl-group" role="group" aria-label="视图范围">
          <button type="button" className={'ctl' + (isWorld ? ' is-active' : '')} onClick={() => navigate([], null)} title="回到全球视图">
            世界
          </button>
          <button
            type="button"
            className={'ctl' + (chinaMode ? ' is-active' : '')}
            onClick={() => navigate([CHINA], CHINA)}
            title="聚焦中国省市县"
          >
            中国
          </button>
        </div>
        <div className="ctl-group" role="group" aria-label="缩放">
          <button type="button" className="ctl round" onClick={() => mapRef.current?.zoomIn()} aria-label="放大" title="放大">
            +
          </button>
          <button type="button" className="ctl round" onClick={() => mapRef.current?.zoomOut()} aria-label="缩小" title="缩小">
            −
          </button>
        </div>
      </div>

      <div className="map-legend">
        <span>
          <i className="sw on" />
          已到访
        </span>
        <span>
          <i className="sw" />
          未到访
        </span>
        <span className="legend-credit">底图 OpenFreeMap · 边界 DataV.GeoAtlas / Natural Earth</span>
      </div>
    </>
  );
}
