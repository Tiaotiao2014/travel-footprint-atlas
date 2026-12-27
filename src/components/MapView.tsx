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
import {
  loadAdmin1,
  loadCountyGeo,
  loadPrefGeo,
  loadTowns,
  loadVillages,
  loadWorldPlaces,
  loadWorldRoads,
  type CountryLabel,
  type FeatureCollection,
  type Poi,
} from '../lib/data';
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
import {
  ensureOfflineProtocol,
  fetchStyleSmart,
  registerOfflineViewProvider,
  rewriteStyleToOffline,
  updateCachedStyle,
} from '../lib/offline';
import {
  BASEMAP_STYLE_URL,
  getSettings,
  localDateKey,
  markDailyRefreshDone,
  useRefreshStatus,
  useSettings,
  type BasemapId,
} from '../lib/settings';
import { useBootStore, useUI, useTrips } from '../lib/store';
import { useT, useLang, usesWesternNames } from '../lib/i18n';

// MapLibre v6 以独立模块 worker 运行；显式指定 URL，避免打包器改写 import.meta.url 后找不到 worker
setWorkerUrl(maplibreWorkerUrl);
// 离线底图协议（ofm://）：Cache Storage 优先，在线时回退网络
ensureOfflineProtocol();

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

type Mode = 'world' | 'admin1' | 'prov' | 'pref' | 'county';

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

/** 境外一级行政区标注点：取自 Natural Earth admin1 的 label 经纬度（px/py） */
function buildAdmin1PointsFC(fc: FeatureCollection | null | undefined): FeatureCollection {
  if (!fc) return EMPTY_FC;
  const features = [];
  for (const f of fc.features) {
    const p = f.properties || {};
    const x = p.px;
    const y = p.py;
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    features.push({
      type: 'Feature',
      properties: { n: p.n, e: p.e, lr: typeof p.lr === 'number' ? p.lr : 9 },
      geometry: { type: 'Point', coordinates: [x, y] },
    });
  }
  return { type: 'FeatureCollection', features } as unknown as FeatureCollection;
}

