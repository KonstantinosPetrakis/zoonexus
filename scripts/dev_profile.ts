import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createPortProbe } from 'node:net';
import { extname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium, type Page } from 'playwright';
import type { ViteDevServer } from 'vite';
import { ProfileKikichaBot } from './profile_bot';
import { captureSceneFrames, type RawSceneCapture } from './profile_capture';
import { stageScene1, stageScene2 } from './profile_route';

interface Adapter {
  name: string;
  luid?: string;
}

type SceneSelection = 'all' | '1' | '2';

const help = `Usage: pnpm dev:profile [options]

  --list-gpus       List GPU numbers for this machine and exit
  --gpu <number>    Choose a listed GPU (0 uses Chrome's default)
  --cpu <rate>      Chrome CPU slowdown multiplier (1 runs at full speed)
  --size <WxH>      Override fullscreen with a fixed viewport at DPR 1
  --seconds <n>     Total capture duration across enabled scenes (default 40)
  --scene <mode>    Scenes to run: all (default, Scene 1 + Scene 2), 1, or 2
  --uncapped        Disable Chrome VSync and frame rate limit for uncapped FPS
  --screenshot <p>  Save PNG screenshot(s) during capture
  --manual          Play the match yourself during the capture
  --headless        Run the automated scenes without a browser window
  --url <url>       Use an existing Vite client instead of starting one
  --json            Write the summary as JSON to stdout and skip prompts
  --help            Show this help

Base all-in-one profiling (default):
  Enforces High + native MSAA graphics and runs Scene 1 (mid river & bush roam + lane
  camera shake) followed by Scene 2 (4v4 bot-lane minion waves + Ignatius vs Kikicha
  ability/attack duel), reporting per-scene, combined, and <60 FPS drop metrics.`;

async function listAdapters(): Promise<Adapter[]> {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  try {
    const cdp = await browser.newBrowserCDPSession();
    const { gpu } = await cdp.send('SystemInfo.getInfo');
    const devices = gpu.devices.filter((device) => device.deviceString !== 'Microsoft Basic Render Driver');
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
        const adapter = /DEVICE=0x[0-9a-f]+ \[([^\]]+)\].*LUID=\{(-?\d+,\d+)\}/i.exec(row);
        if (!adapter || row.includes('Microsoft Basic Render Driver')) return [];
        return [{ name: adapter[1]!, luid: adapter[2]! }];
      });
      if (adapters.length >= devices.length) return adapters;
      await sleep(100);
    }
    throw new Error('Chrome did not finish enumerating the GPU adapters. Try --gpu 0 to use the default.');
  } finally {
    await browser.close();
  }
}

function printAdapters(adapters: Adapter[]): void {
  console.log('  0. Chrome default');
  adapters.forEach((adapter, index) => {
    const label = adapter.luid ? '' : ' (detected, selection managed by Chrome)';
    console.log(`  ${index + 1}. ${adapter.name}${label}`);
  });
}

