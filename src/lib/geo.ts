import type { FeatureCollection, GeoFeature } from './data';

export type BBox = [number, number, number, number]; // [west, south, east, north]

function walk(coord: unknown, acc: BBox) {
  if (!Array.isArray(coord)) return;
  if (typeof coord[0] === 'number') {
    const x = coord[0] as number;
    const y = coord[1] as number;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < acc[0]) acc[0] = x;
    if (y < acc[1]) acc[1] = y;
    if (x > acc[2]) acc[2] = x;
    if (y > acc[3]) acc[3] = y;
    return;
  }
  for (const c of coord) walk(c, acc);
}

export function featureBBox(f: GeoFeature): BBox | null {
  const acc: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  walk((f.geometry as { coordinates?: unknown })?.coordinates, acc);
  if (!Number.isFinite(acc[0])) return null;
  return acc;
}

export function bboxOfFeatures(features: GeoFeature[]): BBox | null {
  const acc: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of features) {
    walk((f.geometry as { coordinates?: unknown })?.coordinates, acc);
  }
  if (!Number.isFinite(acc[0])) return null;
  return acc;
}

/** 在 FeatureCollection 中按 k 匹配要素并求并集包围盒 */
export function bboxOfKeys(fc: FeatureCollection | null | undefined, keys: string[]): BBox | null {
  if (!fc) return null;
  const set = new Set(keys);
  const feats = fc.features.filter((f) => typeof f.properties?.k === 'string' && set.has(f.properties.k));
  return feats.length ? bboxOfFeatures(feats) : null;
}

/** 所有带 k 的要素的包围盒（可加前缀过滤，如 'p:'） */
export function bboxOfPrefixed(fc: FeatureCollection | null | undefined, prefix?: string): BBox | null {
  if (!fc) return null;
  const feats = fc.features.filter((f) => {
    const k = f.properties?.k;
    return typeof k === 'string' && (!prefix || k.startsWith(prefix));
  });
  return feats.length ? bboxOfFeatures(feats) : null;
}

export function mergeBBox(a: BBox | null, b: BBox | null): BBox | null {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}
