import type { Page } from 'playwright';
import type { PerformanceStatsSnapshot } from '../packages/client/src/game/performance_monitor';

export interface ProfileGraphicsSettings {
  antiAliasing: 'off' | 'fxaa' | 'high';
  shadows: 'off' | 'medium' | 'high';
  surface: 'low' | 'medium' | 'high';
  effects: 'off' | 'on';
}

interface Counter {
  count: number;
  current: number;
}

interface ProfileEngine {
  getCaps(): { timerQuery: object | null };
  getRenderWidth(): number;
  getRenderHeight(): number;
  onEndFrameObservable: {
    add(callback: () => void): object;
    remove(observer: object): void;
  };
}

interface ProfileScene {
  activeCamera: { target: { set(x: number, y: number, z: number): void } };
  getEngine(): ProfileEngine;
  getActiveIndices(): number;
  getActiveBones(): number;
  getActiveMeshes(): { length: number };
  meshes: { length: number };
  skeletons: { length: number };
  animationGroups: { length: number };
}

interface BabylonModule {
  EngineStore: { LastCreatedScene: ProfileScene | null };
  EngineInstrumentation: new (engine: ProfileEngine) => {
    captureGPUFrameTime: boolean;
    gpuFrameTimeCounter: Counter;
    dispose(): void;
  };
  SceneInstrumentation: new (scene: ProfileScene) => {
    captureFrameTime: boolean;
    captureRenderTime: boolean;
    captureAnimationsTime: boolean;
    captureActiveMeshesEvaluationTime: boolean;
    captureRenderTargetsRenderTime: boolean;
    frameTimeCounter: Counter;
    renderTimeCounter: Counter;
    animationsTimeCounter: Counter;
    activeMeshesEvaluationTimeCounter: Counter;
    renderTargetsRenderTimeCounter: Counter;
    drawCallsCounter: Counter;
    dispose(): void;
  };
}

interface GameModule {
  gameClient: {
    perfMonitor: { getStats(): PerformanceStatsSnapshot };
    setTelemetryHighFrequency(active: boolean): void;
  };
}

interface GraphicsModule {
  getGraphicsSettings(): ProfileGraphicsSettings;
}

// Rapid camera sweep + shake path across Top Lane, Mid River, and Bot Lane.
const LANE_SHAKE_ROUTE: ReadonlyArray<readonly [number, number, number]> = [
  [-85, 0, 54],
  [-30, 0, 30],
  [25, 0, 28],
  [85, 0, 54],
  [35, 0, 0],
  [-35, 0, -15],
  [-85, 0, -72],
  [0, 0, -63],
  [85, 0, -72],
  [0, 0, -63],
  [-70, 0, 48],
  [70, 0, -70],
];

export type SceneCaptureKind = 'scene1' | 'scene2';

export interface CaptureSceneOptions {
  sceneKind: SceneCaptureKind;
  durationMs: number;
  roamFraction?: number;
  fixedCameraTarget?: readonly [number, number, number];
}

export interface RawSceneCapture {
  width: number;
  height: number;
  graphicsSettings: ProfileGraphicsSettings;
  frames: number[];
  jsFrameMs: number[];
  drawMs: number[];
  animMs: number[];
  activeMeshesMs: number[];
  renderTargetsMs: number[];
  gpuMs: number[];
  drawCalls: number[];
  activeMeshes: number[];
  activeTris: number[];
  activeBones: number[];
  sceneTotals: {
    totalMeshes: number;
    totalSkeletons: number;
    totalAnimationGroups: number;
  };
  network: {
    maxPingMs: number;
    maxSnapshotJitterMs: number;
    maxServerTickMs: number;
    maxRttJitterMs: number;
    droppedTicks: number;
  };
  waypointsReached?: string[];
  spellsCast?: number;
  attacksIssued?: number;
}

