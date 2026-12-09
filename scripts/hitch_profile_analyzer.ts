export interface CpuProfileCallFrame {
  functionName: string;
  scriptId: string;
  url: string;
  lineNumber: number;
  columnNumber: number;
}

export interface CpuProfileNode {
  id: number;
  callFrame: CpuProfileCallFrame;
  hitCount?: number;
  children?: number[];
}

export interface CpuProfile {
  nodes: CpuProfileNode[];
  startTime: number;
  endTime: number;
  samples?: number[];
  timeDeltas?: number[];
}

export interface WebGlSlowCall {
  method: string;
  startPerfMs: number;
  durationMs: number;
  detail?: string;
  stack?: string;
}

export interface LoafEntry {
  kind: 'loaf' | 'longtask';
  startPerfMs: number;
  durationMs: number;
  blockingDurationMs?: number;
  scripts?: Array<{
    invoker: string;
    sourceURL: string;
    sourceFunctionName: string;
    durationMs: number;
  }>;
}

export interface BabylonFrameSnapshot {
  jsFrameMs: number;
  animMs: number;
  activeMeshesMs: number;
  renderTargetsMs: number;
  drawMs: number;
  gpuMs: number | null;
  drawCalls: number;
  activeMeshes: number;
  activeTris: number;
  activeBones: number;
  totalMeshes: number;
  totalMaterials: number;
  totalTextures: number;
  meshDelta: number;
  materialDelta: number;
  textureDelta: number;
}

export type HitchSeverity = 'freeze' | 'severe' | 'moderate' | 'minor';

export interface RawHitchIncident {
  id: number;
  severity: HitchSeverity;
  sessionElapsedMs: number;
  wallTimeIso: string;
  startPerfMs: number;
  endPerfMs: number;
  /** Peak single-frame duration (ms) inside this drop/freeze episode. */
  frameMs: number;
  avgFrameMs: number;
  minInstantFps: number;
  minHudFps: number;
  episodeDurationMs: number;
  slowFrameCount: number;
  wasHiddenDuringFrame: boolean;
  gamePhase: 'arena' | 'lobby_or_loading';
  babylon: BabylonFrameSnapshot | null;
  heap: {
    beforeMB: number | null;
    afterMB: number | null;
    deltaMB: number | null;
  };
  shaderCompilesInFrame: {
    compileShader: number;
    linkProgram: number;
    shaders?: string[];
  };
  webglSlowCalls: WebGlSlowCall[];
  loafEntries: LoafEntry[];
  consoleEvents: Array<{ level: string; text: string; perfMs: number }>;
  network: {
    pingMs: number;
    snapshotJitterMs: number;
    serverTickMs: number;
    droppedTicksDelta: number;
  } | null;
}

export interface FunctionSampleStat {
  functionName: string;
  location: string;
  selfMs: number;
  totalMs: number;
  pctOfWindow: number;
  rawUrl?: string;
  rawLine?: number;
  rawColumn?: number;
}

export interface StackSampleStat {
  durationMs: number;
  pctOfWindow: number;
  frames: string[];
  rawFrames?: CpuProfileCallFrame[];
}

export interface CpuWindowAttribution {
  sampledWindowMs: number;
  activeJsMs: number;
  gcMs: number;
  idleMs: number;
  programMs: number;
  sampleCount: number;
  topSelfFunctions: FunctionSampleStat[];
  topStacks: StackSampleStat[];
}

export interface AnalyzedHitchIncident extends RawHitchIncident {
  likelyCause: string;
  cpu: CpuWindowAttribution | null;
  savedCpuProfileFile?: string;
}

export interface SessionFrameSummary {
  totalFrames: number;
  sessionSeconds: number;
  avgFps: number;
  below100Frames: number;
  below60Frames: number;
  below30Frames: number;
  hitchesOverThreshold: number;
  worstFrameMs: number;
  buckets: {
    under6ms: number;
    ms6to10: number;
    ms10to16: number;
    ms16to33: number;
    ms33to50: number;
    ms50to100: number;
    ms100to250: number;
    ms250to500: number;
    ms500to1000: number;
    over1000ms: number;
  };
}

