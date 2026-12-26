import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AttributionControl,
  Map as MLMap,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadCountyGeo, loadPrefGeo, type FeatureCollection, type Poi } from '../lib/data';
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
import { getNode } from '../lib/registry';
import { BASEMAP_STYLE_URL, getSettings, useRefreshStatus, useSettings, type BasemapId } from '../lib/settings';
import { useBootStore, useUI } from '../lib/store';

// MapLibre v6 以独立模块 worker 运行；显式指定 URL，避免打包器改写 import.meta.url 后找不到 worker
setWorkerUrl(maplibreWorkerUrl);

const FALLBACK_STYLE = {
  version: 8,
  name: 'paper-fallback',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'paper', type: 'background', paint: { 'background-color': '#e9e2d2' } }],
} as unknown as StyleSpecification;

const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

const SEAL = '#c0392a';
const SEAL_DEEP = '#8e2a1b';
const INK_LINE = '#6d6453';

type Mode = 'world' | 'prov' | 'pref' | 'county';

/** 地标分类色（与图例一致） */
const POI_COLORS = { landmark: '#9a4a2c', nature: '#2f6b5e', heritage: '#8a672c' } as const;

function buildPoiFC(pois: Poi[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pois.map((p) => ({
      type: 'Feature',
      properties: { n: p.name, c: p.cat, t: p.tier },
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] as [number, number] },
    })),
  } as unknown as FeatureCollection;
}

