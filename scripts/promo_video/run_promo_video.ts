import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer as createViteServer, ViteDevServer } from 'vite';
import { VIRTUAL_CLOCK_INIT_SCRIPT } from './browser/virtual_clock';
import {
  SceneClipResult,
  startSceneCapturePipe,
  stitchAndEncodeMaster,
} from './ffmpeg_pipeline';
import {
  ASPECT_RESOLUTIONS,
  AspectPreset,
  PROMO_SCENES,
  PromoBrowserBootConfig,
  PromoDirectorApi,
  PromoRunConfig,
  SceneNumber,
  VideoFormatPreset,
} from './promo_types';
import { createVitePromoPlugin } from './vite_promo_plugin';

declare const __PROMO_DIRECTOR__: PromoDirectorApi | undefined;

const HELP_TEXT = `Usage: pnpm promo:video [options]

  --aspect <preset>     Aspect ratio preset: 16:9 (default), 9:16, 21:9
  --size <WxH>          Explicit pixel resolution overriding --aspect
  --fps <n>             Target output video FPS after temporal downsample (default 30)
  --render-fps <n>      Internal simulation/capture FPS before reduction (default 2x --fps)
  --format <fmt>        Output container/codec: mp4 (default), webm (VP9+Opus), or both
  --max-mb <n>          Two-pass size budget in MB (e.g. 10)
  --web                 Web-ready preset: 30fps, <=10MB two-pass compression, webm (overridable via --format/--fps)
  --scenes <list>       Comma-separated scenes to capture: 1..6 (default 1,2,3,4,5,6)
  --out <path>          Output video path (default dist/promo/zoonexus_promo[_<aspect>].mp4 or .webm)
  --logo <path>         Path to transparent Zoonexus GIF (default scripts/promo_video/zoonexus.gif)
  --music <path>        Path to background music track (default scripts/promo_video/zoonexus.mp3 if present)
  --no-music            Disable background music track while keeping SFX & announcer
  --no-audio            Disable all audio (SFX, announcer, and music)
  --headed              Show the Chromium browser window during capture
  --keep-temp           Keep intermediate per-scene videos and captured frame PNGs
  --help                Show this help`;

function parseAspect(raw: string | undefined): AspectPreset {
  if (raw === '16:9' || raw === '9:16' || raw === '21:9') return raw;
  throw new Error(`Invalid --aspect "${raw}". Expected 16:9, 9:16, or 21:9.`);
}

function parseFormat(raw: string | undefined): VideoFormatPreset {
  if (raw === 'mp4' || raw === 'webm' || raw === 'both') return raw;
  throw new Error(`Invalid --format "${raw}". Expected mp4, webm, or both.`);
}

function parseScenes(raw: string | undefined): SceneNumber[] {
  if (!raw) return [1, 2, 3, 4, 5, 6];
  const out: SceneNumber[] = [];
  for (const part of raw.trim().split(/[,\s]+/)) {
    const n = Number(part.trim());
    if (n !== 1 && n !== 2 && n !== 3 && n !== 4 && n !== 5 && n !== 6) {
      throw new Error(`Invalid scene number "${part}" in --scenes. Use 1..6.`);
    }
    if (!out.includes(n)) out.push(n);
  }
  if (out.length === 0) throw new Error('Specify at least one scene in --scenes.');
  return out;
}