const SEVERITY_RANK: Record<HitchSeverity, number> = {
  freeze: 4,
  severe: 3,
  moderate: 2,
  minor: 1,
};

export function computeSeverity(worstFrameMs: number, minHudFps: number): HitchSeverity {
  if (worstFrameMs >= 250) return 'freeze';
  if (worstFrameMs >= 33.33 || minHudFps <= 30) return 'severe';
  if (worstFrameMs >= 16.67 || minHudFps <= 60) return 'moderate';
  return 'minor';
}

/**
 * Sorts incidents from MOST important to LEAST important:
 * 1. In-game `arena` incidents ahead of `lobby_or_loading`
 * 2. Severity tier (`freeze` > `severe` > `moderate` > `minor`)
 * 3. Peak single-frame duration (`frameMs`) descending
 * 4. Episode duration (`episodeDurationMs`) descending
 */
export function compareIncidentImportance(
  a: Pick<RawHitchIncident, 'gamePhase' | 'severity' | 'frameMs' | 'episodeDurationMs'>,
  b: Pick<RawHitchIncident, 'gamePhase' | 'severity' | 'frameMs' | 'episodeDurationMs'>
): number {
  const phaseDiff = (b.gamePhase === 'arena' ? 1 : 0) - (a.gamePhase === 'arena' ? 1 : 0);
  if (phaseDiff !== 0) return phaseDiff;
  const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
  if (sevDiff !== 0) return sevDiff;
  if (b.frameMs !== a.frameMs) return b.frameMs - a.frameMs;
  return b.episodeDurationMs - a.episodeDurationMs;
}

function shortenUrl(rawUrl: string): string {
  if (!rawUrl) return '<native>';
  const cleaned = rawUrl.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length <= 3) return cleaned || rawUrl;
  return `.../${parts.slice(-3).join('/')}`;
}

function formatFrame(frame: CpuProfileCallFrame): string {
  const fn = frame.functionName || '(anonymous)';
  if (!frame.url) return fn;
  const line = frame.lineNumber >= 0 ? `:${frame.lineNumber + 1}` : '';
  return `${fn} (${shortenUrl(frame.url)}${line})`;
}

function isSpecialNode(name: string): boolean {
  return (
    name === '(root)' ||
    name === '(idle)' ||
    name === '(program)' ||
    name === '(garbage collector)'
  );
}

/**
 * Extract exact JS functions and call stacks sampled within `[windowStartUs, windowEndUs]`
 * (V8 monotonic microsecond timestamps matching `profile.startTime`..`profile.endTime`).
 */