/** 样式内首个符号层 id：地形晕渲插在它之前，避免盖住底图文字 */
function firstSymbolLayerId(map: MLMap): string | undefined {
  try {
    const layers = map.getStyle().layers || [];
    return layers.find((l) => l.type === 'symbol')?.id;
  } catch {
    return undefined;
  }
}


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
  const [bearing, setBearing] = useState(0);

  const meta = useBootStore((s) => s.meta)!;
  const worldGeo = useBootStore((s) => s.worldGeo);
  const chinaGeo = useBootStore((s) => s.chinaGeo);
  const centers = useBootStore((s) => s.centers);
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
        dragRotate: true,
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

      // 把底图叠加层安装到当前样式上（幂等；底图切换 / 自动刷新后可重复调用）
      // 内容：地形晕渲 → 水系 → 足迹面层 → 国界线 → 地标 / 兴趣点 → 已点亮区域注记
      const installOverlays = () => {
        if (map.getSource('world')) return;
        const boot = useBootStore.getState();
        const detail = boot.water ?? { rivers: EMPTY_FC, lakes: EMPTY_FC };
        const useTerrain =
          getSettings().basemap !== 'paper' && (typeof navigator === 'undefined' || navigator.onLine);

        // 1) 地形晕渲（AWS Terrain Tiles · terrarium）：插在底图首个符号层之前，不压底图标注
        if (useTerrain) {
          try {
            map.addSource('terrain-dem', {
              type: 'raster-dem',
              tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
              encoding: 'terrarium',
              tileSize: 256,
              maxzoom: 12,
              attribution: '地形 · AWS Terrain Tiles',
            });
            const beforeId = firstSymbolLayerId(map);
            const hill = {
              id: 'terrain-hillshade',
              type: 'hillshade',
              source: 'terrain-dem',
              paint: {
                'hillshade-exaggeration': 0.3,
                'hillshade-shadow-color': '#6d5b43',
                'hillshade-highlight-color': '#fdf8ec',
                'hillshade-accent-color': '#8a7355',
              },
            };
            if (beforeId) map.addLayer(hill as never, beforeId);
            else map.addLayer(hill as never);
          } catch {
            /* 不支持 DEM 的样式 / 环境直接跳过地形晕渲 */
          }
        }

        // 2) 水系：Natural Earth 50m 河流 / 湖泊
        map.addSource('rivers', { type: 'geojson', data: detail.rivers, attribution: '水系 · Natural Earth' });
        map.addSource('lakes', { type: 'geojson', data: detail.lakes, attribution: '湖泊 · Natural Earth' });
        map.addLayer({
          id: 'lakes-fill',
          type: 'fill',
          source: 'lakes',
          paint: { 'fill-color': '#b9d5e0', 'fill-opacity': 0.78 },
        } as never);
        map.addLayer({
          id: 'lakes-line',
          type: 'line',
          source: 'lakes',
          paint: { 'line-color': '#6f96a8', 'line-width': 0.6, 'line-opacity': 0.7 },
        } as never);
        map.addLayer({
          id: 'rivers-line',
          type: 'line',
          source: 'rivers',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#6a93a6',
            'line-opacity': 0.62,
            'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.35, 4, 0.8, 7, 1.5, 10, 2.4],
          },
        } as never);

        // 3) 足迹面层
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
          {
            id: 'china-border-line',
            type: 'line',
            source: 'world',
            filter: ['==', ['get', 'iso3'], 'CHN'],
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#43362a',
              'line-opacity': 0.85,
              'line-width': ['interpolate', ['linear'], ['zoom'], 2.5, 0.9, 4, 1.5, 8, 2.2],
            },
          },
        ];
        for (const l of layers) {
          map.addLayer(l as never);
        }
        for (const id of ['cnprov-fill', 'cnprov-line', 'pref-fill', 'pref-line', 'county-fill', 'county-line', 'china-border-line']) {
          map.setLayoutProperty(id, 'visibility', 'none');
        }

        // 4) 地标 / 兴趣点：一级（国家级 / 世界级）与世界 / 全国视图同现；二级在更近的层级出现
        map.addSource('pois', { type: 'geojson', data: buildPoiFC(boot.pois) });
        const poiDot = (id: string, tier: number, minzoom: number) => ({
          id,
          type: 'circle',
          source: 'pois',
          minzoom,
          filter: ['==', ['get', 't'], tier],
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.3, 1.9, 2.6, 2.4, 6, 3.4, 10, 4.6],
            'circle-color': [
              'match',
              ['get', 'c'],
              'landmark',
              POI_COLORS.landmark,
              'nature',
              POI_COLORS.nature,
              'heritage',
              POI_COLORS.heritage,
              '#6b5a44',
            ],
            'circle-stroke-color': '#fbf5e9',
            'circle-stroke-width': 1.1,
            'circle-opacity': 0.95,
          },
        });
        const poiLabel = (id: string, tier: number, minzoom: number) => ({
          id,
          type: 'symbol',
          source: 'pois',
          minzoom,
          filter: ['==', ['get', 't'], tier],
          layout: {
            'text-field': ['get', 'n'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 2.6, 10, 7, 11.5, 10, 12.5],
            'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.85,
            'text-padding': 2,
            'text-optional': true,
            'symbol-sort-key': ['get', 't'],
          },
          paint: {
            'text-color': '#3a2f22',
            'text-halo-color': '#fbf5e8',
            'text-halo-width': 1.8,
          },
        });
        for (const l of [
          poiDot('poi-dot-0', 0, 1.3),
          poiLabel('poi-label-0', 0, 1.3),
          poiDot('poi-dot-1', 1, 2.8),
          poiLabel('poi-label-1', 1, 2.8),
          poiDot('poi-dot-2', 2, 5.2),
          poiLabel('poi-label-2', 2, 5.2),
        ]) {
          map.addLayer(l as never);
        }

        // 5) 已点亮区域注记：省（1）> 市（2）> 区县（3），数据由 React 按 lit 计算后写入
        map.addSource('labels', { type: 'geojson', data: EMPTY_FC });
        const rankLabel = (id: string, rank: number, font: string, sizeExpr: unknown, color: string, minzoom: number) => ({
          id,
          type: 'symbol',
          source: 'labels',
          minzoom,
          filter: ['==', ['get', 'r'], rank],
          layout: {
            'text-field': ['get', 'n'],
            'text-font': [font],
            'text-size': sizeExpr,
            'text-padding': 2,
            'text-max-width': 8,
            'text-optional': true,
            'symbol-sort-key': ['get', 'r'],
          },
          paint: {
            'text-color': color,
            'text-halo-color': '#7a2318',
            'text-halo-width': 1.25,
          },
        });
        for (const l of [
          rankLabel('label-prov', 1, 'Noto Sans Bold', ['interpolate', ['linear'], ['zoom'], 3.2, 11.5, 6, 14.5], '#fff7ea', 3.2),
          rankLabel('label-city', 2, 'Noto Sans Regular', ['interpolate', ['linear'], ['zoom'], 5.2, 10.5, 8.5, 12.5], '#fff4e2', 5.2),
          rankLabel('label-county', 3, 'Noto Sans Regular', ['interpolate', ['linear'], ['zoom'], 7.6, 10, 10.5, 11.5], '#fff1dc', 7.6),
        ]) {
          map.addLayer(l as never);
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
        map.addControl(new ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');
        map.on('rotate', () => setBearing(map.getBearing()));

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

  /* --------------------------- 已点亮区域注记数据 --------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const src = map.getSource('labels') as GeoJSONSource | undefined;
    if (!src) return;
    const feats: Array<Record<string, unknown>> = [];
    for (const k of lit) {
      const p = k[0];
      if (p !== 'p' && p !== 'm' && p !== 'a') continue;
      const c = centers[k];
      const name = getNode(k)?.name;
      if (!c || !name) continue;
      feats.push({
        type: 'Feature',
        properties: { n: name, r: p === 'p' ? 1 : p === 'm' ? 2 : 3 },
        geometry: { type: 'Point', coordinates: c },
      });
    }
    src.setData({ type: 'FeatureCollection', features: feats } as never);
  }, [ready, lit, centers, styleEpoch]);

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
    vis('china-border-line', chinaMode);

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
        map.easeTo({ center: [92, 24], zoom: 1.55, bearing: 0, duration: 1100 });
      } else {
        const bb = bboxOfKeys(worldGeo, [lastKey]);
        if (bb) map.fitBounds(bb, { padding: 90, maxZoom: 4.2, bearing: 0, duration: 1200 });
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
    if (bb) map.fitBounds(bb, { padding, maxZoom, bearing: 0, duration: 1200 });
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
        <div className="ctl-group" role="group" aria-label="指北针">
          <button
            type="button"
            className="ctl round compass-btn"
            onClick={() => mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 450 })}
            title={`指北针 · 当前朝向 ${Math.round(((-bearing % 360) + 360) % 360)}° · 点击回正北（按住右键拖动可旋转）`}
            aria-label="指北针：点击回正北"
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style={{ transform: `rotate(${-bearing}deg)` }}>
              <circle cx="12" cy="12" r="9.3" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.45" />
              <path d="M12 2.8 14.7 12 12 10.85 9.3 12Z" fill="var(--seal)" />
              <path d="M12 21.2 9.3 12 12 13.15 14.7 12Z" fill="none" stroke="currentColor" strokeWidth="0.9" opacity="0.65" />
            </svg>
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

      <div className="map-legend" aria-label="图例">
        <div className="legend-row">
          <span>
            <i className="sw on" />
            已到访
          </span>
          <span>
            <i className="sw" />
            未到访
          </span>
          <span>
            <i className="sw sw-landmark" />
            人文地标
          </span>
          <span>
            <i className="sw sw-nature" />
            自然名胜
          </span>
          <span>
            <i className="sw sw-heritage" />
            历史古迹
          </span>
          <span>
            <i className="sw sw-river" />
            水系
          </span>
          <span>
            <i className="sw sw-relief" />
            地形晕渲
          </span>
        </div>
        <div className="legend-credit">底图 OpenFreeMap · 水系 / 国界 Natural Earth · 地形 AWS Terrain · 边界 DataV.GeoAtlas</div>
      </div>
    </>
  );
}
