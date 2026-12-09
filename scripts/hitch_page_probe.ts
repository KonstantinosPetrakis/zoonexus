import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import type { RawHitchIncident, SessionFrameSummary } from './hitch_profile_analyzer';

export interface ProbeStatus {
  pendingCount: number;
  hasSevereOrFreeze: boolean;
  babylonAttached: boolean;
  totalFrames: number;
  lastHudFps: number;
}

export interface ProbeDiagnostics {
  ready: boolean;
  totalFrames: number;
  babylonAttached: boolean;
  gameClientAttached: boolean;
  lastHudFps: number;
}

interface BrowserHitchProbeApi {
  ready: boolean;
  peekStatus(): ProbeStatus;
  beginRotation(): void;
  drain(flushActive: boolean): {
    perfNowMs: number;
    hitches: RawHitchIncident[];
    summary: SessionFrameSummary;
  };
  getDiagnostics(): ProbeDiagnostics;
}

declare global {
  interface Window {
    __zoonexusHitchProbe?: BrowserHitchProbeApi;
  }
}

const PROBE_SCRIPT_PATH = fileURLToPath(new URL('./hitch_browser_probe.js', import.meta.url));

/**
 * Installs the plain-JS browser probe verbatim via `addInitScript({ content })`
 * so tsx/esbuild never injects helper calls like `__name` into serialized page code.
 */
export async function installHitchInitScript(
  page: Page,
  thresholdMs: number,
  minFps: number
): Promise<void> {
  const probeSource = await readFile(PROBE_SCRIPT_PATH, 'utf8');
  const bootstrap = `${probeSource}\nwindow.__zoonexusHitchInit(${JSON.stringify({ thresholdMs, minFps })});`;
  await page.addInitScript({ content: bootstrap });
}

export async function getProbeDiagnostics(page: Page): Promise<ProbeDiagnostics | null> {
  return await page.evaluate(() => window.__zoonexusHitchProbe?.getDiagnostics() ?? null);
}

export async function peekPendingHitchStatus(page: Page): Promise<ProbeStatus> {
  return await page.evaluate(
    () =>
      window.__zoonexusHitchProbe?.peekStatus() ?? {
        pendingCount: 0,
        hasSevereOrFreeze: false,
        babylonAttached: false,
        totalFrames: 0,
        lastHudFps: 0,
      }
  );
}

export async function beginProbeRotation(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__zoonexusHitchProbe?.beginRotation();
  });
}

export async function drainPendingHitches(
  page: Page,
  flushActive = false
): Promise<{
  perfNowMs: number;
  hitches: RawHitchIncident[];
  summary: SessionFrameSummary;
}> {
  return await page.evaluate((shouldFlush: boolean) => {
    const api = window.__zoonexusHitchProbe;
    if (api) return api.drain(shouldFlush);
    return {
      perfNowMs: performance.now(),
      hitches: [],
      summary: {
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
      },
    };
  }, flushActive);
}