export function analyzeCpuProfileWindow(
  profile: CpuProfile,
  windowStartUs: number,
  windowEndUs: number
): CpuWindowAttribution | null {
  const samples = profile.samples;
  const timeDeltas = profile.timeDeltas;
  if (!samples || !timeDeltas || samples.length === 0) return null;

  const nodeById = new Map<number, CpuProfileNode>();
  const parentById = new Map<number, number>();
  for (const node of profile.nodes) {
    nodeById.set(node.id, node);
    if (node.children) {
      for (const childId of node.children) {
        parentById.set(childId, node.id);
      }
    }
  }

  let cursorUs = profile.startTime;
  let sampledUs = 0;
  let idleUs = 0;
  let gcUs = 0;
  let programUs = 0;
  let activeJsUs = 0;
  let sampleCount = 0;

  const selfUsByKey = new Map<
    string,
    { fn: string; loc: string; url: string; line: number; col: number; us: number }
  >();
  const totalUsByKey = new Map<string, { fn: string; loc: string; us: number }>();
  const stackUsByKey = new Map<
    string,
    { frames: string[]; rawFrames: CpuProfileCallFrame[]; us: number }
  >();

  const count = Math.min(samples.length, timeDeltas.length);
  for (let i = 0; i < count; i++) {
    const deltaUs = timeDeltas[i]!;
    const segStartUs = cursorUs;
    const segEndUs = cursorUs + deltaUs;
    cursorUs = segEndUs;

    const overlapStart = Math.max(segStartUs, windowStartUs);
    const overlapEnd = Math.min(segEndUs, windowEndUs);
    if (overlapEnd <= overlapStart) continue;

    const overlapUs = overlapEnd - overlapStart;
    const nodeId = samples[i]!;
    const leaf = nodeById.get(nodeId);
    if (!leaf) continue;

    sampledUs += overlapUs;
    sampleCount++;

    const leafName = leaf.callFrame.functionName;
    if (leafName === '(idle)') {
      idleUs += overlapUs;
      continue;
    }
    if (leafName === '(garbage collector)') {
      gcUs += overlapUs;
      continue;
    }
    if (leafName === '(program)') {
      programUs += overlapUs;
      continue;
    }

    activeJsUs += overlapUs;

    const leafLoc = shortenUrl(leaf.callFrame.url);
    const leafLine = leaf.callFrame.lineNumber >= 0 ? `:${leaf.callFrame.lineNumber + 1}` : '';
    const leafKey = `${leafName || '(anonymous)'}|${leafLoc}${leafLine}`;
    const existingSelf = selfUsByKey.get(leafKey);
    if (existingSelf) {
      existingSelf.us += overlapUs;
    } else {
      selfUsByKey.set(leafKey, {
        fn: leafName || '(anonymous)',
        loc: `${leafLoc}${leafLine}`,
        url: leaf.callFrame.url,
        line: leaf.callFrame.lineNumber,
        col: leaf.callFrame.columnNumber,
        us: overlapUs,
      });
    }

    const seenInStack = new Set<string>();
    const frames: string[] = [];
    const rawFrames: CpuProfileCallFrame[] = [];
    let curId: number | undefined = nodeId;
    let depth = 0;
    while (curId !== undefined && depth < 32) {
      const curNode = nodeById.get(curId);
      if (!curNode) break;
      const fnName = curNode.callFrame.functionName;
      if (!isSpecialNode(fnName)) {
        const loc = shortenUrl(curNode.callFrame.url);
        const line = curNode.callFrame.lineNumber >= 0 ? `:${curNode.callFrame.lineNumber + 1}` : '';
        const key = `${fnName || '(anonymous)'}|${loc}${line}`;
        if (!seenInStack.has(key)) {
          seenInStack.add(key);
          const existingTotal = totalUsByKey.get(key);
          if (existingTotal) {
            existingTotal.us += overlapUs;
          } else {
            totalUsByKey.set(key, {
              fn: fnName || '(anonymous)',
              loc: `${loc}${line}`,
              us: overlapUs,
            });
          }
        }
        if (frames.length < 10) {
          frames.push(formatFrame(curNode.callFrame));
          rawFrames.push(curNode.callFrame);
        }
      }
      curId = parentById.get(curId);
      depth++;
    }

    if (frames.length > 0) {
      const stackKey = frames.join(' <- ');
      const existingStack = stackUsByKey.get(stackKey);
      if (existingStack) {
        existingStack.us += overlapUs;
      } else {
        stackUsByKey.set(stackKey, { frames, rawFrames, us: overlapUs });
      }
    }
  }

  if (sampleCount === 0) return null;

  const denomUs = Math.max(1, sampledUs);
  const topSelfFunctions: FunctionSampleStat[] = Array.from(selfUsByKey.entries())
    .sort((a, b) => b[1].us - a[1].us)
    .slice(0, 10)
    .map(([key, stat]) => ({
      functionName: stat.fn,
      location: stat.loc,
      selfMs: Number((stat.us / 1000).toFixed(2)),
      totalMs: Number(((totalUsByKey.get(key)?.us ?? stat.us) / 1000).toFixed(2)),
      pctOfWindow: Number(((stat.us / denomUs) * 100).toFixed(1)),
      rawUrl: stat.url,
      rawLine: stat.line,
      rawColumn: stat.col,
    }));

  const topStacks: StackSampleStat[] = Array.from(stackUsByKey.values())
    .sort((a, b) => b.us - a.us)
    .slice(0, 5)
    .map((entry) => ({
      durationMs: Number((entry.us / 1000).toFixed(2)),
      pctOfWindow: Number(((entry.us / denomUs) * 100).toFixed(1)),
      frames: entry.frames,
      rawFrames: entry.rawFrames,
    }));

  return {
    sampledWindowMs: Number((sampledUs / 1000).toFixed(2)),
    activeJsMs: Number((activeJsUs / 1000).toFixed(2)),
    gcMs: Number((gcUs / 1000).toFixed(2)),
    idleMs: Number((idleUs / 1000).toFixed(2)),
    programMs: Number((programUs / 1000).toFixed(2)),
    sampleCount,
    topSelfFunctions,
    topStacks,
  };
}

