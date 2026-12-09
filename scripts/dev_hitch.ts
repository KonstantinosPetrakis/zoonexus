import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer as createPortProbe } from 'node:net';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type CDPSession, type Page } from 'playwright';
import type { ViteDevServer } from 'vite';
import {
  beginProbeRotation,
  drainPendingHitches,
  getProbeDiagnostics,
  installHitchInitScript,
  peekPendingHitchStatus,
} from './hitch_page_probe';
import {
  analyzeCpuProfileWindow,
  buildMarkdownReport,
  classifyLikelyCause,
  compareIncidentImportance,
  formatLiveHitchAlert,
  type AnalyzedHitchIncident,
  type CpuProfile,
  type SessionFrameSummary,
} from './hitch_profile_analyzer';
import { resolveIncidentSourceMaps } from './hitch_sourcemap';

interface Adapter {
  name: string;
  luid?: string;
}

const help = `Usage: pnpm dev:hitch [options]

Play Zoonexus for as long as you want with near-zero overhead. Catches freezes
AND FPS drops below --min-fps (default 100 FPS / >= 10 ms frame time), groups
consecutive slow frames into episodes, correlates exact V8 JS call stacks,
WebGL shader/upload stalls, GC pauses, LoAF, and Babylon counters, and sorts
the final report from most important to least important.

Options:
  --url <url>            Use an already-running client (e.g. http://localhost:5173)
  --server <ws-url>      Use an already-running game server (skips spawning local server)
  --practice             Pass PRACTICE_MODE=true when spawning a local server
  --level-18             Pass START_AT_LEVEL_18=true when spawning a local server
  --min-fps <n>          FPS floor below which drops are captured (default: 100)
  --threshold <ms>       Explicit frame-time threshold in ms (default: 1000 / --min-fps)
  --chunk-seconds <n>    Rolling V8 CPU profile window in seconds (default: 60)
  --uncapped             Disable Chrome VSync / frame rate limit
  --out <dir>            Report output directory (default: .tmp/hitch-reports)
  --list-gpus            List available Chrome GPUs and exit
  --gpu <number>         Select GPU adapter number (default: 0 = Chrome default)
  --no-cpu-profile       Disable V8 CPU profiler sampling (WebGL/Babylon/LoAF only)
  --help, -h             Show this help

Stop recording at any time by pressing Enter, pressing Ctrl+C, or closing Chrome.`;

async function listAdapters(): Promise<Adapter[]> {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  try {
    const cdp = await browser.newBrowserCDPSession();
    const { gpu } = await cdp.send('SystemInfo.getInfo');
    const devices = gpu.devices.filter((d) => d.deviceString !== 'Microsoft Basic Render Driver');
    if (process.platform !== 'win32') {
      return devices.map(({ deviceString, vendorId, deviceId }) => ({
        name: deviceString || `PCI ${vendorId.toString(16)}:${deviceId.toString(16)}`,
      }));
    }
    const page = await browser.newPage();
    await page.goto('chrome://gpu');
    const rows = page.getByText(/LUID=\{/);
    await rows.first().waitFor({ timeout: 10_000 });
    for (let attempt = 0; attempt < 20; attempt++) {
      const adapters = (await rows.allTextContents()).flatMap((row) => {
        const match = /DEVICE=0x[0-9a-f]+ \[([^\]]+)\].*LUID=\{(-?\d+,\d+)\}/i.exec(row);
        if (!match || row.includes('Microsoft Basic Render Driver')) return [];
        return [{ name: match[1]!, luid: match[2]! }];
      });
      if (adapters.length >= devices.length) return adapters;
      await sleep(100);
    }
    return [];
  } finally {
    await browser.close();
  }
}

async function allocateFreePort(): Promise<number> {
  const probe = createPortProbe().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  await new Promise<void>((done) => probe.close(() => done()));
  if (!address || typeof address === 'string') {
    throw new Error('Could not allocate a local server port.');
  }
  return address.port;
}