function parseCliArgs(): PromoRunConfig {
  const { values } = parseArgs({
    options: {
      aspect: { type: 'string', default: '16:9' },
      size: { type: 'string' },
      fps: { type: 'string' },
      'render-fps': { type: 'string' },
      format: { type: 'string' },
      'max-mb': { type: 'string' },
      web: { type: 'boolean', default: false },
      scenes: { type: 'string' },
      out: { type: 'string' },
      logo: { type: 'string', default: 'scripts/promo_video/zoonexus.gif' },
      music: { type: 'string' },
      'no-music': { type: 'boolean', default: false },
      'no-audio': { type: 'boolean', default: false },
      headed: { type: 'boolean', default: false },
      'keep-temp': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  const aspect = parseAspect(values.aspect);
  const baseRes = ASPECT_RESOLUTIONS[aspect];
  let width = baseRes.width;
  let height = baseRes.height;

  if (values.size) {
    const match = /^(\d+)x(\d+)$/i.exec(values.size.trim());
    if (!match) throw new Error('Use --size WxH (e.g. 1920x1080).');
    width = Number(match[1]);
    height = Number(match[2]);
  }

  const isWeb = Boolean(values.web);
  const fps = Number(values.fps ?? '30');
  if (!Number.isFinite(fps) || fps <= 0) throw new Error('--fps must be positive.');
  // Default renderFps to exact 2x output fps so downsampling never introduces 3:2 pulldown judder
  const renderFps = values['render-fps'] !== undefined ? Number(values['render-fps']) : fps * 2;
  if (!Number.isFinite(renderFps) || renderFps <= 0) {
    throw new Error('--render-fps must be positive.');
  }
  if (renderFps < fps) {
    throw new Error(`--render-fps (${renderFps}) must be >= --fps (${fps}).`);
  }

  const format = parseFormat(values.format ?? (isWeb ? 'webm' : 'mp4'));
  const maxSizeMbRaw = values['max-mb'] ?? (isWeb ? '10' : undefined);
  const maxSizeMb = maxSizeMbRaw !== undefined ? Number(maxSizeMbRaw) : null;
  if (maxSizeMb !== null && (!Number.isFinite(maxSizeMb) || maxSizeMb <= 0)) {
    throw new Error('--max-mb must be a positive number.');
  }

  const rootDir = resolve('.');
  const aspectSuffix = aspect === '16:9' ? '' : `_${aspect.replace(':', 'x')}`;
  const ext = format === 'webm' ? 'webm' : 'mp4';
  const defaultOut = `dist/promo/zoonexus_promo${aspectSuffix}.${ext}`;
  const outPath = resolve(rootDir, values.out ?? defaultOut);
  const logoPath = resolve(rootDir, values.logo);
  if (!existsSync(logoPath)) {
    throw new Error(`Transparent Zoonexus GIF not found at "${logoPath}". Pass --logo <path>.`);
  }

  let musicPath: string | null = null;
  if (!values['no-music']) {
    if (values.music) {
      musicPath = resolve(rootDir, values.music);
      if (!existsSync(musicPath)) {
        throw new Error(`Background music file not found at "${musicPath}".`);
      }
    } else {
      const defaultMusic = resolve(rootDir, 'scripts/promo_video/zoonexus.mp3');
      if (existsSync(defaultMusic)) {
        musicPath = defaultMusic;
      }
    }
  }

  return {
    aspect,
    width,
    height,
    renderFps,
    fps,
    scenes: parseScenes(values.scenes),
    outPath,
    format,
    maxSizeMb,
    logoPath,
    musicPath,
    headless: !values.headed,
    gpuIndex: 0,
    includeAudio: !values['no-audio'],
    keepTemp: Boolean(values['keep-temp']),
  };
}

async function main(): Promise<void> {
  const config = parseCliArgs();
  const rootDir = resolve('.');
  const tempDir = resolve(rootDir, 'dist/promo/.tmp');
  await mkdir(dirname(config.outPath), { recursive: true });
  await mkdir(tempDir, { recursive: true });

  let shatterBgPath: string | null = null;
  const fallbackBgPath = resolve(tempDir, 'scene5_last.png');
  if (existsSync(fallbackBgPath)) {
    shatterBgPath = fallbackBgPath;
  }

  let vite: ViteDevServer | undefined;
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: config.headless,
    args: ['--enable-gpu', '--force-device-scale-factor=1'],
  });

  const stop = () => {
    void browser.close();
  };
  process.once('SIGINT', stop);

  try {
    vite = await createViteServer({
      root: resolve(rootDir, 'packages/client'),
      logLevel: 'warn',
      cacheDir: resolve(rootDir, 'node_modules/.vite-promo'),
      plugins: [
        createVitePromoPlugin({
          rootDir,
          logoPath: config.logoPath,
          getShatterBgPath: () => shatterBgPath,
        }),
      ],
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
    await vite.listen();
    const addr = vite.httpServer?.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Vite dev server did not open a TCP port.');
    }
    const promoUrl = `http://127.0.0.1:${addr.port}/promo.html`;

    const context = await browser.newContext({
      viewport: { width: config.width, height: config.height },
      deviceScaleFactor: 1,
    });
    await context.addInitScript(VIRTUAL_CLOCK_INIT_SCRIPT);

    const page = await context.newPage();
    page.on('pageerror', (err) => {
      console.error(`[Promo PageError] ${err.message}`);
    });

    const cdp = await context.newCDPSession(page);
    await page.goto(promoUrl, { waitUntil: 'domcontentloaded' });

    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';
    });
    console.log(
      `Promo capture ready (${renderer}) | ${config.width}x${config.height} (${config.aspect}) | render ${config.renderFps}fps -> output ${config.fps}fps`
    );

    const bootConfig: PromoBrowserBootConfig = {
      width: config.width,
      height: config.height,
      aspect: config.aspect,
      renderFps: config.renderFps,
      logoUrl: '/promo-assets/zoonexus.gif',
      shatterBgUrl: '/promo-assets/scene5_last.png',
    };

    console.log('Waiting for promo browser runtime...');
    await page.waitForFunction(() => Boolean(Reflect.get(window, '__PROMO_DIRECTOR__')), undefined, {
      timeout: 30_000,
    });

    console.log('Booting Babylon engine and preloading Harvest Valley assets...');
    await page.evaluate(async (cfg) => {
      if (!__PROMO_DIRECTOR__) throw new Error('Promo director not initialized.');
      await __PROMO_DIRECTOR__.boot(cfg);
    }, bootConfig);

    // If capturing Scene 6 standalone without Scene 5 in this run and no prior PNG exists, capture settled final frame of Scene 5
    if (config.scenes.includes(6) && !config.scenes.includes(5) && !shatterBgPath) {
      console.log('Pre-capturing final frame of Scene 5 for standalone Scene 6 glass shatter...');
      await page.evaluate(async () => {
        if (!__PROMO_DIRECTOR__) return;
        await __PROMO_DIRECTOR__.prepareScene(5);
        await __PROMO_DIRECTOR__.stepFrame(1.85, 0.25);
        await __PROMO_DIRECTOR__.stepFrame(3.05, 1.2);
        await __PROMO_DIRECTOR__.stepFrame(3.8, 0.75);
        await __PROMO_DIRECTOR__.stepFrame(4.48, 0.68);
      });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(fallbackBgPath, Buffer.from(shot.data, 'base64'));
      shatterBgPath = fallbackBgPath;
    }

    const clips: SceneClipResult[] = [];
    const dtSec = 1 / config.renderFps;

    for (const sceneId of config.scenes) {
      const meta = PROMO_SCENES.find((s) => s.id === sceneId)!;
      const prep = await page.evaluate(async (id) => {
        if (!__PROMO_DIRECTOR__) throw new Error('Promo director not initialized.');
        return __PROMO_DIRECTOR__.prepareScene(id);
      }, sceneId);

      const frameCount = Math.max(1, Math.round(prep.durationSec * config.renderFps));
      const sceneOutPath = resolve(tempDir, `${meta.slug}.mp4`);
      const pipe = startSceneCapturePipe({
        outPath: sceneOutPath,
        renderFps: config.renderFps,
      });

      console.log(`Recording Scene ${sceneId}: ${meta.title} (${frameCount} frames @ ${config.renderFps}fps)...`);

      for (let frameIdx = 0; frameIdx < frameCount; frameIdx++) {
        const elapsedSec = frameIdx * dtSec;
        await page.evaluate(
          async ({ elapsed, dt }) => {
            await __PROMO_DIRECTOR__?.stepFrame(elapsed, dt);
          },
          { elapsed: elapsedSec, dt: dtSec }
        );

        const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 100 });
        await pipe.writeFrame(Buffer.from(shot.data, 'base64'));

        if ((frameIdx + 1) % config.renderFps === 0 || frameIdx === frameCount - 1) {
          console.log(`  Scene ${sceneId}: ${frameIdx + 1}/${frameCount} frames`);
        }

        if (sceneId === 5 && frameIdx === frameCount - 1) {
          const pngShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
          await writeFile(fallbackBgPath, Buffer.from(pngShot.data, 'base64'));
          shatterBgPath = fallbackBgPath;
        }
      }

      await pipe.finish();
      clips.push({
        sceneId,
        videoPath: sceneOutPath,
        durationSec: frameCount / config.renderFps,
        audioCues: prep.audioCues,
      });
    }

    console.log(
      `Stitching ${clips.length} scenes and encoding ${config.format} (${config.fps}fps${config.maxSizeMb ? `, <=${config.maxSizeMb}MB` : ''}) -> ${config.outPath}`
    );
    const probes = await stitchAndEncodeMaster({
      rootDir,
      tempDir,
      clips,
      outPath: config.outPath,
      format: config.format,
      maxSizeMb: config.maxSizeMb,
      renderFps: config.renderFps,
      outputFps: config.fps,
      includeAudio: config.includeAudio,
      musicPath: config.musicPath,
    });

    console.log('Master video encoded successfully:');
    console.log(JSON.stringify(probes.length === 1 ? probes[0] : probes, null, 2));
  } finally {
    process.removeListener('SIGINT', stop);
    await Promise.all([browser.close(), vite?.close()]);
    if (!config.keepTemp) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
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