export function classifyLikelyCause(
  raw: RawHitchIncident,
  cpu: CpuWindowAttribution | null
): string {
  if (raw.wasHiddenDuringFrame) {
    return 'Tab Backgrounded / Focus Loss (not an in-game freeze)';
  }

  const refMs = Math.max(raw.frameMs, raw.episodeDurationMs);

  const shaderCallMs = raw.webglSlowCalls
    .filter(
      (c) =>
        c.method === 'compileShader' ||
        c.method === 'linkProgram' ||
        c.method === 'getProgramParameter' ||
        c.method === 'getShaderParameter'
    )
    .reduce((sum, c) => sum + c.durationMs, 0);
  if (shaderCallMs >= refMs * 0.2 || shaderCallMs >= 20) {
    return `WebGL Shader Compile/Link Stall (${shaderCallMs.toFixed(1)} ms in WebGL)`;
  }

  const uploadCallMs = raw.webglSlowCalls
    .filter(
      (c) =>
        c.method === 'texImage2D' ||
        c.method === 'texSubImage2D' ||
        c.method === 'bufferData' ||
        c.method === 'readPixels' ||
        c.method === 'finish'
    )
    .reduce((sum, c) => sum + c.durationMs, 0);
  if (uploadCallMs >= refMs * 0.2 || uploadCallMs >= 15) {
    return `WebGL Upload / Readback / Flush Stall (${uploadCallMs.toFixed(1)} ms)`;
  }

  if (cpu) {
    const sampled = Math.max(1, cpu.sampledWindowMs);
    if (
      cpu.gcMs >= sampled * 0.25 ||
      (raw.heap.deltaMB !== null && raw.heap.deltaMB <= -15 && cpu.gcMs >= 8)
    ) {
      return `V8 Garbage Collection Pause (${cpu.gcMs.toFixed(1)} ms GC)`;
    }
    if (cpu.activeJsMs >= sampled * 0.35) {
      const topFn = cpu.topSelfFunctions[0];
      return topFn
        ? `JS Main-Thread Bottleneck (${cpu.activeJsMs.toFixed(1)} ms JS — ${topFn.functionName})`
        : `JS Main-Thread Bottleneck (${cpu.activeJsMs.toFixed(1)} ms JS)`;
    }
    if (cpu.programMs >= sampled * 0.35) {
      return `Browser Native / Rendering Pipeline Stall (${cpu.programMs.toFixed(1)} ms native)`;
    }
    if (cpu.idleMs >= sampled * 0.6) {
      if (
        raw.babylon?.gpuMs !== null &&
        raw.babylon?.gpuMs !== undefined &&
        raw.babylon.gpuMs >= raw.frameMs * 0.5
      ) {
        return `GPU Bound (${raw.babylon.gpuMs.toFixed(1)} ms GPU while JS idle)`;
      }
      return `GPU Driver / Compositor / VSync Stall (main thread idle ${cpu.idleMs.toFixed(1)} ms)`;
    }
  }

  if (raw.babylon && raw.babylon.jsFrameMs >= raw.frameMs * 0.5) {
    return `Babylon Render Frame Bottleneck (jsFrameMs ${raw.babylon.jsFrameMs.toFixed(1)} ms)`;
  }

  return 'Unattributed Frame Drop (check GPU/OS/compositor or saved .cpuprofile)';
}