async function startLocalGameServer(extraEnv: Record<string, string>) {
  const port = await allocateFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', resolve('packages/server/src/main.ts')], {
    env: {
      ...process.env,
      PORT: String(port),
      ...extraEnv,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const stop = () => {
    child.kill();
  };
  let stderr = '';
  let launchErr: Error | undefined;
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.on('error', (err) => {
    launchErr = err;
  });

  try {
    for (let i = 0; i < 120; i++) {
      if (launchErr) throw launchErr;
      if (child.exitCode !== null) {
        throw new Error(`Game server exited during startup: ${stderr.trim()}`);
      }
      try {
        const res = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(500) });
        if (res.ok) return { wsUrl: origin.replace('http:', 'ws:'), stop };
      } catch {
        // Still starting.
      }
      await sleep(100);
    }
    throw new Error('Game server did not become ready in time.');
  } catch (err) {
    stop();
    throw err;
  }
}

function makeTimestampSlug(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

async function calibrateCpuClockOffsetUs(cdp: CDPSession, page: Page): Promise<number> {
  await cdp.send('Profiler.start');
  await sleep(15);
  const perfNowMs = await page.evaluate(() => performance.now());
  const { profile } = (await cdp.send('Profiler.stop')) as { profile: CpuProfile };
  return profile.endTime - perfNowMs * 1000;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      server: { type: 'string' },
      practice: { type: 'boolean' },
      'level-18': { type: 'boolean' },
      'min-fps': { type: 'string', default: '100' },
      threshold: { type: 'string' },
      'chunk-seconds': { type: 'string', default: '60' },
      uncapped: { type: 'boolean' },
      out: { type: 'string', default: '.tmp/hitch-reports' },
      'list-gpus': { type: 'boolean' },
      gpu: { type: 'string', default: '0' },
      'no-cpu-profile': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(help);
    return;
  }

  const minFps = Number(values['min-fps']);
  if (!Number.isFinite(minFps) || minFps < 1 || minFps > 500) {
    throw new Error('--min-fps must be between 1 and 500.');
  }
  const thresholdMs = values.threshold !== undefined ? Number(values.threshold) : Number((1000 / minFps).toFixed(2));
  const chunkSeconds = Number(values['chunk-seconds']);
  if (!Number.isFinite(thresholdMs) || thresholdMs < 2) {
    throw new Error('--threshold must be a number >= 2 ms.');
  }
  if (!Number.isFinite(chunkSeconds) || chunkSeconds < 5 || chunkSeconds > 120) {
    throw new Error('--chunk-seconds must be between 5 and 120.');
  }

  const gpuIndex = Number(values.gpu);
  const needsAdapters = Boolean(values['list-gpus']) || gpuIndex > 0;
  const adapters = needsAdapters ? await listAdapters() : [];
  if (values['list-gpus']) {
    console.log('  0. Chrome default');
    adapters.forEach((a, i) => console.log(`  ${i + 1}. ${a.name}`));
    return;
  }
  if (!Number.isInteger(gpuIndex) || gpuIndex < 0 || gpuIndex > adapters.length) {
    throw new Error('Choose a valid GPU number from --list-gpus.');
  }
  const adapter = gpuIndex === 0 ? undefined : adapters[gpuIndex - 1];
  if (adapter && !adapter.luid) {
    throw new Error('Direct GPU selection requires Windows. Use --gpu 0.');
  }

  const outDir = resolve(values.out);
  await mkdir(outDir, { recursive: true });
  const runSlug = makeTimestampSlug();

  let vite: ViteDevServer | undefined;
  let localServer: Awaited<ReturnType<typeof startLocalGameServer>> | undefined;

  let clientUrl = values.url;
  if (!clientUrl) {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      root: resolve('packages/client'),
      logLevel: 'warn',
      cacheDir: resolve('node_modules/.vite-dev-hitch'),
      server: { host: '127.0.0.1', port: 0 },
    });
    await vite.listen();
    const addr = vite.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('Vite did not open a local port.');
    clientUrl = `http://127.0.0.1:${addr.port}/`;
  }

  let serverUrl = values.server;
  if (!serverUrl && !values.url) {
    const serverEnv: Record<string, string> = {};
    if (values.practice) serverEnv.PRACTICE_MODE = 'true';
    if (values['level-18']) serverEnv.START_AT_LEVEL_18 = 'true';
    localServer = await startLocalGameServer(serverEnv);
    serverUrl = localServer.wsUrl;
  }

  const gpuArgs = adapter
    ? ['--use-gl=angle', '--use-angle=d3d11', `--use-adapter-luid=${adapter.luid}`]
    : [];
  const uncappedArgs = values.uncapped
    ? ['--disable-frame-rate-limit', '--disable-gpu-vsync']
    : [];
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--enable-gpu', ...gpuArgs, ...uncappedArgs],
  });

  const terminal = process.stdin.isTTY
    ? createInterface({ input: process.stdin, output: process.stdout })
    : undefined;

  const incidents: AnalyzedHitchIncident[] = [];
  const savedProfileByIncidentId = new Map<
    number,
    { incident: AnalyzedHitchIncident; file: string }
  >();
  let latestSummary: SessionFrameSummary = {
    totalFrames: 0,
    sessionSeconds: 0,
    avgFps: 0,
    below100Frames: 0,
    below60Frames: 0,
    below30Frames: 0,
    hitchesOverThreshold: 0,
    worstFrameMs: 0,
    buckets: {
      under6ms: 0,
      ms6to10: 0,
      ms10to16: 0,
      ms16to33: 0,
      ms33to50: 0,
      ms50to100: 0,
      ms100to250: 0,
      ms250to500: 0,
      ms500to1000: 0,
      over1000ms: 0,
    },
  };
  let renderer = 'unknown';

  try {
    const page = await browser.newPage({ viewport: null });
    page.on('pageerror', (err) => {
      console.error(`[pageerror] ${err.message}`);
    });
    await installHitchInitScript(page, thresholdMs, minFps);

    const cdp = await page.context().newCDPSession(page);
    const useCpuProfile = !values['no-cpu-profile'];
    if (useCpuProfile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 2000 });
    }

    await page.goto(clientUrl);
    renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    });

    const diag = await getProbeDiagnostics(page);
    if (!diag?.ready) {
      throw new Error('Hitch probe failed to initialize in Chrome. Check [pageerror] output above.');
    }

    if (serverUrl) {
      const input = page.getByPlaceholder('ws://localhost:3000');
      let inputVisible = false;
      try {
        inputVisible = await input.isVisible();
      } catch {
        inputVisible = false;
      }
      if (inputVisible) {
        await input.fill(serverUrl);
      }
    }

    let clockOffsetUs = useCpuProfile ? await calibrateCpuClockOffsetUs(cdp, page) : 0;
    let profilerRunning = false;
    let chunkStartedAtMs = Date.now();

    const startChunk = async () => {
      if (!useCpuProfile || profilerRunning) return;
      await cdp.send('Profiler.start');
      profilerRunning = true;
      chunkStartedAtMs = Date.now();
    };

    const considerSavingRawProfile = async (
      incident: AnalyzedHitchIncident,
      profile: CpuProfile
    ) => {
      if (incident.wasHiddenDuringFrame || incident.gamePhase !== 'arena') return;
      const entries = Array.from(savedProfileByIncidentId.entries()).sort((a, b) =>
        compareIncidentImportance(a[1].incident, b[1].incident)
      );
      if (
        entries.length >= 3 &&
        compareIncidentImportance(incident, entries[entries.length - 1]![1].incident) >= 0
      ) {
        return;
      }
      const fileName = `hitch-${runSlug}-${incident.severity}-id${incident.id}-${Math.round(incident.frameMs)}ms.cpuprofile`;
      const fullPath = join(outDir, fileName);
      await writeFile(fullPath, JSON.stringify(profile), 'utf8');
      incident.savedCpuProfileFile = fullPath;
      savedProfileByIncidentId.set(incident.id, { incident, file: fullPath });
      if (savedProfileByIncidentId.size > 3) {
        const updated = Array.from(savedProfileByIncidentId.entries()).sort((a, b) =>
          compareIncidentImportance(a[1].incident, b[1].incident)
        );
        const drop = updated[updated.length - 1];
        if (drop) savedProfileByIncidentId.delete(drop[0]);
      }
    };

    const rotateAndAnalyze = async (restartAfter: boolean, flushActive = false) => {
      // Flush any completed/in-progress real episode BEFORE stopping the profiler,
      // and suppress probe recording during Profiler.stop/start so rotation never records itself.
      try {
        await beginProbeRotation(page);
      } catch {
        return;
      }

      let stoppedProfile: CpuProfile | null = null;
      if (useCpuProfile && profilerRunning) {
        try {
          const res = (await cdp.send('Profiler.stop')) as { profile: CpuProfile };
          stoppedProfile = res.profile;
        } catch {
          stoppedProfile = null;
        }
        profilerRunning = false;
      }
      if (restartAfter && useCpuProfile) {
        try {
          await cdp.send('Profiler.start');
          profilerRunning = true;
        } catch {
          profilerRunning = false;
        }
      }
      if (restartAfter) {
        chunkStartedAtMs = Date.now();
      }

      let drained: Awaited<ReturnType<typeof drainPendingHitches>> | null = null;
      try {
        drained = await drainPendingHitches(page, flushActive);
      } catch {
        return;
      }

      latestSummary = drained.summary;
      if (stoppedProfile) {
        clockOffsetUs = stoppedProfile.endTime - drained.perfNowMs * 1000;
      }

      if (drained.hitches.length === 0) return;

      const chunkAnalyzed: AnalyzedHitchIncident[] = [];
      for (const raw of drained.hitches) {
        const winStartUs = raw.startPerfMs * 1000 + clockOffsetUs - 15_000;
        const winEndUs = raw.endPerfMs * 1000 + clockOffsetUs + 15_000;
        const cpu = stoppedProfile
          ? analyzeCpuProfileWindow(stoppedProfile, winStartUs, winEndUs)
          : null;
        const analyzed: AnalyzedHitchIncident = {
          ...raw,
          likelyCause: classifyLikelyCause(raw, cpu),
          cpu,
        };
        if (stoppedProfile) {
          await considerSavingRawProfile(analyzed, stoppedProfile);
        }
        incidents.push(analyzed);
        chunkAnalyzed.push(analyzed);
      }

      // Keep top 80 most important incidents in memory for bounded RAM over long sessions.
      if (incidents.length > 120) {
        incidents.sort(compareIncidentImportance);
        incidents.length = 80;
      }

      // Print severe/freeze incidents immediately; summarize moderate/minor dips per chunk.
      const visible = chunkAnalyzed.filter((i) => !i.wasHiddenDuringFrame);
      const urgent = visible
        .filter((i) => i.severity === 'freeze' || i.severity === 'severe')
        .sort(compareIncidentImportance);
      for (const item of urgent.slice(0, 5)) {
        console.log(formatLiveHitchAlert(item));
      }
      const lighter = visible
        .filter((i) => i.severity === 'moderate' || i.severity === 'minor')
        .sort(compareIncidentImportance);
      if (lighter.length > 0) {
        const worstLight = lighter[0]!;
        console.log(
          `[chunk] +${lighter.length} dip(s) <${minFps} FPS (worst: ${formatLiveHitchAlert(worstLight)})`
        );
      }
    };

    await startChunk();

    console.log('');
    console.log('=== Zoonexus Interactive FPS Drop & Freeze Recorder ===');
    console.log(`Renderer      : ${renderer}`);
    console.log(`Client URL    : ${clientUrl}`);
    if (serverUrl) console.log(`Game Server   : ${serverUrl}`);
    console.log(
      `Threshold     : < ${minFps} FPS (>= ${thresholdMs.toFixed(1)} ms frame time) | rolling ${chunkSeconds}s V8 CPU chunks`
    );
    console.log('Severe drops (<= 30 FPS) & freezes print immediately; <100 FPS dips summarize per chunk.');
    console.log('Press Enter, Ctrl+C, or close the Chrome window when done to write the sorted report.');
    console.log('');

    let stopping = false;
    let resolveStop!: () => void;
    const stopPromise = new Promise<void>((res) => {
      resolveStop = res;
    });
    const triggerStop = () => {
      if (stopping) return;
      stopping = true;
      resolveStop();
    };

    browser.once('disconnected', triggerStop);
    page.once('close', triggerStop);
    process.once('SIGINT', triggerStop);

    if (terminal) {
      void (async () => {
        try {
          await terminal.question('');
          triggerStop();
        } catch {
          // Closed early.
        }
      })();
    }

    const chunkMs = chunkSeconds * 1000;
    let announcedArenaAttach = false;
    while (!stopping) {
      await Promise.race([sleep(1500), stopPromise]);
      if (stopping) break;

      let status: Awaited<ReturnType<typeof peekPendingHitchStatus>>;
      try {
        status = await peekPendingHitchStatus(page);
      } catch {
        triggerStop();
        break;
      }

      if (status.babylonAttached && !announcedArenaAttach) {
        announcedArenaAttach = true;
        console.log('[probe] Arena scene attached (Babylon + GPU instrumentation active).');
      } else if (!status.babylonAttached && announcedArenaAttach) {
        announcedArenaAttach = false;
      }

      const chunkAgeMs = Date.now() - chunkStartedAtMs;
      // Rotate only on the natural chunk boundary so Profiler.stop() never interrupts gameplay mid-fight.
      if (chunkAgeMs >= chunkMs) {
        await rotateAndAnalyze(true, false);
      }
    }

    if (!page.isClosed()) {
      await rotateAndAnalyze(false, true);
    }

    const sortedAll = incidents.slice().sort(compareIncidentImportance);
    await resolveIncidentSourceMaps(sortedAll.slice(0, 30));
    const mdPath = join(outDir, `hitch-report-${runSlug}.md`);
    const jsonPath = join(outDir, `hitch-report-${runSlug}.json`);
    const latestMdPath = join(outDir, 'latest.md');
    const latestJsonPath = join(outDir, 'latest.json');
    const markdown = buildMarkdownReport({
      renderer,
      url: clientUrl,
      thresholdMs,
      minFps,
      summary: latestSummary,
      incidents: sortedAll,
    });
    const jsonPayload = JSON.stringify(
      {
        renderer,
        url: clientUrl,
        minFps,
        thresholdMs,
        summary: latestSummary,
        incidents: sortedAll,
      },
      null,
      2
    );
    await Promise.all([
      writeFile(mdPath, markdown, 'utf8'),
      writeFile(jsonPath, jsonPayload, 'utf8'),
      writeFile(latestMdPath, markdown, 'utf8'),
      writeFile(latestJsonPath, jsonPayload, 'utf8'),
    ]);

    const inGameIncidents = sortedAll.filter((i) => !i.wasHiddenDuringFrame);
    console.log('');
    console.log('=== Recording Stopped ===');
    console.log(
      `Captured ${latestSummary.totalFrames} frames over ${latestSummary.sessionSeconds.toFixed(1)}s (avg ${latestSummary.avgFps.toFixed(1)} FPS, worst ${latestSummary.worstFrameMs.toFixed(1)} ms).`
    );
    console.log(
      `Frames below 100/60/30 FPS: ${latestSummary.below100Frames} / ${latestSummary.below60Frames} / ${latestSummary.below30Frames}`
    );
    console.log(`Recorded episodes (< ${minFps} FPS): ${inGameIncidents.length}`);
    if (inGameIncidents.length > 0) {
      console.log('Top issues (most important -> least important):');
      for (const item of inGameIncidents.slice(0, 8)) {
        console.log(`  - ${formatLiveHitchAlert(item)}`);
      }
    }
    console.log(`Markdown report : ${mdPath}`);
    console.log(`JSON report     : ${jsonPath}`);
    console.log('');
  } finally {
    terminal?.close();
    localServer?.stop();
    await Promise.allSettled([browser.close(), vite?.close()]);
  }
}

void (async () => {
  try {
    await main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
})();
