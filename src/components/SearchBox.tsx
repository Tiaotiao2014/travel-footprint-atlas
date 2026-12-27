import { useEffect, useMemo, useRef, useState } from 'react';
import { loadChunk, type Chunk, type SearchEntry } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { chunkKeyFor, ctxPathFor, levelOf, CHINA, type Level } from '../lib/keys';
import { getNode } from '../lib/registry';
import { useBootStore, useTrips, useUI } from '../lib/store';
import { useLang, useT, localizeName, usesWesternNames, type Language } from '../lib/i18n';

interface Result {
  k: string;
  n: string;
  p: string;
  level: Level;
  w?: number;
}

const LEVEL_RANK: Record<Level, number> = { country: 0, region: 1, province: 1, city: 2, county: 3, town: 4, village: 5, xiaoqu: 6 };

function chunkLocalEntries(chunk: Chunk | null | undefined): Result[] {
  if (!chunk) return [];
  const out: Result[] = [];
  const pushStreets = (streets: Chunk['s'], prefix: string, parentPath: string) => {
    for (const [sfx, sname, villages] of streets ?? []) {
      const sCode = prefix + sfx;
      const sPath = parentPath ? `${parentPath} / ${sname}` : sname;
      out.push({ k: 's:' + sCode, n: sname, p: parentPath, level: 'town' });
      for (const [vsfx, vname] of villages) {
        out.push({ k: 'v:' + sCode + vsfx, n: vname, p: sPath, level: 'village' });
      }
    }
  };
  if (chunk.direct) {
    const base = getNode('m:' + chunk.k)?.path ?? '中国';
    pushStreets(chunk.s, chunk.k + '00', base);
  } else {
    for (const a of chunk.areas ?? []) {
      const areaPath = getNode('a:' + a.k)?.path ?? '';
      pushStreets(a.s, a.k, areaPath);
    }
  }
  return out;
}

function search(queryRaw: string, index: SearchEntry[], local: Result[]): Result[] {
  const q = queryRaw.trim().toLowerCase();
  if (!q) return [];
  const scored: Array<{ r: Result; s: number; len: number }> = [];

  const score = (name: string, py: string): number => {
    const n = name.toLowerCase();
    if (n === q) return 0;
    if (n.startsWith(q)) return 1;
    if (py) {
      const tokens = py.split(' ').filter(Boolean);
      if (tokens.some((t) => t === q)) return 1.5;
      if (tokens.some((t) => t.startsWith(q))) return 2;
      if (py.includes(q)) return 4;
    }
    if (n.includes(q)) return 3;
    return Infinity;
  };

  for (const e of index) {
    const s = score(e.n, e.py);
    if (s === Infinity) continue;
    scored.push({ r: { k: e.k, n: e.n, p: e.p, level: levelOf(e.k), w: e.w }, s, len: e.n.length });
  }
  for (const e of local) {
    const s = score(e.n, '');
    if (s === Infinity) continue;
    scored.push({ r: e, s, len: e.n.length });
  }
  scored.sort(
    (a, b) =>
      a.s - b.s ||
      (b.r.w ?? 1) - (a.r.w ?? 1) ||
      LEVEL_RANK[a.r.level] - LEVEL_RANK[b.r.level] ||
      a.len - b.len
  );

  const seen = new Set<string>();
  const out: Result[] = [];
  for (const x of scored) {
    if (seen.has(x.r.k)) continue;
    seen.add(x.r.k);
    out.push(x.r);
    if (out.length >= 16) break;
  }
  return out;
}

function pathLabel(r: Result, t: (s: string) => string, lang: Language, worldEn: Map<string, { zh: string; en: string }>): string {
  if (r.level === 'xiaoqu') return r.p; // 已存完整归属路径
  if (r.k.startsWith('c:')) {
    const n = getNode(r.k);
    const c = worldEn.get(r.k.slice(2));
    const name = c ? localizeName(lang, c.zh, c.en, c.zh) : n?.name;
    if (!name) return t('国家');
    return usesWesternNames(lang) ? `${name} · ${t('国家')}` : `${n?.path ?? ''} · ${t('国家')}`.replace(/^ · /, '');
  }
  if (r.level === 'province') return t('中国');
  return t('中国') + ' / ' + r.p.split(' ').filter(Boolean).join(' / ');
}