/** 世界国家标注点（首都 / 首要聚落，按国土面积排序优先大国） */
function buildCountryLabelsFC(labels: CountryLabel[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: labels.map((c) => ({
      type: 'Feature',
      properties: { n: c.n, e: c.e, w: c.w },
      geometry: { type: 'Point', coordinates: [c.lng, c.lat] },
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


/** 按设置中的底图 id 取样式；paper、离线且无缓存或网络失败时回退到内置纸面样式 */
async function loadStyleFor(id: BasemapId, fresh = false): Promise<StyleSpecification> {
  const url = BASEMAP_STYLE_URL[id];
  if (!url) return rewriteStyleToOffline(FALLBACK_STYLE);
  const style = await fetchStyleSmart(url, fresh);
  if (style) return rewriteStyleToOffline(style);
  return rewriteStyleToOffline(FALLBACK_STYLE);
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

/** 愿望清单描边层：对 feature-state.w 为真的要素叠加金色虚线，与足迹着色区分 */
function wishLayer(id: string, source: string): Record<string, unknown> {
  return {
    id,
    type: 'line',
    source,
    layout: { 'line-join': 'round', 'line-cap': 'round', visibility: 'none' },
    paint: {
      'line-color': '#c58b2a',
      // MapLibre 不允许在 filter 中使用 feature-state，改用透明度表达式
      'line-opacity': ['case', ['boolean', ['feature-state', 'w'], false], 0.95, 0],
      'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.7, 5, 2.4, 10, 3.2],
      'line-dasharray': [2.4, 1.7],
    },
  };
}

/** 选中高亮：精确匹配；或下级节点回溯高亮所属区县 / 地市（地图最细只画到区县，市级选中时高亮其下全部区县） */
function isSelectedFeature(k: string, selKey: string | null): boolean {
  if (!selKey) return false;
  if (k === selKey) return true;
  const kl = levelOf(k);
  const sl = levelOf(selKey);
  const kc = codeOf(k);
  const sc = codeOf(selKey);
  // 选中地市：当前最细层为其下属区县，需要整市高亮，否则市级上下文无任何着色
  if (kl === 'county' && sl === 'city') return kc.slice(0, 4) === sc.slice(0, 4);
  // 选中区县 / 乡镇 / 村 / 小区：高亮所属区县（区县边界缺失退回地市层时高亮所属地市）
  if (sl !== 'county' && sl !== 'town' && sl !== 'village' && sl !== 'xiaoqu') return false;
  if (kl === 'county') return kc === sc.slice(0, 6);
  if (kl === 'city') return kc === sc.slice(0, 4);
  return false;
}

export default function MapView() {
  const t = useT();
  const lang = useLang();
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
  const admin1Index = useBootStore((s) => s.admin1Index);
  const countryLabels = useBootStore((s) => s.countryLabels);
  const special = meta.special;

  const ctxKeys = useUI((s) => s.ctxKeys);
  const navigate = useUI((s) => s.navigate);
  const selectedKey = useUI((s) => s.selectedKey);
  const selectedKeyRef = useRef<string | null>(null);
  selectedKeyRef.current = selectedKey;
  const lit = useLit();
  const wishlist = useTrips((s) => s.wishlist);
  const basemap = useSettings((s) => s.settings.basemap);
  const refreshEnabled = useSettings((s) => s.settings.refreshEnabled);
  const showTowns = useSettings((s) => s.settings.showTowns);
  const showVillages = useSettings((s) => s.settings.showVillages);

  const ctxSig = ctxKeys.join('/');
  const lastKey = ctxKeys.length ? ctxKeys[ctxKeys.length - 1] : null;
  const lvl: Level | null = lastKey ? levelOf(lastKey) : null;
  const code = lastKey ? codeOf(lastKey) : '';
  // 只有中国语境（c:CHN / p / m / a / s / v / x）才切到平面投影；境外国家与境外一级行政区仍用球体
  const chinaMode = !!lastKey && (lastKey === CHINA || /^[pmasvx]:/.test(lastKey));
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

  // 境外一级行政区：上下文为有 Admin-1 数据的外国国家，或境外一级行政区本身
  const admin1Iso = useMemo(() => {
    if (!lastKey) return null;
    if (lastKey.startsWith('c:') && lastKey !== CHINA) {
      const iso = lastKey.slice(2);
      return (admin1Index[iso] ?? 0) > 0 ? iso : null;
    }
    if (lastKey.startsWith('r:')) {
      const iso = codeOf(lastKey).split(':')[0];
      return (admin1Index[iso] ?? 0) > 0 ? iso : null;
    }
    return null;
  }, [lastKey, admin1Index]);

  // 境外聚落点位与主要道路：按国家按需加载（不随启动加载）
  const foreignIso = useMemo(() => {
    if (!lastKey) return null;
    if (lastKey.startsWith('c:') && lastKey !== CHINA) return lastKey.slice(2);
    if (lastKey.startsWith('r:')) return codeOf(lastKey).split(':')[0];
    return null;
  }, [lastKey]);

  const prefState = useAsync(prefFile, loadPrefGeo);
  const countyState = useAsync(cityFile, loadCountyGeo);
  const admin1State = useAsync(admin1Iso, loadAdmin1);
  const placesState = useAsync(foreignIso, loadWorldPlaces);
  const roadsState = useAsync(foreignIso, loadWorldRoads);

  // 区县及以下上下文：加载当前区县的乡镇 / 街道与村 / 社区边界
  const boundaryCounty = useMemo(() => {
    if (!lastKey || !chinaMode) return null;
    if (lvl === 'county' || lvl === 'town' || lvl === 'village') return codeOf(lastKey).slice(0, 6);
    if (lvl === 'xiaoqu') return codeOf(lastKey).split(':')[0].slice(0, 6);
    return null;
  }, [lastKey, lvl, chinaMode]);
  const townsState = useAsync(boundaryCounty, loadTowns);
  const villagesState = useAsync(boundaryCounty, loadVillages);
  const geoLoading = prefState.loading || countyState.loading || admin1State.loading;

  const layerMode: Mode = useMemo(() => {
    if (!chinaMode) return admin1State.data?.features?.length ? 'admin1' : 'world';
    if (lvl === 'country') return 'prov';
    const hasPref = !!prefState.data?.features?.length;
    const hasCounty = !!countyState.data?.features?.length;
    if (lvl === 'province') return hasPref ? 'pref' : 'prov';
    if (hasCounty) return 'county';
    if (hasPref) return 'pref';
    return 'prov';
  }, [chinaMode, lvl, prefState.data, countyState.data, admin1State.data]);

  // 当前可点击的图层只取最上层那一个，避免下层要素被误选
  activeLayerRef.current =
    layerMode === 'county'
      ? 'county-fill'
      : layerMode === 'pref'
        ? 'pref-fill'
        : layerMode === 'prov'
          ? 'cnprov-fill'
          : layerMode === 'admin1'
            ? 'admin1-fill'
            : 'world-fill';

  /* ------------------------------ 离线包视野提供者 ------------------------------ */
  useEffect(() => {
    registerOfflineViewProvider(() => {
      const m = mapRef.current;
      if (!m) return { bounds: [-180, -58, 180, 85], zoom: 1.5 };
      const b = m.getBounds();
      return { bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: m.getZoom() };
    });
  }, []);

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
        // 优先拾取当前开启的基层边界（村界 > 乡镇界），再回退到主图层
        const read = (layers: string[]): string | null => {
          const feats = map.queryRenderedFeatures([point.x, point.y], { layers });
          for (const f of feats) {
            const k = f.properties?.k;
            if (typeof k === 'string' && k) return k;
          }
          return null;
        };
        for (const id of ['village-bounds-fill', 'town-bounds-fill']) {
          if (map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none') {
            const hit = read([id]);
            if (hit) return hit;
          }
        }
        return read([activeLayerRef.current]);
      };

      // 把底图叠加层安装到当前样式上（幂等；底图切换 / 自动刷新后可重复调用）
      // 内容：地形晕渲 → 水系 → 足迹面层 → 国界线 → 地标 / 兴趣点 → 已点亮区域注记
      const installOverlays = () => {
        if (map.getSource('world')) return;
        const boot = useBootStore.getState();
        const detail = boot.water ?? { rivers: EMPTY_FC, lakes: EMPTY_FC };
        const initLang = getSettings().language;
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
              attribution: 'Terrain · AWS Terrain Tiles',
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

        // 1.5) 境外道路（按国家按需写入 roads source；Natural Earth 10m 主要公路）
        map.addSource('roads', { type: 'geojson', data: EMPTY_FC, attribution: 'Roads · Natural Earth 10m' });
        const roadFilter = (min: number, max?: number) =>
          max == null ? ['>=', ['get', 'r'], min] : ['all', ['>=', ['get', 'r'], min], ['<=', ['get', 'r'], max]];
        map.addLayer({
          id: 'road-casing',
          type: 'line',
          source: 'roads',
          minzoom: 4.2,
          filter: roadFilter(3, 5),
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
          paint: {
            'line-color': '#f7f0e1',
            'line-opacity': 0.72,
            'line-width': ['interpolate', ['linear'], ['zoom'], 4.2, 0.7, 7, 1.8, 10, 3.2, 11.5, 4.0],
          },
        } as never);
        map.addLayer({
          id: 'road-major',
          type: 'line',
          source: 'roads',
          minzoom: 4.2,
          filter: roadFilter(3, 5),
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
          paint: {
            'line-color': '#b08f63',
            'line-opacity': 0.82,
            'line-width': ['interpolate', ['linear'], ['zoom'], 4.2, 0.4, 7, 1.15, 10, 2.2, 11.5, 2.8],
          },
        } as never);
        map.addLayer({
          id: 'road-secondary',
          type: 'line',
          source: 'roads',
          minzoom: 5.4,
          filter: roadFilter(6, 7),
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
          paint: {
            'line-color': '#b9a482',
            'line-opacity': 0.68,
            'line-width': ['interpolate', ['linear'], ['zoom'], 5.4, 0.35, 8, 1.0, 11, 1.9],
          },
        } as never);
        map.addLayer({
          id: 'road-local',
          type: 'line',
          source: 'roads',
          minzoom: 6.8,
          filter: roadFilter(8),
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
          paint: {
            'line-color': '#c7b79c',
            'line-opacity': 0.52,
            'line-width': ['interpolate', ['linear'], ['zoom'], 6.8, 0.3, 9.5, 0.85, 11.5, 1.35],
          },
        } as never);
        map.addLayer({
          id: 'road-label',
          type: 'symbol',
          source: 'roads',
          minzoom: 6.8,
          filter: ['all', ['has', 'n'], ['<=', ['get', 'r'], 7]],
          layout: {
            visibility: 'none',
            'symbol-placement': 'line',
            'text-field': ['get', 'n'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 6.8, 9, 10, 10.5],
            'symbol-spacing': 420,
            'text-max-angle': 30,
            'text-padding': 3,
            'text-optional': true,
          },
          paint: { 'text-color': '#6b5942', 'text-halo-color': '#fbf5e8', 'text-halo-width': 1.5 },
        } as never);

        // 2) 水系：Natural Earth 10m 河流 / 湖泊（分级线宽 + 名称标注）
        map.addSource('rivers', { type: 'geojson', data: detail.rivers, attribution: 'Water · Natural Earth 10m' });
        map.addSource('lakes', { type: 'geojson', data: detail.lakes, attribution: 'Lakes · Natural Earth 10m' });
        map.addLayer({
          id: 'lakes-fill',
          type: 'fill',
          source: 'lakes',
          paint: { 'fill-color': '#b9d5e0', 'fill-opacity': 0.76 },
        } as never);
        map.addLayer({
          id: 'lakes-line',
          type: 'line',
          source: 'lakes',
          paint: {
            'line-color': '#6f96a8',
            'line-opacity': 0.72,
            'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 6, 0.65, 10, 1.1],
          },
        } as never);
        map.addLayer({
          id: 'rivers-major',
          type: 'line',
          source: 'rivers',
          filter: ['<=', ['get', 'r'], 3],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#5b8fa3',
            'line-opacity': 0.7,
            'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.45, 4, 1.0, 7, 1.8, 10, 2.8, 11.5, 3.4],
          },
        } as never);
        map.addLayer({
          id: 'rivers-mid',
          type: 'line',
          source: 'rivers',
          minzoom: 3.2,
          filter: ['all', ['>=', ['get', 'r'], 4], ['<=', ['get', 'r'], 5]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#6a97a9',
            'line-opacity': 0.62,
            'line-width': ['interpolate', ['linear'], ['zoom'], 3.2, 0.45, 6, 1.0, 9, 1.8, 11.5, 2.4],
          },
        } as never);
        map.addLayer({
          id: 'rivers-minor',
          type: 'line',
          source: 'rivers',
          minzoom: 5.2,
          filter: ['>=', ['get', 'r'], 6],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#7da7b7',
            'line-opacity': 0.52,
            'line-width': ['interpolate', ['linear'], ['zoom'], 5.2, 0.4, 8, 0.85, 11, 1.6],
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
        map.addSource('admin1', { type: 'geojson', data: EMPTY_FC, promoteId: 'k', attribution: 'Admin-1 · Natural Earth' });
        map.addSource('admin1-points', { type: 'geojson', data: EMPTY_FC });
        map.addSource('country-labels', { type: 'geojson', data: buildCountryLabelsFC(boot.countryLabels) });

        const waterLabel = (id: string, source: string, filter: unknown, minzoom: number, sizeExpr: unknown, placement?: 'line', spacing?: number) => ({
          id,
          type: 'symbol',
          source,
          minzoom,
          filter,
          layout: {
            'text-field': initLang !== 'zh' && initLang !== 'zh-TW' ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'],
            'text-font': ['Noto Sans Regular'],
            'text-size': sizeExpr,
            ...(placement
              ? { 'symbol-placement': placement, 'symbol-spacing': spacing ?? 360, 'text-max-angle': 30 }
              : { 'text-max-width': 7 }),
            'text-padding': 3,
            'text-optional': true,
            ...(placement ? {} : { 'symbol-sort-key': ['get', 'r'] }),
          },
          paint: {
            'text-color': '#3f7186',
            'text-halo-color': '#f8f3e8',
            'text-halo-width': 1.5,
          },
        });

        const layers: Array<Record<string, unknown>> = [
          fillLayer('world-fill', 'world'),
          lineLayer('world-line', 'world'),
          fillLayer('cnprov-fill', 'cnprov'),
          lineLayer('cnprov-line', 'cnprov'),
          fillLayer('pref-fill', 'pref'),
          lineLayer('pref-line', 'pref'),
          fillLayer('county-fill', 'county'),
          lineLayer('county-line', 'county'),
          fillLayer('admin1-fill', 'admin1'),
          {
            id: 'admin1-line',
            type: 'line',
            source: 'admin1',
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
                0.92,
                0.74,
              ],
              'line-width': [
                'interpolate',
                ['linear'],
                ['zoom'],
                3,
                ['case', ['boolean', ['feature-state', 's'], false], 2.2, ['boolean', ['feature-state', 'v'], false], 1.5, 0.45],
                6,
                ['case', ['boolean', ['feature-state', 's'], false], 2.4, ['boolean', ['feature-state', 'v'], false], 1.6, 0.85],
                9,
                ['case', ['boolean', ['feature-state', 's'], false], 2.7, ['boolean', ['feature-state', 'v'], false], 1.8, 1.3],
              ],
            },
          },
          waterLabel('lake-label-major', 'lakes', ['all', ['has', 'n'], ['<=', ['get', 'r'], 3]], 3.8, ['interpolate', ['linear'], ['zoom'], 3.8, 9.5, 7, 11.5]),
          waterLabel('lake-label-minor', 'lakes', ['all', ['has', 'n'], ['>=', ['get', 'r'], 4]], 5.8, ['interpolate', ['linear'], ['zoom'], 5.8, 9, 9, 11]),
          waterLabel('river-label-major', 'rivers', ['all', ['has', 'n'], ['<=', ['get', 'r'], 3]], 4.0, ['interpolate', ['linear'], ['zoom'], 4, 9.5, 8, 11.5], 'line', 380),
          waterLabel('river-label-minor', 'rivers', ['all', ['has', 'n'], ['>=', ['get', 'r'], 4]], 6.4, ['interpolate', ['linear'], ['zoom'], 6.4, 9, 9.5, 11], 'line', 320),
          {
            id: 'admin1-label',
            type: 'symbol',
            source: 'admin1-points',
            minzoom: 3.1,
            layout: {
              'text-field': initLang !== 'zh' && initLang !== 'zh-TW' ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'],
              'text-font': ['Noto Sans Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 3.1, 9.5, 5.5, 11.5, 8.5, 13.5],
              'text-padding': 3,
              'text-max-width': 8,
              'text-optional': true,
              'symbol-sort-key': ['get', 'lr'],
            },
            paint: {
              'text-color': '#3f3324',
              'text-halo-color': '#fbf5ec',
              'text-halo-width': 1.6,
            },
          },
          {
            id: 'country-label',
            type: 'symbol',
            source: 'country-labels',
            minzoom: 0.9,
            maxzoom: 6.2,
            filter: ['<=', ['get', 'w'], -200000],
            layout: {
              'text-field': initLang !== 'zh' && initLang !== 'zh-TW' ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'],
              'text-font': ['Noto Sans Bold'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 0.9, 9.5, 2.6, 11.5, 4.6, 13.5],
              'text-max-width': 7,
              'text-letter-spacing': 0.04,
              'text-padding': 3,
              'text-optional': true,
              'symbol-sort-key': ['get', 'w'],
            },
            paint: {
              'text-color': '#4a3826',
              'text-halo-color': '#fbf5e8',
              'text-halo-width': 1.7,
              'text-halo-blur': 0.2,
            },
          },
          {
            id: 'country-label-minor',
            type: 'symbol',
            source: 'country-labels',
            minzoom: 3.2,
            maxzoom: 6.4,
            filter: ['>', ['get', 'w'], -200000],
            layout: {
              'text-field': initLang !== 'zh' && initLang !== 'zh-TW' ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'],
              'text-font': ['Noto Sans Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 3.2, 10, 4.6, 11.5, 6.2, 12.5],
              'text-max-width': 6,
              'text-padding': 3,
              'text-optional': true,
              'symbol-sort-key': ['get', 'w'],
            },
            paint: {
              'text-color': '#584836',
              'text-halo-color': '#fbf5e8',
              'text-halo-width': 1.5,
              'text-halo-blur': 0.2,
            },
          },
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
        for (const l of [wishLayer('wish-world', 'world'), wishLayer('wish-cnprov', 'cnprov'), wishLayer('wish-pref', 'pref'), wishLayer('wish-county', 'county'), wishLayer('wish-admin1', 'admin1')]) {
          map.addLayer(l as never);
        }
        for (const id of ['cnprov-fill', 'cnprov-line', 'pref-fill', 'pref-line', 'county-fill', 'county-line', 'admin1-fill', 'admin1-line', 'admin1-label', 'country-label', 'country-label-minor', 'china-border-line']) {
          map.setLayoutProperty(id, 'visibility', 'none');
        }

        // 3.5) 乡镇 / 街道与村 / 社区边界叠加层（进入区县后按开关显示）
        map.addSource('town-bounds', { type: 'geojson', data: EMPTY_FC, promoteId: 'k', attribution: 'Towns · Ruiduobao' });
        map.addSource('village-bounds', { type: 'geojson', data: EMPTY_FC, promoteId: 'k', attribution: 'Villages · generated from village points' });
        map.addLayer({
          id: 'village-bounds-fill',
          type: 'fill',
          source: 'village-bounds',
          paint: { 'fill-color': '#2f5d57', 'fill-opacity': 0.001 },
        } as never);
        map.addLayer({
          id: 'village-bounds-line',
          type: 'line',
          source: 'village-bounds',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#2f5d57',
            'line-opacity': 0.78,
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 11, 1.15, 13, 1.7],
            'line-dasharray': [2, 1.6],
          },
        } as never);
        map.addLayer({
          id: 'village-bounds-label',
          type: 'symbol',
          source: 'village-bounds',
          minzoom: 10.4,
          layout: {
            'text-field': ['get', 'n'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 10.4, 9.5, 13, 11.5],
            'text-padding': 3,
            'text-max-width': 7,
            'text-optional': true,
          },
          paint: { 'text-color': '#24524b', 'text-halo-color': '#fbf5e8', 'text-halo-width': 1.4 },
        } as never);
        map.addLayer({
          id: 'town-bounds-fill',
          type: 'fill',
          source: 'town-bounds',
          paint: { 'fill-color': '#8f6f36', 'fill-opacity': 0.001 },
        } as never);
        map.addLayer({
          id: 'town-bounds-line',
          type: 'line',
          source: 'town-bounds',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#8f6f36',
            'line-opacity': 0.92,
            'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.1, 11, 1.6, 13, 2.1],
            'line-dasharray': [4, 1.8],
          },
        } as never);
        map.addLayer({
          id: 'town-bounds-label',
          type: 'symbol',
          source: 'town-bounds',
          minzoom: 8.6,
          layout: {
            'text-field': ['get', 'n'],
            'text-font': ['Noto Sans Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 8.6, 10.5, 12, 12.5],
            'text-padding': 3,
            'text-max-width': 7,
            'text-optional': true,
          },
          paint: { 'text-color': '#6b4e22', 'text-halo-color': '#fbf5e8', 'text-halo-width': 1.5 },
        } as never);
        for (const id of [
          'village-bounds-fill',
          'village-bounds-line',
          'village-bounds-label',
          'town-bounds-fill',
          'town-bounds-line',
          'town-bounds-label',
        ]) {
          map.setLayoutProperty(id, 'visibility', 'none');
        }

        // 3.8) 境外聚落：按国家按需写入 places source（首都 / 大城市 / 一般城镇分级显示）
        map.addSource('places', { type: 'geojson', data: EMPTY_FC, attribution: 'Places · Natural Earth 10m' });
        const placeDot = (id: string, tier: number, minzoom: number, radius: number, color: string) => ({
          id,
          type: 'circle',
          source: 'places',
          minzoom,
          filter: ['==', ['get', 't'], tier],
          layout: { visibility: 'none' },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], minzoom, radius, 8, radius + 0.9, 11, radius + 1.6],
            'circle-color': color,
            'circle-stroke-color': '#fbf5e9',
            'circle-stroke-width': 1.1,
            'circle-opacity': 0.94,
          },
        });
        const placeLabel = (id: string, tier: number, minzoom: number, sizeExpr: unknown, font: string) => ({
          id,
          type: 'symbol',
          source: 'places',
          minzoom,
          filter: ['==', ['get', 't'], tier],
          layout: {
            visibility: 'none',
            'text-field': getSettings().language !== 'zh' && getSettings().language !== 'zh-TW' ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'],
            'text-font': [font],
            'text-size': sizeExpr,
            'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.95,
            'text-max-width': 8,
            'text-padding': 3,
            'text-optional': true,
            'symbol-sort-key': ['get', 'w'],
          },
          paint: {
            'text-color': tier === 0 ? '#3a2418' : '#463829',
            'text-halo-color': '#fbf5e8',
            'text-halo-width': tier === 0 ? 1.8 : 1.5,
          },
        });
        for (const l of [
          placeDot('place-dot-0', 0, 2.4, 2.8, '#8e2a1b'),
          placeDot('place-dot-1', 1, 4.0, 2.0, '#6b5a44'),
          placeDot('place-dot-2', 2, 5.4, 1.5, '#8a7a65'),
          placeLabel('place-label-0', 0, 2.2, ['interpolate', ['linear'], ['zoom'], 2.2, 10.5, 5, 12.5, 8.5, 14.5], 'Noto Sans Bold'),
          placeLabel('place-label-1', 1, 3.8, ['interpolate', ['linear'], ['zoom'], 3.8, 9.5, 6.5, 11.5, 9.5, 13], 'Noto Sans Regular'),
          placeLabel('place-label-2', 2, 5.3, ['interpolate', ['linear'], ['zoom'], 5.3, 9, 8, 10.8, 11, 12], 'Noto Sans Regular'),
        ]) {
          map.addLayer(l as never);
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
            'text-field': getSettings().language !== 'zh' && getSettings().language !== 'zh-TW' ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'],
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

  /* ------------------------------ 每日自动检查更新 ------------------------------ */
  // 按本地自然日计算：每天最多自动检查并下载一次新地图 / 更新数据；
  // 当天已执行后再次联网不重复，跨到次日后的首个联网时机再执行。
  useEffect(() => {
    if (!ready || !refreshEnabled) return;
    let busy = false;
    const maybeRun = async () => {
      if (busy) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const st = getSettings();
      if (!st.refreshEnabled) return;
      if (st.refreshLastDate === localDateKey()) return; // 今天已检查过
      busy = true;
      try {
        const at = Date.now();
        if (st.basemap === 'paper') {
          // 纸面底图不下载瓦片：视为已完成当日检查
          markDailyRefreshDone(at);
          useRefreshStatus.getState().markRefreshed(at);
          return;
        }
        const url = BASEMAP_STYLE_URL[st.basemap];
        if (!url) return;
        const fresh = await fetchStyleSmart(url, true);
        if (!fresh) return; // 网络失败不记录日期，稍后 / 恢复联网时重试
        const m = mapRef.current;
        if (!m) return;
        await updateCachedStyle(url, fresh);
        m.setStyle(rewriteStyleToOffline(fresh), { diff: false });
        markDailyRefreshDone(at);
        useRefreshStatus.getState().markRefreshed(at);
        useUI.getState().showToast({
          kind: 'info',
          title: t('每日地图更新完成'),
          sub: t('{date} · 今天不再重复检查', { date: localDateKey(new Date(at)) }),
        });
      } finally {
        busy = false;
      }
    };
    void maybeRun();
    const timer = window.setInterval(() => void maybeRun(), 60_000);
    const onOnline = () => void maybeRun();
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [ready, refreshEnabled]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('town-bounds') as GeoJSONSource | undefined)?.setData(townsState.data ?? EMPTY_FC);
    (map.getSource('village-bounds') as GeoJSONSource | undefined)?.setData(villagesState.data ?? EMPTY_FC);
  }, [ready, townsState.data, villagesState.data, styleEpoch]);

  /* --------------------------- 境外一级行政区数据写入 --------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('admin1') as GeoJSONSource | undefined)?.setData(admin1State.data ?? EMPTY_FC);
    (map.getSource('admin1-points') as GeoJSONSource | undefined)?.setData(buildAdmin1PointsFC(admin1State.data));
    map.once('idle', () => syncRef.current());
  }, [ready, admin1State.data, styleEpoch]);

  /* --------------------- 境外聚落 / 道路数据写入（按国按需） --------------------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('places') as GeoJSONSource | undefined)?.setData((placesState.data ?? EMPTY_FC) as never);
    (map.getSource('roads') as GeoJSONSource | undefined)?.setData((roadsState.data ?? EMPTY_FC) as never);
    map.once('idle', () => syncRef.current());
  }, [ready, placesState.data, roadsState.data, styleEpoch]);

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
    vis('admin1-fill', layerMode === 'admin1');
    vis('admin1-line', layerMode === 'admin1');
    vis('wish-world', layerMode === 'world');
    vis('wish-cnprov', layerMode === 'prov');
    vis('wish-pref', layerMode === 'pref');
    vis('wish-county', layerMode === 'county');
    vis('wish-admin1', layerMode === 'admin1');
    vis('admin1-label', layerMode === 'admin1' && !!admin1State.data);
    vis('country-label', !chinaMode && countryLabels.length > 0);
    vis('country-label-minor', !chinaMode && countryLabels.length > 0);
    const placesOn = !chinaMode && !!placesState.data?.features.length;
    for (const id of ['place-dot-0', 'place-dot-1', 'place-dot-2', 'place-label-0', 'place-label-1', 'place-label-2']) vis(id, placesOn);
    const roadsOn = !chinaMode && !!roadsState.data?.features.length;
    for (const id of ['road-casing', 'road-major', 'road-secondary', 'road-local', 'road-label']) vis(id, roadsOn);
    vis('china-border-line', chinaMode);
    const townsOn = !!boundaryCounty && showTowns && !!townsState.data?.features.length;
    const villagesOn = !!boundaryCounty && showVillages && !!villagesState.data?.features.length;
    vis('town-bounds-fill', townsOn);
    vis('town-bounds-line', townsOn);
    vis('town-bounds-label', townsOn);
    vis('village-bounds-fill', villagesOn);
    vis('village-bounds-line', villagesOn);
    vis('village-bounds-label', villagesOn);

    const want = chinaMode ? 'mercator' : 'globe';
    if (projectionRef.current !== want) {
      try {
        map.setProjection({ type: want });
        projectionRef.current = want;
      } catch {
        /* ignore */
      }
    }
  }, [ready, layerMode, chinaMode, admin1State.data, countryLabels, placesState.data, roadsState.data, boundaryCounty, showTowns, showVillages, townsState.data, villagesState.data, styleEpoch]);

  /* ------------------------------ 标注语言切换 ------------------------------ */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const useEn = usesWesternNames(lang);
    const bilingual = useEn ? ['coalesce', ['get', 'e'], ['get', 'n']] : ['get', 'n'];
    const named = ['get', 'n'];
    const set = (id: string, expr: unknown, fallback = true) => {
      if (!map.getLayer(id)) return;
      try {
        map.setLayoutProperty(id, 'text-field', expr as never);
      } catch {
        if (fallback) map.setLayoutProperty(id, 'text-field', named as never);
      }
    };
    for (const id of ['country-label', 'country-label-minor', 'admin1-label', 'place-label-0', 'place-label-1', 'place-label-2', 'lake-label-major', 'lake-label-minor']) {
      set(id, bilingual);
    }
    for (const id of ['river-label-major', 'river-label-minor', 'road-label']) set(id, named);
  }, [ready, lang, styleEpoch]);

  /* ------------------------------- 要素状态同步 ------------------------------- */
  useEffect(() => {
    const map = mapRef.current;
    const sync = () => {
      const m = mapRef.current;
      if (!m) return;
      const wishKeys = new Set(Object.keys(wishlist));
      const wishHere = (k: string): boolean => {
        if (wishKeys.has(k)) return true;
        if (k.startsWith('p:')) return wishKeys.has(CHINA);
        if (k.startsWith('m:')) return wishKeys.has('p:' + codeOf(k).slice(0, 2)) || wishKeys.has(CHINA);
        if (k.startsWith('a:')) return wishKeys.has('m:' + codeOf(k).slice(0, 4)) || wishKeys.has('p:' + codeOf(k).slice(0, 2)) || wishKeys.has(CHINA);
        if (k.startsWith('r:')) return wishKeys.has('c:' + codeOf(k).split(':')[0]);
        return false;
      };
      const apply = (source: string, fc: FeatureCollection | null | undefined) => {
        if (!fc) return;
        // 底图样式切换 / 重建期间 source 可能尚未装载，避免 setFeatureState 报错
        if (!m.getSource(source)) return;
        for (const f of fc.features) {
          const k = f.properties?.k;
          if (typeof k !== 'string' || !k) continue;
          // 区县层显示在市级上下文时，已盖章的地市也要让下属区县整体着色（地图最细只到区县）
          const litHere = lit.has(k) || (k.startsWith('a:') && lit.has('m:' + codeOf(k).slice(0, 4)));
          try {
            m.setFeatureState({ source, id: k }, { v: litHere, s: isSelectedFeature(k, selectedKeyRef.current), w: wishHere(k) });
          } catch {
            /* 数据尚未进入 source 时忽略，idle 后会重试 */
          }
        }
      };
      apply('world', worldGeo);
      apply('cnprov', chinaGeo);
      apply('pref', prefState.data);
      apply('county', countyState.data);
      apply('admin1', admin1State.data);
    };
    syncRef.current = sync;
    if (!map || !ready) return;
    sync();
  }, [ready, lit, wishlist, lastKey, prefState.data, countyState.data, admin1State.data, worldGeo, chinaGeo, styleEpoch]);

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
      } else if (lastKey.startsWith('r:')) {
        const iso = codeOf(lastKey).split(':')[0];
        const bb = bboxOfKeys(admin1State.data, [lastKey]) || bboxOfKeys(worldGeo, ['c:' + iso]);
        if (bb) map.fitBounds(bb, { padding: 56, maxZoom: 7.2, bearing: 0, duration: 1200 });
      } else {
        const bb = bboxOfKeys(worldGeo, [lastKey]);
        if (bb) map.fitBounds(bb, { padding: admin1Iso ? 44 : 72, maxZoom: admin1Iso ? 5.8 : 5.2, bearing: 0, duration: 1200 });
      }
      return;
    }

    let bb: BBox | null = null;
    let maxZoom = 8;
    let padding = 70;
    // 空 FeatureCollection 与缺失文件同等处理，避免镜头停在上一层或世界视图
    const prefFC = prefState.data?.features?.length ? prefState.data : null;
    const countyFC = countyState.data?.features?.length ? countyState.data : null;
    if (lvl === 'country') {
      bb = bboxOfPrefixed(chinaGeo, 'p:');
      maxZoom = 4.2;
      padding = 36;
    } else if (lvl === 'province') {
      bb = prefFC ? bboxOfPrefixed(prefFC) : bboxOfKeys(chinaGeo, [lastKey!]);
      maxZoom = 7.4;
    } else if (lvl === 'city') {
      bb = countyFC ? bboxOfPrefixed(countyFC) : prefFC ? bboxOfKeys(prefFC, ['m:' + code]) : null;
      maxZoom = 8.4;
    } else if (lvl === 'county') {
      bb = bboxOfKeys(countyFC, ['a:' + code]) || bboxOfKeys(prefFC, ['a:' + code]);
      maxZoom = 9.9;
    } else {
      const area6 = code.slice(0, 6);
      bb =
        bboxOfKeys(countyFC, ['a:' + area6]) ||
        bboxOfKeys(prefFC, ['a:' + area6]) ||
        bboxOfKeys(prefFC, ['m:' + code.slice(0, 4)]);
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
          <span>{t('正在铺开地图…')}</span>
        </div>
      )}

      <div className="map-controls">
        <div className="ctl-group" role="group" aria-label={t('视图范围')}>
          <button
            type="button"
            className="ctl"
            disabled={ctxKeys.length === 0}
            onClick={() => {
              const parent = ctxKeys.slice(0, -1);
              // 中国省 / 市 / 县等上下文不显式包含 c:CHN，退到省级根时返回中国视图而非世界
              if (parent.length === 0 && ctxKeys.length > 0 && /^[pmasvx]:/.test(ctxKeys[0] ?? '')) {
                navigate([CHINA], CHINA);
                return;
              }
              navigate(parent, parent[parent.length - 1] ?? null);
            }}
            title={t('返回上一级')}
            aria-label={t('返回上一级')}
          >
            ← {t('上一级')}
          </button>
          <button type="button" className={'ctl' + (isWorld ? ' is-active' : '')} onClick={() => navigate([], null)} title={t('回到全球视图')}>
            {t('世界')}
          </button>
          <button
            type="button"
            className={'ctl' + (chinaMode ? ' is-active' : '')}
            onClick={() => navigate([CHINA], CHINA)}
            title={t('聚焦中国省市县')}
          >
            {t('中国')}
          </button>
        </div>
        <div className="ctl-group" role="group" aria-label={t('指北针')}>
          <button
            type="button"
            className="ctl round compass-btn"
            onClick={() => mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 450 })}
            title={t('指北针 · 当前朝向 {deg}° · 点击回正北（按住右键拖动可旋转）', { deg: Math.round(((-bearing % 360) + 360) % 360) })}
            aria-label={t('指北针：点击回正北')}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style={{ transform: `rotate(${-bearing}deg)` }}>
              <circle cx="12" cy="12" r="9.3" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.45" />
              <path d="M12 2.8 14.7 12 12 10.85 9.3 12Z" fill="var(--seal)" />
              <path d="M12 21.2 9.3 12 12 13.15 14.7 12Z" fill="none" stroke="currentColor" strokeWidth="0.9" opacity="0.65" />
            </svg>
          </button>
        </div>
        <div className="ctl-group" role="group" aria-label={t('缩放')}>
          <button type="button" className="ctl round" onClick={() => mapRef.current?.zoomIn()} aria-label={t('放大')} title={t('放大')}>
            +
          </button>
          <button type="button" className="ctl round" onClick={() => mapRef.current?.zoomOut()} aria-label={t('缩小')} title={t('缩小')}>
            −
          </button>
        </div>
        <div className="ctl-group layer-group" role="group" aria-label={t('区划边界图层')}>
          <button
            type="button"
            className={'ctl layer-toggle' + (showTowns ? ' is-active' : '')}
            aria-pressed={showTowns}
            onClick={() => useSettings.getState().setSetting('showTowns', !showTowns)}
            title={t('叠加显示乡镇 / 街道边界（已内置杭州市域；进入区县后可见）')}
          >
            {t('乡镇界')}
          </button>
          <button
            type="button"
            className={'ctl layer-toggle' + (showVillages ? ' is-active' : '')}
            aria-pressed={showVillages}
            onClick={() => useSettings.getState().setSetting('showVillages', !showVillages)}
            title={t('叠加显示村 / 社区边界（已内置杭州市域；村界为村点生成的示意界）')}
          >
            {t('村界')}
          </button>
        </div>
      </div>

      <div className="map-legend" aria-label={t('图例')}>
        <div className="legend-row">
          <span>
            <i className="sw on" />
            {t('已到访')}
          </span>
          <span>
            <i className="sw" />
            {t('未到访')}
          </span>
          <span>
            <i className="sw sw-landmark" />
            {t('人文地标')}
          </span>
          <span>
            <i className="sw sw-nature" />
            {t('自然名胜')}
          </span>
          <span>
            <i className="sw sw-heritage" />
            {t('历史古迹')}
          </span>
          <span>
            <i className="sw sw-river" />
            {t('水系')}
          </span>
          <span>
            <i className="sw sw-city" />
            {t('城市')}
          </span>
          <span>
            <i className="sw sw-road" />
            {t('公路')}
          </span>
          <span>
            <i className="sw sw-relief" />
            {t('地形晕渲')}
          </span>
          <span>
            <i className="sw sw-town" />
            {t('乡镇界')}
          </span>
          <span>
            <i className="sw sw-village" />
            {t('村界')}
          </span>
        </div>
        <div className="legend-credit">{t('底图 OpenFreeMap · 水系 / 道路 / 国界 / 聚落 Natural Earth 10m · 地形 AWS Terrain · 边界 DataV.GeoAtlas')}</div>
      </div>
    </>
  );
}