export async function captureSceneFrames(
  page: Page,
  options: CaptureSceneOptions
): Promise<RawSceneCapture> {
  const roamMs =
    options.sceneKind === 'scene1'
      ? Math.round(options.durationMs * (options.roamFraction ?? 0.55))
      : 0;

  return await page.evaluate(
    async ({ sceneKind, durationMs, roamMs, laneShakeRoute, fixedTarget }) => {
      const babylonUrl = performance.getEntriesByType('resource')
        .find((entry) => /\/deps\/@babylonjs_core\.js(?:\?|$)/.test(entry.name))?.name;
      if (!babylonUrl) throw new Error('Babylon module missing. Use the Vite development client.');
      const babylon: BabylonModule = await import(babylonUrl);
      const scene = babylon.EngineStore.LastCreatedScene;
      if (!scene) throw new Error('No arena scene is running.');

      const gameClientUrl = '/src/network/game_client.ts';
      const graphicsUrl = '/src/game/graphics_settings.ts';
      const { gameClient }: GameModule = await import(gameClientUrl);
      const { getGraphicsSettings }: GraphicsModule = await import(graphicsUrl);
      const graphicsSettings = getGraphicsSettings();

      const engine = scene.getEngine();
      const sceneTimers = new babylon.SceneInstrumentation(scene);
      const engineTimers = new babylon.EngineInstrumentation(engine);
      sceneTimers.captureFrameTime = true;
      sceneTimers.captureRenderTime = true;
      sceneTimers.captureAnimationsTime = true;
      sceneTimers.captureActiveMeshesEvaluationTime = true;
      sceneTimers.captureRenderTargetsRenderTime = true;
      engineTimers.captureGPUFrameTime = Boolean(engine.getCaps().timerQuery);
      gameClient.setTelemetryHighFrequency(true);

      const frames: number[] = [];
      const jsFrameMs: number[] = [];
      const drawMs: number[] = [];
      const animMs: number[] = [];
      const activeMeshesMs: number[] = [];
      const renderTargetsMs: number[] = [];
      const gpuMs: number[] = [];
      const drawCalls: number[] = [];
      const activeMeshes: number[] = [];
      const activeTris: number[] = [];
      const activeBones: number[] = [];
      let maxPingMs = 0;
      let maxSnapshotJitterMs = 0;
      let maxServerTickMs = 0;
      let maxRttJitterMs = 0;
      const initial = gameClient.perfMonitor.getStats();
      const startedAt = performance.now();
      let previousFrame: number | undefined;
      let gpuSampleCount = engineTimers.gpuFrameTimeCounter.count;

      let roamPromise: Promise<{ reached: string[]; error?: string }> | undefined;
      let combatPromise: Promise<{ spellsCast: number; attacksIssued: number; error?: string }> | undefined;

      if (sceneKind === 'scene1') {
        roamPromise = window.runProfileScene1Roam?.(roamMs);
      } else {
        if (fixedTarget) {
          scene.activeCamera.target.set(fixedTarget[0], fixedTarget[1], fixedTarget[2]);
        }
        combatPromise = window.runProfileScene2Combat?.(durationMs);
      }

      await new Promise<void>((resolve, reject) => {
        const watchdog = setTimeout(() => {
          engine.onEndFrameObservable.remove(onFrame);
          reject(new Error(`Frame capture timed out during ${sceneKind}. Keep Chrome visible or use --headless.`));
        }, durationMs + 20_000);

        const onFrame = engine.onEndFrameObservable.add(() => {
          const now = performance.now();
          const elapsed = now - startedAt;
          if (previousFrame !== undefined) {
            frames.push(now - previousFrame);
            jsFrameMs.push(sceneTimers.frameTimeCounter.current);
            drawMs.push(sceneTimers.renderTimeCounter.current);
            animMs.push(sceneTimers.animationsTimeCounter.current);
            activeMeshesMs.push(sceneTimers.activeMeshesEvaluationTimeCounter.current);
            renderTargetsMs.push(sceneTimers.renderTargetsRenderTimeCounter.current);
            drawCalls.push(sceneTimers.drawCallsCounter.current);
            activeMeshes.push(scene.getActiveMeshes().length);
            activeTris.push(Math.round(scene.getActiveIndices() / 3));
            activeBones.push(scene.getActiveBones());
          }
          previousFrame = now;

          const gpu = engineTimers.gpuFrameTimeCounter;
          if (gpu.count !== gpuSampleCount) {
            gpuMs.push(gpu.current / 1_000_000);
            gpuSampleCount = gpu.count;
          }

          const net = gameClient.perfMonitor.getStats();
          maxPingMs = Math.max(maxPingMs, net.rawPingMs);
          maxSnapshotJitterMs = Math.max(maxSnapshotJitterMs, net.snapshotJitterMs);
          maxServerTickMs = Math.max(maxServerTickMs, net.serverTickMs);
          maxRttJitterMs = Math.max(maxRttJitterMs, net.rttJitterMs);

          if (elapsed >= durationMs) {
            engine.onEndFrameObservable.remove(onFrame);
            clearTimeout(watchdog);
            resolve();
            return;
          }

          if (sceneKind === 'scene1' && elapsed >= roamMs) {
            const shakeDuration = Math.max(1, durationMs - roamMs);
            const shakeElapsed = elapsed - roamMs;
            const progress = Math.min(0.9999, shakeElapsed / shakeDuration) * (laneShakeRoute.length - 1);
            const index = Math.floor(progress);
            const fraction = progress - index;
            const from = laneShakeRoute[index]!;
            const to = laneShakeRoute[index + 1]!;
            const tSec = shakeElapsed / 1000;
            const shakeX = Math.sin(tSec * 28) * 9;
            const shakeZ = Math.cos(tSec * 23) * 7;
            scene.activeCamera.target.set(
              from[0] + (to[0] - from[0]) * fraction + shakeX,
              from[1] + (to[1] - from[1]) * fraction,
              from[2] + (to[2] - from[2]) * fraction + shakeZ
            );
          } else if (sceneKind === 'scene2' && fixedTarget) {
            scene.activeCamera.target.set(fixedTarget[0], fixedTarget[1], fixedTarget[2]);
          }
        });
      });

      const { droppedTicks } = gameClient.perfMonitor.getStats();
      const totalMeshes = scene.meshes.length;
      const totalSkeletons = scene.skeletons.length;
      const totalAnimationGroups = scene.animationGroups.length;
      gameClient.setTelemetryHighFrequency(false);
      sceneTimers.dispose();
      engineTimers.dispose();

      const roamResult = roamPromise ? await roamPromise : undefined;
      if (roamResult?.error) throw new Error(roamResult.error);
      const combatResult = combatPromise ? await combatPromise : undefined;
      if (combatResult?.error) throw new Error(combatResult.error);

      return {
        width: engine.getRenderWidth(),
        height: engine.getRenderHeight(),
        graphicsSettings,
        frames,
        jsFrameMs,
        drawMs,
        animMs,
        activeMeshesMs,
        renderTargetsMs,
        gpuMs,
        drawCalls,
        activeMeshes,
        activeTris,
        activeBones,
        sceneTotals: { totalMeshes, totalSkeletons, totalAnimationGroups },
        waypointsReached: roamResult?.reached,
        spellsCast: combatResult?.spellsCast,
        attacksIssued: combatResult?.attacksIssued,
        network: {
          maxPingMs,
          maxSnapshotJitterMs,
          maxServerTickMs,
          maxRttJitterMs,
          droppedTicks: droppedTicks - initial.droppedTicks,
        },
      };
    },
    {
      sceneKind: options.sceneKind,
      durationMs: options.durationMs,
      roamMs,
      laneShakeRoute: LANE_SHAKE_ROUTE,
      fixedTarget: options.fixedCameraTarget ?? null,
    }
  );
}
