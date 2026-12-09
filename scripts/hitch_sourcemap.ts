import { readFile } from 'node:fs/promises';
import { SourceMap, type SourceMapPayload } from 'node:module';
import type { AnalyzedHitchIncident } from './hitch_profile_analyzer';

interface ResolvedLocation {
  source: string;
  line: number; // 1-based
}

function shortenResolvedSource(raw: string): string {
  const normalized = raw.replace(/\\/g, '/').replace(/^file:\/\/\/?/, '');
  const nodeModIdx = normalized.lastIndexOf('node_modules/');
  if (nodeModIdx >= 0) {
    const after = normalized.slice(nodeModIdx + 'node_modules/'.length);
    // Strip pnpm virtual store prefix like .pnpm/@babylonjs+core@7.54.3/node_modules/
    const innerNm = after.lastIndexOf('node_modules/');
    return innerNm >= 0 ? after.slice(innerNm + 'node_modules/'.length) : after;
  }
  const srcIdx = normalized.lastIndexOf('/src/');
  if (srcIdx >= 0) return normalized.slice(srcIdx + 1);
  const parts = normalized.split('/').filter(Boolean);
  return parts.length <= 3 ? normalized : `.../${parts.slice(-3).join('/')}`;
}

function extractInlineSourceMap(code: string): SourceMapPayload | null {
  const marker = 'sourceMappingURL=data:application/json;';
  const idx = code.lastIndexOf(marker);
  if (idx < 0) return null;
  const base64Idx = code.indexOf('base64,', idx);
  if (base64Idx < 0) return null;
  const endIdx = code.indexOf('\n', base64Idx);
  const b64 = (endIdx >= 0 ? code.slice(base64Idx + 7, endIdx) : code.slice(base64Idx + 7)).trim();
  try {
    return JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as SourceMapPayload;
  } catch {
    return null;
  }
}

function extractFsPathFromViteUrl(rawUrl: string): string | null {
  const match = /\/@fs\/([^?#]+)/.exec(rawUrl);
  if (!match?.[1]) return null;
  return decodeURIComponent(match[1]);
}

async function loadSourceMapForUrl(rawUrl: string): Promise<SourceMap | null> {
  if (!rawUrl || !/^https?:\/\//.test(rawUrl)) return null;

  // 1. Fast disk lookup for Vite /@fs/.../deps/chunk-*.js -> .js.map
  const fsPath = extractFsPathFromViteUrl(rawUrl);
  if (fsPath) {
    try {
      const mapText = await readFile(`${fsPath}.map`, 'utf8');
      return new SourceMap(JSON.parse(mapText) as SourceMapPayload);
    } catch {
      // Fall through to HTTP fetch / inline source map.
    }
  }

  // 2. Try HTTP .map (for /node_modules/.vite*/deps/chunk-*.js)
  const cleanUrl = rawUrl.replace(/[?#].*$/, '');
  if (cleanUrl.includes('/deps/')) {
    try {
      const mapRes = await fetch(`${cleanUrl}.map`, { signal: AbortSignal.timeout(1500) });
      if (mapRes.ok) {
        return new SourceMap((await mapRes.json()) as SourceMapPayload);
      }
    } catch {
      // Fall through.
    }
  }

  // 3. Fetch transformed module from Vite dev server and read its inline source map
  try {
    const res = await fetch(rawUrl, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    const text = await res.text();
    const inline = extractInlineSourceMap(text);
    return inline ? new SourceMap(inline) : null;
  } catch {
    return null;
  }
}

/**
 * Post-processes analyzed hitch incidents (while Vite is still listening) to resolve
 * compiled JS line numbers and Vite `deps/chunk-*.js` frames into original `.ts`/library paths.
 */
export async function resolveIncidentSourceMaps(incidents: AnalyzedHitchIncident[]): Promise<void> {
  const urls = new Set<string>();
  for (const inc of incidents) {
    if (!inc.cpu) continue;
    for (const fn of inc.cpu.topSelfFunctions) {
      if (fn.rawUrl) urls.add(fn.rawUrl);
    }
    for (const st of inc.cpu.topStacks) {
      for (const frame of st.rawFrames ?? []) {
        if (frame.url) urls.add(frame.url);
      }
    }
  }
  if (urls.size === 0) return;

  const mapByUrl = new Map<string, SourceMap | null>();
  await Promise.all(
    Array.from(urls).map(async (url) => {
      mapByUrl.set(url, await loadSourceMapForUrl(url));
    })
  );

  const resolveLoc = (
    rawUrl: string | undefined,
    line0: number | undefined,
    col0: number | undefined
  ): ResolvedLocation | null => {
    if (!rawUrl || line0 === undefined || line0 < 0) return null;
    const sm = mapByUrl.get(rawUrl);
    if (!sm) return null;
    const entry = sm.findEntry(line0, Math.max(0, col0 ?? 0));
    if (!entry || !('originalSource' in entry) || !entry.originalSource) return null;
    return {
      source: shortenResolvedSource(entry.originalSource),
      line: entry.originalLine + 1,
    };
  };

  for (const inc of incidents) {
    if (!inc.cpu) continue;
    for (const fn of inc.cpu.topSelfFunctions) {
      const resolved = resolveLoc(fn.rawUrl, fn.rawLine, fn.rawColumn);
      if (resolved) {
        fn.location = `${resolved.source}:${resolved.line}`;
      }
    }
    for (const st of inc.cpu.topStacks) {
      if (!st.rawFrames) continue;
      st.frames = st.rawFrames.map((rf, idx) => {
        const resolved = resolveLoc(rf.url, rf.lineNumber, rf.columnNumber);
        if (!resolved) return st.frames[idx] ?? rf.functionName;
        const name = rf.functionName || '(anonymous)';
        return `${name} (${resolved.source}:${resolved.line})`;
      });
    }
  }
}