export default function SearchBox() {
  const t = useT();
  const lang = useLang();
  const world = useBootStore((s) => s.world);
  const worldMap = useMemo(() => new Map(world.map((c) => [c.iso3, { zh: c.zh, en: c.en }])), [world]);
  const index = useBootStore((s) => s.search);
  const meta = useBootStore((s) => s.meta);
  const ctxKeys = useUI((s) => s.ctxKeys);
  const navigate = useUI((s) => s.navigate);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const lastKey = ctxKeys[ctxKeys.length - 1] ?? null;
  const chunkKey = useMemo(() => {
    if (!lastKey || lastKey.startsWith('c:') || !meta) return null;
    return chunkKeyFor(levelOf(lastKey), lastKey.slice(2), meta.special);
  }, [lastKey, meta]);
  const chunkState = useAsync(chunkKey, loadChunk);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const local = useMemo(() => {
    const base = chunkLocalEntries(chunkState.data);
    for (const q of Object.values(xiaoqu)) {
      base.push({ k: q.key, n: q.name, p: q.villagePath, level: 'xiaoqu' });
    }
    return base;
  }, [chunkState.data, xiaoqu]);

  const results = useMemo(() => search(q, index, local), [q, index, local]);
  const displayName = (r: Result) => {
    if (r.k.startsWith('c:')) {
      const c = worldMap.get(r.k.slice(2));
      if (c) return localizeName(lang, c.zh, c.en, r.n);
    }
    return r.n;
  };

  useEffect(() => {
    setActive(0);
  }, [q]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('.sr-item.is-active');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (r: Result) => {
    if (!meta) return;
    const keys = ctxPathFor(r.k, meta.special);
    navigate(keys, r.k);
    setQ(displayName(r));
    setOpen(false);
    inputRef.current?.blur();
  };

  const show = open && q.trim().length > 0;

  return (
    <div className="search-wrap">
      <div className="search">
        <svg className="search-icon" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M12.6 12.6 17 17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={q}
          placeholder={t('搜索国家 / 省 / 市 / 区县 / 乡镇 / 村…')}
          aria-label={t('搜索地名或拼音')}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // 让结果项的点击先完成
            window.setTimeout(() => setOpen(false), 140);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              if (results.length) setActive((a) => (a + 1) % results.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (results.length) setActive((a) => (a - 1 + results.length) % results.length);
            } else if (e.key === 'Enter') {
              if (results[active] || results[0]) {
                e.preventDefault();
                choose(results[active] || results[0]);
              }
            } else if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
        />
        <kbd className="search-kbd" aria-hidden="true">
          /
        </kbd>
      </div>

      {show && (
        <div className="search-results" ref={listRef} role="listbox" aria-label={t('搜索结果')}>
          {results.length === 0 ? (
            <div className="sr-empty">
              {t('没有找到「{q}」', { q: q.trim() })}
              <small>{t('乡镇与村仅在当前已展开的区县内可搜')}</small>
            </div>
          ) : (
            results.map((r, i) => (
              <button
                type="button"
                key={r.k}
                role="option"
                aria-selected={i === active}
                className={'sr-item' + (i === active ? ' is-active' : '')}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(r)}
              >
                <span className="sr-name">{displayName(r)}</span>
                <span className="sr-tag">
                  {r.level === 'town' ? t('乡镇') : r.level === 'village' ? t('村社') : r.level === 'xiaoqu' ? t('小区') : r.k === CHINA ? t('中国') : ''}
                </span>
                <span className="sr-path">{pathLabel(r, t, lang, worldMap)}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