function formatClock(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function formatLiveHitchAlert(incident: AnalyzedHitchIncident): string {
  const clock = formatClock(incident.sessionElapsedMs);
  const tag = incident.severity.toUpperCase();
  const span =
    incident.slowFrameCount > 1
      ? `${incident.slowFrameCount}f/${incident.episodeDurationMs.toFixed(0)}ms`
      : '1f';
  const parts: string[] = [
    `[${clock}] ${tag} #${incident.id} (${incident.gamePhase}): worst ${incident.frameMs.toFixed(1)}ms (${incident.minInstantFps.toFixed(0)} FPS, hud=${incident.minHudFps} FPS, ${span})`,
    incident.likelyCause,
  ];
  if (incident.babylon) {
    parts.push(`bjs=${incident.babylon.jsFrameMs.toFixed(1)}ms`);
    if (incident.babylon.gpuMs !== null) {
      parts.push(`gpu=${incident.babylon.gpuMs.toFixed(1)}ms`);
    }
  }
  if (incident.webglSlowCalls.length > 0) {
    const worstGl = incident.webglSlowCalls.slice().sort((a, b) => b.durationMs - a.durationMs)[0]!;
    parts.push(
      `gl=${worstGl.method}(${worstGl.durationMs.toFixed(1)}ms${worstGl.detail ? ` ${worstGl.detail}` : ''})`
    );
  }
  const topFn = incident.cpu?.topSelfFunctions[0];
  if (topFn) {
    parts.push(`topJs=${topFn.functionName}@${topFn.location}(${topFn.selfMs.toFixed(1)}ms)`);
  }
  return parts.join(' | ');
}

export function buildMarkdownReport(params: {
  renderer: string;
  url: string;
  thresholdMs: number;
  minFps: number;
  summary: SessionFrameSummary;
  incidents: AnalyzedHitchIncident[];
}): string {
  const { renderer, url, thresholdMs, minFps, summary, incidents } = params;
  const realIncidents = incidents.filter((i) => !i.wasHiddenDuringFrame);
  const sorted = realIncidents.slice().sort(compareIncidentImportance);
  const hiddenCount = incidents.length - realIncidents.length;

  const arenaOnly = sorted.filter((i) => i.gamePhase === 'arena');
  const freezeCount = arenaOnly.filter((i) => i.severity === 'freeze').length;
  const severeCount = arenaOnly.filter((i) => i.severity === 'severe').length;
  const moderateCount = arenaOnly.filter((i) => i.severity === 'moderate').length;
  const minorCount = arenaOnly.filter((i) => i.severity === 'minor').length;

  const lines: string[] = [
    '# Zoonexus Interactive FPS Drop & Freeze Report',
    '',
    `- **Renderer**: \`${renderer}\``,
    `- **URL**: \`${url}\``,
    `- **Session Duration**: ${summary.sessionSeconds.toFixed(1)} s (${summary.totalFrames} frames, avg **${summary.avgFps.toFixed(1)} FPS**)`,
    `- **Capture Threshold**: \`< ${minFps} FPS\` (\`>= ${thresholdMs.toFixed(1)} ms\` frame time)`,
    `- **In-Arena Episodes**: **${arenaOnly.length}** total (${freezeCount} freezes >=250ms, ${severeCount} severe <=30 FPS, ${moderateCount} moderate <=60 FPS, ${minorCount} minor <=100 FPS; ${hiddenCount} ignored tab-hidden events)`,
    `- **Worst In-Arena Frame**: **${(arenaOnly[0]?.frameMs ?? summary.worstFrameMs).toFixed(1)} ms** (${arenaOnly[0] ? `${arenaOnly[0].minInstantFps.toFixed(1)} FPS` : 'n/a'})`,
    '',
    '## Frame Time Distribution',
    '',
    '| Bucket | Frames |',
    '| --- | ---: |',
    '| `< 6 ms` (> 166 FPS) | ' + String(summary.buckets.under6ms) + ' |',
    '| `6–10 ms` (100–166 FPS) | ' + String(summary.buckets.ms6to10) + ' |',
    '| `10–16.7 ms` (60–100 FPS) | ' + String(summary.buckets.ms10to16) + ' |',
    '| `16.7–33.3 ms` (30–60 FPS) | ' + String(summary.buckets.ms16to33) + ' |',
    '| `33.3–50 ms` (20–30 FPS) | ' + String(summary.buckets.ms33to50) + ' |',
    '| `50–100 ms` (10–20 FPS) | ' + String(summary.buckets.ms50to100) + ' |',
    '| `100–250 ms` (4–10 FPS) | ' + String(summary.buckets.ms100to250) + ' |',
    '| `250–500 ms` (2–4 FPS) | ' + String(summary.buckets.ms250to500) + ' |',
    '| `500–1000 ms` (1–2 FPS) | ' + String(summary.buckets.ms500to1000) + ' |',
    '| `> 1000 ms` (1s+ freeze) | ' + String(summary.buckets.over1000ms) + ' |',
    '',
  ];

  if (sorted.length === 0) {
    lines.push('No in-game FPS drops or freezes below threshold were recorded in this session.');
    return lines.join('\n');
  }

  lines.push(
    `## Recorded Drops & Freezes — Sorted Most Important -> Least Important (Top ${Math.min(25, sorted.length)})`,
    ''
  );

  for (const item of sorted.slice(0, 25)) {
    const spanLabel =
      item.slowFrameCount > 1
        ? `${item.slowFrameCount} slow frames over ${item.episodeDurationMs.toFixed(0)} ms (avg ${item.avgFrameMs.toFixed(1)} ms)`
        : 'single-frame spike';
    lines.push(
      `### [${item.severity.toUpperCase()}] #${item.id} — worst ${item.frameMs.toFixed(1)} ms (${item.minInstantFps.toFixed(1)} FPS, HUD min ${item.minHudFps} FPS) at ${formatClock(item.sessionElapsedMs)} (${item.gamePhase})`
    );
    lines.push(`- **Episode**: ${spanLabel}`);
    lines.push(`- **Likely Cause**: ${item.likelyCause}`);
    if (item.savedCpuProfileFile) {
      lines.push(`- **DevTools Profile**: \`${item.savedCpuProfileFile}\``);
    }
    if (item.babylon) {
      const b = item.babylon;
      lines.push(
        `- **Babylon Worst Frame**: \`jsFrame=${b.jsFrameMs.toFixed(1)}ms\`, \`draw=${b.drawMs.toFixed(1)}ms\`, \`anim=${b.animMs.toFixed(1)}ms\`, \`activeMeshes=${b.activeMeshesMs.toFixed(1)}ms\`, \`renderTargets=${b.renderTargetsMs.toFixed(1)}ms\`, \`gpu=${b.gpuMs !== null ? `${b.gpuMs.toFixed(1)}ms` : 'n/a'}\``
      );
      lines.push(
        `- **Scene Counts**: \`drawCalls=${b.drawCalls}\`, \`activeMeshes=${b.activeMeshes}\`, \`activeTris=${b.activeTris}\`, \`activeBones=${b.activeBones}\`, deltas: \`meshes ${b.meshDelta >= 0 ? '+' : ''}${b.meshDelta}\`, \`materials ${b.materialDelta >= 0 ? '+' : ''}${b.materialDelta}\`, \`textures ${b.textureDelta >= 0 ? '+' : ''}${b.textureDelta}\``
      );
    }
    if (item.heap.afterMB !== null) {
      lines.push(
        `- **JS Heap**: ${item.heap.beforeMB?.toFixed(1) ?? '?'} MB -> ${item.heap.afterMB.toFixed(1)} MB (${item.heap.deltaMB !== null ? `${item.heap.deltaMB >= 0 ? '+' : ''}${item.heap.deltaMB.toFixed(1)} MB` : 'n/a'})`
      );
    }
    if (item.shaderCompilesInFrame.compileShader > 0 || item.shaderCompilesInFrame.linkProgram > 0) {
      const names = item.shaderCompilesInFrame.shaders?.length
        ? ` — shaders: \`${item.shaderCompilesInFrame.shaders.slice(0, 6).join(', ')}\``
        : '';
      lines.push(
        `- **Shader Compiles In Episode**: \`compileShader=${item.shaderCompilesInFrame.compileShader}\`, \`linkProgram=${item.shaderCompilesInFrame.linkProgram}\`${names}`
      );
    }
    if (item.webglSlowCalls.length > 0) {
      lines.push('- **Slow WebGL Calls**:');
      for (const gl of item.webglSlowCalls.slice(0, 6)) {
        lines.push(`  - \`${gl.method}\`: **${gl.durationMs.toFixed(1)} ms**${gl.detail ? ` — \`${gl.detail}\`` : ''}`);
        if (gl.stack) {
          lines.push(`    - Stack: \`${gl.stack}\``);
        }
      }
    }
    if (item.cpu) {
      lines.push(
        `- **V8 CPU Breakdown** (${item.cpu.sampleCount} samples across ${item.cpu.sampledWindowMs.toFixed(1)} ms): \`activeJS=${item.cpu.activeJsMs.toFixed(1)}ms\`, \`GC=${item.cpu.gcMs.toFixed(1)}ms\`, \`program=${item.cpu.programMs.toFixed(1)}ms\`, \`idle=${item.cpu.idleMs.toFixed(1)}ms\``
      );
      if (item.cpu.topSelfFunctions.length > 0) {
        lines.push('- **Top Functions (Self / Total)**:');
        for (const fn of item.cpu.topSelfFunctions.slice(0, 6)) {
          lines.push(
            `  - \`${fn.functionName}\` (${fn.location}): **${fn.selfMs.toFixed(1)} ms** self / ${fn.totalMs.toFixed(1)} ms total (${fn.pctOfWindow}%)`
          );
        }
      }
      if (item.cpu.topStacks.length > 0) {
        lines.push('- **Hottest Call Stacks (leaf -> caller)**:');
        for (const st of item.cpu.topStacks.slice(0, 3)) {
          lines.push(`  - **${st.durationMs.toFixed(1)} ms** (${st.pctOfWindow}%): \`${st.frames.join(' <- ')}\``);
        }
      }
    }
    if (item.loafEntries.length > 0) {
      lines.push('- **Browser Long Animation Frames**:');
      for (const loaf of item.loafEntries.slice(0, 3)) {
        const scriptDesc = loaf.scripts
          ?.slice(0, 3)
          .map((s) => `${s.sourceFunctionName || s.invoker || 'script'}@${shortenUrl(s.sourceURL)}(${s.durationMs.toFixed(0)}ms)`)
          .join(', ');
        lines.push(
          `  - \`${loaf.kind}\` ${loaf.durationMs.toFixed(1)} ms${loaf.blockingDurationMs !== undefined ? ` (blocking ${loaf.blockingDurationMs.toFixed(1)} ms)` : ''}${scriptDesc ? `: ${scriptDesc}` : ''}`
        );
      }
    }
    if (item.consoleEvents.length > 0) {
      lines.push('- **Console Warnings/Errors Near Drop**:');
      for (const ev of item.consoleEvents.slice(0, 4)) {
        lines.push(`  - [${ev.level}] ${ev.text}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}