async function openPracticeServer(extraEnv: Record<string, string> = {}) {
  const probe = createPortProbe().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  await new Promise<void>((done) => probe.close(() => done()));
  if (!address || typeof address === 'string') throw new Error('Could not allocate a practice server port.');

  const origin = `http://127.0.0.1:${address.port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', resolve('packages/server/src/main.ts')], {
    env: {
      ...process.env,
      PORT: String(address.port),
      PRACTICE_MODE: 'true',
      START_AT_LEVEL_18: 'true',
      GAME_SPEED_MULTIPLIER: '1',
      ...extraEnv,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const stop = () => child.kill();
  let startupLog = '';
  let launchError: Error | undefined;
  child.stderr.on('data', (chunk: Buffer) => { startupLog += chunk.toString(); });
  child.on('error', (error) => { launchError = error; });
  try {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (launchError) throw launchError;
      if (child.exitCode !== null) {
        throw new Error(`Practice server exited during startup. ${startupLog.trim()}`);
      }
      try {
        const response = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(500) });
        if (response.ok) return { url: origin.replace('http:', 'ws:'), stop };
      } catch {
        // The server is still starting.
      }
      await sleep(100);
    }
    throw new Error('Practice server did not become ready.');
  } catch (error) {
    stop();
    throw error;
  }
}

async function enterPracticeMatch(
  page: Page,
  clientUrl: string,
  serverUrl: string,
  bot?: ProfileKikichaBot
): Promise<number> {
  let usedFallback = false;
  page.on('console', (message) => {
    if (message.text().startsWith('Failed to load /models/harvest_valley.glb')) usedFallback = true;
  });
  await page.goto(clientUrl);
  await page.getByPlaceholder('ws://localhost:3000').fill(serverUrl);
  await page.getByRole('button', { name: 'Enter Game Lobby' }).click();
  await page.getByRole('button', { name: 'Join Room' }).first().click();
  await page.getByRole('button', { name: 'READY UP' }).waitFor({ timeout: 15_000 });
  if (bot) {
    await bot.joinRoom('room_1');
  }
  await page.getByRole('button', { name: 'READY UP' }).click();

  const lockInBtn = page.getByRole('button', { name: 'LOCK IN CHAMPION' });
  await lockInBtn.waitFor({ timeout: 15_000 });
  const ignatiusCard = page.locator('.champion-card', { hasText: 'Ignatius' });
  if (await ignatiusCard.isVisible()) {
    await ignatiusCard.click();
  }
  await lockInBtn.click();

  await page.locator('#renderCanvas').waitFor({ timeout: 30_000 });
  const start = performance.now();
  const loading = page.getByRole('status').filter({ hasText: 'Preparing Harvest Valley' });
  await loading.waitFor({ state: 'hidden', timeout: 120_000 });
  if (bot) {
    await bot.waitForMatchInit(30_000);
  }
  if (usedFallback) throw new Error('The generated Harvest Valley GLB failed to load. Run pnpm mapgen before profiling.');
  if (await page.getByText('Harvest Valley could not load.').isVisible()) {
    throw new Error('The practice match could not load Harvest Valley.');
  }
  return Math.round(performance.now() - start);
}

function summarize(samples: number[]) {
  if (samples.length === 0) return null;
  const sorted = samples.slice().sort((a, b) => a - b);
  const percentile = (p: number) => Number(sorted[Math.ceil(sorted.length * p) - 1]!.toFixed(2));
  return {
    samples: samples.length,
    median: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: percentile(1),
  };
}

function summarizeFrameFloor(frames: number[]) {
  const frameStats = summarize(frames);
  if (!frameStats) return null;
  const totalMs = frames.reduce((sum, dt) => sum + dt, 0);
  const below60 = frames.filter((ms) => ms > 16.67).length;
  const below30 = frames.filter((ms) => ms > 33.33).length;
  const spikes = frames
    .map((ms, index) => ({ frameIndex: index, ms: Number(ms.toFixed(2)) }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5);

  return {
    avgFps: Number((1000 * frames.length / Math.max(1, totalMs)).toFixed(1)),
    minFps: Number((1000 / Math.max(0.01, frameStats.max)).toFixed(1)),
    p1Fps: Number((1000 / Math.max(0.01, frameStats.p99)).toFixed(1)),
    framesBelow60Fps: below60,
    below60FpsPercent: Number(((below60 / frames.length) * 100).toFixed(2)),
    framesBelow30Fps: below30,
    pass60FpsFloor: below60 === 0,
    worstFrameSpikes: spikes,
  };
}

function buildSceneSummary(capture: RawSceneCapture, extra: Record<string, unknown> = {}) {
  const floor = summarizeFrameFloor(capture.frames);
  return {
    ...floor,
    frameMs: summarize(capture.frames),
    jsFrameMs: summarize(capture.jsFrameMs),
    animationsMs: summarize(capture.animMs),
    activeMeshesMs: summarize(capture.activeMeshesMs),
    renderTargetsMs: summarize(capture.renderTargetsMs),
    sceneRenderMs: summarize(capture.drawMs),
    gpuMs: summarize(capture.gpuMs),
    drawCalls: summarize(capture.drawCalls),
    activeMeshes: summarize(capture.activeMeshes),
    activeTris: summarize(capture.activeTris),
    activeBones: summarize(capture.activeBones),
    sceneTotals: capture.sceneTotals,
    network: capture.network,
    ...extra,
  };
}

function mergeCaptures(captures: RawSceneCapture[]): RawSceneCapture {
  const first = captures[0]!;
  return {
    width: first.width,
    height: first.height,
    graphicsSettings: first.graphicsSettings,
    frames: captures.flatMap((c) => c.frames),
    jsFrameMs: captures.flatMap((c) => c.jsFrameMs),
    drawMs: captures.flatMap((c) => c.drawMs),
    animMs: captures.flatMap((c) => c.animMs),
    activeMeshesMs: captures.flatMap((c) => c.activeMeshesMs),
    renderTargetsMs: captures.flatMap((c) => c.renderTargetsMs),
    gpuMs: captures.flatMap((c) => c.gpuMs),
    drawCalls: captures.flatMap((c) => c.drawCalls),
    activeMeshes: captures.flatMap((c) => c.activeMeshes),
    activeTris: captures.flatMap((c) => c.activeTris),
    activeBones: captures.flatMap((c) => c.activeBones),
    sceneTotals: captures[captures.length - 1]!.sceneTotals,
    network: {
      maxPingMs: Math.max(...captures.map((c) => c.network.maxPingMs)),
      maxSnapshotJitterMs: Math.max(...captures.map((c) => c.network.maxSnapshotJitterMs)),
      maxServerTickMs: Math.max(...captures.map((c) => c.network.maxServerTickMs)),
      maxRttJitterMs: Math.max(...captures.map((c) => c.network.maxRttJitterMs)),
      droppedTicks: captures.reduce((sum, c) => sum + c.network.droppedTicks, 0),
    },
  };
}

function resolveScreenshotPath(basePath: string, suffix: string, singleScene: boolean): string {
  if (singleScene) return basePath;
  const ext = extname(basePath) || '.png';
  const stem = basePath.endsWith(ext) ? basePath.slice(0, -ext.length) : basePath;
  return `${stem}_${suffix}${ext}`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'list-gpus': { type: 'boolean' },
      gpu: { type: 'string' },
      cpu: { type: 'string' },
      size: { type: 'string' },
      seconds: { type: 'string', default: '40' },
      scene: { type: 'string', default: 'all' },
      uncapped: { type: 'boolean' },
      screenshot: { type: 'string' },
      url: { type: 'string' },
      manual: { type: 'boolean' },
      headless: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(help);
    return;
  }

  const sceneChoice = values.scene as SceneSelection;
  if (sceneChoice !== 'all' && sceneChoice !== '1' && sceneChoice !== '2') {
    throw new Error('Use --scene all, --scene 1, or --scene 2.');
  }

  const interactive = Boolean(process.stdin.isTTY && !values.json);
  const size = /^(\d+)x(\d+)$/.exec(values.size ?? '');
  const fixedSize = size && { width: Number(size[1]), height: Number(size[2]) };
  const seconds = Number(values.seconds);
  if ((values.size && (!fixedSize?.width || !fixedSize.height)) || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error('Use --size WxH and a positive --seconds value.');
  }
  const headless = values.headless ?? !process.stdin.isTTY;
  const fullscreen = !headless && !fixedSize;
  if (values.manual && (!interactive || values.headless)) {
    throw new Error('--manual requires a terminal and a visible browser.');
  }

  const needsAdapterList = values['list-gpus'] || (values.gpu === undefined ? interactive : values.gpu !== '0');
  const adapters = needsAdapterList ? await listAdapters() : [];
  if (values['list-gpus']) {
    if (values.json) {
      console.log(JSON.stringify([
        { number: 0, name: 'Chrome default', selectable: true },
        ...adapters.map((adapter, index) => ({ number: index + 1, name: adapter.name, selectable: Boolean(adapter.luid) })),
      ], null, 2));
    } else {
      printAdapters(adapters);
    }
    return;
  }

  const terminal = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  try {
    let gpuChoice = values.gpu;
    if (gpuChoice === undefined && terminal) {
      printAdapters(adapters);
      gpuChoice = await terminal.question('GPU number [0] ');
    }
    const gpuIndex = Number(gpuChoice || '0');
    if (!Number.isInteger(gpuIndex) || gpuIndex < 0 || gpuIndex > adapters.length) {
      throw new Error('Choose a GPU number from --list-gpus.');
    }
    const adapter = gpuIndex === 0 ? undefined : adapters[gpuIndex - 1];
    if (adapter && !adapter.luid) throw new Error('Direct adapter selection requires Windows. Use --gpu 0.');
    const cpu = Number(values.cpu ?? (await terminal?.question('CPU slowdown multiplier [1] ') || '1'));
    if (!Number.isFinite(cpu) || cpu < 1) throw new Error('--cpu must be a slowdown multiplier of at least 1.');

    const gpuArgs = adapter
      ? ['--use-gl=angle', '--use-angle=d3d11', `--use-adapter-luid=${adapter.luid}`]
      : [];
    const uncappedArgs = values.uncapped
      ? ['--disable-frame-rate-limit', '--disable-gpu-vsync']
      : [];
    const browser = await chromium.launch({
      channel: 'chrome',
      headless,
      args: ['--enable-gpu', '--force-device-scale-factor=1', ...gpuArgs, ...uncappedArgs],
    });

    let vite: ViteDevServer | undefined;
    let practice: Awaited<ReturnType<typeof openPracticeServer>> | undefined;
    let bot: ProfileKikichaBot | undefined;
    const stop = () => {
      bot?.close();
      void browser.close();
    };
    process.once('SIGINT', stop);

    try {
      const page = await browser.newPage(fullscreen
        ? { viewport: null }
        : { viewport: fixedSize ?? { width: 1920, height: 1080 }, deviceScaleFactor: 1 });

      // Enforce maximum graphics + native MSAA regardless of local .env or prior browser storage.
      await page.addInitScript(() => {
        localStorage.setItem('zoonexus.clientSettings.v1', JSON.stringify({
          version: 1,
          graphics: {
            antiAliasing: 'high',
            shadows: 'high',
            surface: 'high',
            effects: 'on',
          },
        }));
      });

      const renderer = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
      });
      if (!renderer) throw new Error('Chrome could not identify a WebGL 2 renderer.');
      if (adapter && !renderer.includes(adapter.name)) {
        throw new Error(`Chrome reported "${renderer}" after selecting "${adapter.name}".`);
      }

      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      if (fullscreen) {
        const { windowId } = await cdp.send('Browser.getWindowForTarget');
        await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
        await page.waitForFunction(() => innerWidth === screen.width && innerHeight === screen.height);
      }

      let clientUrl = values.url;
      if (!clientUrl) {
        process.env.VITE_GRAPHICS_AA = 'high';
        process.env.VITE_GRAPHICS_SHADOWS = 'high';
        process.env.VITE_GRAPHICS_SURFACE = 'high';
        process.env.VITE_GRAPHICS_EFFECTS = 'on';

        const { createServer: createViteServer } = await import('vite');
        vite = await createViteServer({
          root: resolve('packages/client'),
          logLevel: values.json ? 'silent' : 'warn',
          cacheDir: resolve('node_modules/.vite-dev-profile'),
          server: { host: '127.0.0.1', port: 0 },
        });
        await vite.listen();
        const address = vite.httpServer?.address();
        if (!address || typeof address === 'string') throw new Error('Vite did not open a local port.');
        clientUrl = `http://127.0.0.1:${address.port}/`;
      }

      practice = await openPracticeServer({
        PRACTICE_WAVE_CLASH: 'true',
        PRACTICE_WAVE_CLASH_WAVES: '4',
        PRACTICE_CLASH_SUSTAIN: 'true',
      });
      if (!values.manual) {
        bot = new ProfileKikichaBot(practice.url);
      }

      if (!values.json) console.log(`Profiling ${renderer} at ${cpu}× CPU slowdown.`);
      const arenaReadyMs = await enterPracticeMatch(page, clientUrl, practice.url, bot);
      const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));

      if (values.manual) {
        await terminal?.question('Press Enter to start recording, then play in Chrome. ');
        await page.bringToFront();
        const capture = await captureSceneFrames(page, {
          sceneKind: 'scene2',
          durationMs: seconds * 1000,
        });
        if (values.screenshot) {
          await page.screenshot({ path: values.screenshot });
        }
        const combined = buildSceneSummary(capture);
        const report = {
          renderer,
          cpu,
          uncapped: Boolean(values.uncapped),
          viewport,
          fullscreen,
          resolution: { width: capture.width, height: capture.height },
          graphicsSettings: capture.graphicsSettings,
          mode: 'manual',
          seconds,
          arenaReadyMs,
          fps: combined.avgFps,
          ...combined,
        };
        if (values.json) {
          console.log(JSON.stringify(report, null, 2));
        } else {
          console.log(`${report.fps} FPS avg (min ${report.minFps} FPS) at ${capture.width}×${capture.height} (manual).`);
          console.table({ frameMs: report.frameMs, sceneRenderMs: report.sceneRenderMs, gpuMs: report.gpuMs });
        }
        return;
      }

      const runScene1 = sceneChoice === 'all' || sceneChoice === '1';
      const runScene2 = sceneChoice === 'all' || sceneChoice === '2';
      const scene1Ms = runScene1 && runScene2 ? Math.round((seconds * 1000) / 2) : runScene1 ? seconds * 1000 : 0;
      const scene2Ms = runScene1 && runScene2 ? seconds * 1000 - scene1Ms : runScene2 ? seconds * 1000 : 0;

      const capturedList: RawSceneCapture[] = [];
      let scene1Summary: ReturnType<typeof buildSceneSummary> | undefined;
      let scene2Summary: ReturnType<typeof buildSceneSummary> | undefined;

      if (runScene1) {
        if (!values.json) console.log('Staging Scene 1 (mid river & bush roam + lane camera shake)...');
        await stageScene1(page);
        await page.mouse.move(viewport.width / 2, viewport.height / 2);
        const cap1 = await captureSceneFrames(page, {
          sceneKind: 'scene1',
          durationMs: scene1Ms,
          roamFraction: 0.55,
        });
        if (values.screenshot) {
          await page.screenshot({ path: resolveScreenshotPath(values.screenshot, 'scene1', !runScene2) });
        }
        capturedList.push(cap1);
        scene1Summary = buildSceneSummary(cap1, {
          name: 'mid_river_bushes_and_lane_shake',
          seconds: Number((scene1Ms / 1000).toFixed(1)),
          waypointsReached: cap1.waypointsReached ?? [],
        });
      }

      if (runScene2 && bot) {
        if (!values.json) console.log('Staging Scene 2 (4v4 minion waves + Ignatius vs Kikicha duel)...');
        await stageScene2(page, bot);
        const cap2 = await captureSceneFrames(page, {
          sceneKind: 'scene2',
          durationMs: scene2Ms,
          fixedCameraTarget: [0, 0, -63],
        });
        if (values.screenshot) {
          await page.screenshot({ path: resolveScreenshotPath(values.screenshot, 'scene2', !runScene1) });
        }
        capturedList.push(cap2);
        scene2Summary = buildSceneSummary(cap2, {
          name: '4v4_waves_and_ignatius_vs_kikicha',
          seconds: Number((scene2Ms / 1000).toFixed(1)),
          ignatiusActions: {
            spellsCast: cap2.spellsCast ?? 0,
            attacksIssued: cap2.attacksIssued ?? 0,
          },
          kikichaBotActions: bot.getStats(),
        });
      }

      const merged = mergeCaptures(capturedList);
      const elapsed = merged.frames.reduce((total, item) => total + item, 0);
      if (elapsed === 0) throw new Error('No rendered frames were captured. Keep Chrome visible or use --headless.');
      const combinedSummary = buildSceneSummary(merged);

      const report = {
        renderer,
        cpu,
        uncapped: Boolean(values.uncapped),
        viewport,
        fullscreen,
        resolution: { width: merged.width, height: merged.height },
        graphicsSettings: merged.graphicsSettings,
        mode:
          sceneChoice === 'all'
            ? 'all-in-one (Scene 1: mid river/bushes + lane shake | Scene 2: 4v4 waves + Ignatius vs Kikicha)'
            : sceneChoice === '1'
              ? 'scene1 (mid river/bushes + lane shake)'
              : 'scene2 (4v4 waves + Ignatius vs Kikicha)',
        seconds,
        arenaReadyMs,
        fps: combinedSummary.avgFps,
        combined: combinedSummary,
        scenes: {
          ...(scene1Summary ? { scene1: scene1Summary } : {}),
          ...(scene2Summary ? { scene2: scene2Summary } : {}),
        },
        // Top-level convenience mirrors of combined stats
        frameMs: combinedSummary.frameMs,
        jsFrameMs: combinedSummary.jsFrameMs,
        animationsMs: combinedSummary.animationsMs,
        activeMeshesMs: combinedSummary.activeMeshesMs,
        renderTargetsMs: combinedSummary.renderTargetsMs,
        sceneRenderMs: combinedSummary.sceneRenderMs,
        gpuMs: combinedSummary.gpuMs,
        drawCalls: combinedSummary.drawCalls,
        activeMeshes: combinedSummary.activeMeshes,
        activeTris: combinedSummary.activeTris,
        activeBones: combinedSummary.activeBones,
        sceneTotals: combinedSummary.sceneTotals,
        network: combinedSummary.network,
      };

      if (values.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `${combinedSummary.avgFps} FPS avg | min ${combinedSummary.minFps} FPS | <60 FPS frames: ${combinedSummary.framesBelow60Fps}/${merged.frames.length} (${combinedSummary.below60FpsPercent}%) at ${merged.width}×${merged.height}.`
        );
        console.table({
          combined: {
            avgFps: combinedSummary.avgFps,
            minFps: combinedSummary.minFps,
            p95Ms: combinedSummary.frameMs?.p95,
            p99Ms: combinedSummary.frameMs?.p99,
            maxMs: combinedSummary.frameMs?.max,
            below60: combinedSummary.framesBelow60Fps,
          },
          ...(scene1Summary
            ? {
                scene1: {
                  avgFps: scene1Summary.avgFps,
                  minFps: scene1Summary.minFps,
                  p95Ms: scene1Summary.frameMs?.p95,
                  p99Ms: scene1Summary.frameMs?.p99,
                  maxMs: scene1Summary.frameMs?.max,
                  below60: scene1Summary.framesBelow60Fps,
                },
              }
            : {}),
          ...(scene2Summary
            ? {
                scene2: {
                  avgFps: scene2Summary.avgFps,
                  minFps: scene2Summary.minFps,
                  p95Ms: scene2Summary.frameMs?.p95,
                  p99Ms: scene2Summary.frameMs?.p99,
                  maxMs: scene2Summary.frameMs?.max,
                  below60: scene2Summary.framesBelow60Fps,
                },
              }
            : {}),
        });
        console.log('Network', report.network);
        if (!report.gpuMs) console.log('GPU timer samples are unavailable for this browser and adapter.');
      }
    } finally {
      process.removeListener('SIGINT', stop);
      bot?.close();
      practice?.stop();
      await Promise.all([browser.close(), vite?.close()]);
    }
  } finally {
    terminal?.close();
  }
}

void (async () => {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
})();
