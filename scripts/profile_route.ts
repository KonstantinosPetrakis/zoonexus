import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'playwright';
import type { EntitySnapshot, SnapshotPacket } from '../packages/shared/src/protocol/types';
import type { Vector2D } from '../packages/shared/src/math/vector2d';
import map from '../packages/shared/src/map/data/harvest_valley.json';
import type { ProfileKikichaBot } from './profile_bot';

declare global {
  interface Window {
    __profileInitSnapshotTracker?: boolean;
    __profileEnemyPos?: { x: number; y: number; z: number } | null;
    __profileLocalPos?: { x: number; y: number; z: number } | null;
    __profileLocalSpells?: EntitySnapshot['spells'] | null;
    runProfileScene1Roam?: (timeMs: number) => Promise<{ reached: string[]; error?: string }>;
    runProfileScene2Combat?: (timeMs: number) => Promise<{ spellsCast: number; attacksIssued: number; error?: string }>;
  }
}

const SCENE1_STAGING_POINT: Vector2D = { x: -38, z: -14 };
const SCENE2_IGNATIUS_POINT: Vector2D = { x: -5, z: -63 };

function bushCenter(id: string): Vector2D {
  const landmark = map.landmarks.find((entry) => entry.id === id && entry.type === 'bush');
  if (!landmark) throw new Error(`Harvest Valley is missing ${id}.`);
  return landmark.position;
}

async function clickMinimapPoint(page: Page, point: Vector2D, timeout: number): Promise<void> {
  const minimap = page.locator('.minimap-canvas');
  const position = await minimap.evaluate(async (element: HTMLCanvasElement, { point, bounds }) => {
    const projectionUrl = '/src/game/minimap_projection.ts';
    const { computeMinimapProjection, worldToMinimap }: {
      computeMinimapProjection(bounds: typeof map.bounds, width: number, height: number): object;
      worldToMinimap(x: number, z: number, projection: object): { px: number; py: number };
    } = await import(projectionUrl);
    const ratio = Math.min(2, devicePixelRatio);
    const { width, height } = element.getBoundingClientRect();
    const logicalWidth = element.width / ratio;
    const logicalHeight = element.height / ratio;
    const projection = computeMinimapProjection(bounds, logicalWidth, logicalHeight);
    const { px, py } = worldToMinimap(point.x, point.z, projection);
    return { x: px * width / logicalWidth, y: py * height / logicalHeight };
  }, { point, bounds: map.bounds }, { timeout });
  await minimap.click({ button: 'right', position, timeout });
}

async function moveToMinimapPoint(
  page: Page,
  point: Vector2D,
  deadline: number,
  toleranceMeters = 2.5
): Promise<boolean> {
  const timeout = Math.max(1, deadline - performance.now());
  await clickMinimapPoint(page, point, timeout);

  let lastReissue = performance.now();
  while (performance.now() < deadline) {
    const pos = await page.evaluate(() => window.__profileLocalPos ?? null);
    if (pos && Math.hypot(pos.x - point.x, pos.z - point.z) <= toleranceMeters) {
      return true;
    }
    if (performance.now() - lastReissue > 3500) {
      lastReissue = performance.now();
      await clickMinimapPoint(page, point, Math.max(1, deadline - performance.now()));
    }
    await sleep(150);
  }
  return false;
}

export async function setCameraLocked(page: Page, locked: boolean): Promise<void> {
  const badge = page.locator('.camera-status-badge');
  const currentText = (await badge.textContent()) ?? '';
  const isCurrentlyLocked = currentText.includes('Locked');
  if (isCurrentlyLocked === locked) return;
  await page.keyboard.press('KeyY');
  await badge.filter({ hasText: locked ? 'Locked' : 'Free Camera' }).waitFor({ timeout: 5000 });
}

async function upgradeAllLocalSpells(page: Page): Promise<void> {
  const sequence = [
    'KeyR', 'KeyR', 'KeyR',
    'KeyQ', 'KeyQ', 'KeyQ', 'KeyQ', 'KeyQ',
    'KeyW', 'KeyW', 'KeyW', 'KeyW', 'KeyW',
    'KeyE', 'KeyE', 'KeyE', 'KeyE', 'KeyE',
  ];
  for (const key of sequence) {
    await page.keyboard.press(`Control+${key}`);
    await sleep(35);
  }
}

async function installSnapshotTracker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (window.__profileInitSnapshotTracker) return;
    window.__profileInitSnapshotTracker = true;
    const gameClientUrl = '/src/network/game_client.ts';
    const { gameClient }: {
      gameClient: { onSnapshot(listener: (snapshot: SnapshotPacket) => void): () => void };
    } = await import(gameClientUrl);
    gameClient.onSnapshot((snapshot) => {
      for (const ent of snapshot.entities) {
        if ((ent.entityType ?? 'champion') !== 'champion' || ent.isPracticeDummy) continue;
        if (ent.championId === 'ignatius' || ent.team === 'blue') {
          window.__profileLocalPos = { x: ent.position.x, y: ent.position.yVisual, z: ent.position.z };
          window.__profileLocalSpells = ent.spells ?? null;
        } else if (ent.championId === 'kikicha' || ent.team === 'red') {
          window.__profileEnemyPos = ent.isDead
            ? null
            : { x: ent.position.x, y: ent.position.yVisual, z: ent.position.z };
        }
      }
    });
  });
}

export async function stageScene1(page: Page): Promise<void> {
  await installSnapshotTracker(page);
  await upgradeAllLocalSpells(page);

  if (!await moveToMinimapPoint(page, SCENE1_STAGING_POINT, performance.now() + 60_000, 3.0)) {
    throw new Error('Ignatius did not reach the Scene 1 mid river staging point.');
  }
  await setCameraLocked(page, true);

  const roamWaypoints = [
    { name: 'mid_bush_1', point: bushCenter('mid_bush_1') },
    { name: 'mid_river_center', point: { x: -0.34, z: -19.5 } },
    { name: 'mid_bush_2', point: bushCenter('mid_bush_2') },
    { name: 'mid_river_north', point: { x: 6, z: 0 } },
    { name: 'mid_river_west', point: { x: -14, z: -15 } },
    { name: 'mid_bush_1_return', point: bushCenter('mid_bush_1') },
  ];

  await page.exposeFunction('runProfileScene1Roam', async (timeMs: number) => {
    const deadline = performance.now() + timeMs;
    const reached: string[] = [];
    try {
      await setCameraLocked(page, true);
      for (const waypoint of roamWaypoints) {
        if (performance.now() >= deadline) break;
        if (await moveToMinimapPoint(page, waypoint.point, deadline, 2.8)) {
          reached.push(waypoint.name);
        } else {
          break;
        }
      }
      const remaining = deadline - performance.now();
      if (remaining > 100) {
        await sleep(remaining);
      }
      await setCameraLocked(page, false);
    } catch (error) {
      return { reached, error: error instanceof Error ? error.message : String(error) };
    }
    return { reached };
  });
}

export async function stageScene2(page: Page, bot: ProfileKikichaBot): Promise<void> {
  await setCameraLocked(page, false);
  bot.setMode('duel');

  if (!await moveToMinimapPoint(page, SCENE2_IGNATIUS_POINT, performance.now() + 45_000, 3.5)) {
    throw new Error('Ignatius did not reach the Scene 2 bot-lane clash position.');
  }
  await bot.waitUntilAtDuelPosition(30_000);

  await page.evaluate(async () => {
    const babylonUrl = performance.getEntriesByType('resource')
      .find((entry) => /\/deps\/@babylonjs_core\.js(?:\?|$)/.test(entry.name))?.name;
    if (!babylonUrl) return;
    const b: {
      EngineStore: { LastCreatedScene: { activeCamera: { target: { set(x: number, y: number, z: number): void } } } | null };
    } = await import(babylonUrl);
    b.EngineStore.LastCreatedScene?.activeCamera.target.set(0, 0, -63);
  });
  await sleep(500);

  await page.exposeFunction('runProfileScene2Combat', async (timeMs: number) => {
    const deadline = performance.now() + timeMs;
    let spellsCast = 0;
    let attacksIssued = 0;
    let weaveToggle = false;
    try {
      while (performance.now() < deadline) {
        const target = await page.evaluate(async () => {
          const babylonUrl = performance.getEntriesByType('resource')
            .find((entry) => /\/deps\/@babylonjs_core\.js(?:\?|$)/.test(entry.name))?.name;
          if (!babylonUrl) return null;
          interface BabylonVec { x: number; y: number; z: number }
          const b: {
            EngineStore: {
              LastCreatedScene: {
                activeCamera: { viewport: { toGlobal(w: number, h: number): object } };
                getEngine(): { getRenderWidth(): number; getRenderHeight(): number };
                getTransformMatrix(): object;
              } | null;
            };
            Matrix: { Identity(): object };
            Vector3: {
              new (x: number, y: number, z: number): BabylonVec;
              Project(v: BabylonVec, world: object, transform: object, viewport: object): BabylonVec;
            };
          } = await import(babylonUrl);
          const scene = b.EngineStore.LastCreatedScene;
          const enemy = window.__profileEnemyPos;
          if (!scene || !enemy) return null;

          const engine = scene.getEngine();
          const renderW = engine.getRenderWidth();
          const renderH = engine.getRenderHeight();
          const projected = b.Vector3.Project(
            new b.Vector3(enemy.x, enemy.y + 1.0, enemy.z),
            b.Matrix.Identity(),
            scene.getTransformMatrix(),
            scene.activeCamera.viewport.toGlobal(renderW, renderH)
          );
          const scaleX = window.innerWidth / Math.max(1, renderW);
          const scaleY = window.innerHeight / Math.max(1, renderH);
          const screenX = Math.max(40, Math.min(window.innerWidth - 40, projected.x * scaleX));
          const screenY = Math.max(40, Math.min(window.innerHeight - 40, projected.y * scaleY));

          const spells = window.__profileLocalSpells;
          let readySlot: 'E' | 'Q' | 'W' | 'R' | null = null;
          if (spells) {
            if (spells.E.rank > 0 && spells.E.cooldownRemaining <= 0) readySlot = 'E';
            else if (spells.Q.rank > 0 && spells.Q.cooldownRemaining <= 0) readySlot = 'Q';
            else if (spells.W.rank > 0 && spells.W.cooldownRemaining <= 0) readySlot = 'W';
            else if (spells.R.rank > 0 && spells.R.cooldownRemaining <= 0) readySlot = 'R';
          }
          return { screenX, screenY, readySlot };
        });

        if (!target) {
          await sleep(150);
          continue;
        }

        await page.mouse.move(target.screenX, target.screenY);
        if (target.readySlot === 'R') {
          await page.keyboard.press('KeyR');
          spellsCast++;
          // Hold channel so Infernal Quagmire runs its full 2.5s vortex without movement cancel.
          const holdMs = Math.min(2700, Math.max(0, deadline - performance.now()));
          if (holdMs > 0) await sleep(holdMs);
          continue;
        }

        if (target.readySlot) {
          await page.keyboard.press(`Key${target.readySlot}`);
          spellsCast++;
          await sleep(260);
          continue;
        }

        await page.mouse.click(target.screenX, target.screenY, { button: 'right' });
        attacksIssued++;
        weaveToggle = !weaveToggle;
        if (attacksIssued % 4 === 0 && performance.now() + 350 < deadline) {
          const offsetZ = weaveToggle ? -61 : -65;
          await clickMinimapPoint(page, { x: -4.5, z: offsetZ }, Math.max(1, deadline - performance.now()));
        }
        await sleep(320);
      }
    } catch (error) {
      return { spellsCast, attacksIssued, error: error instanceof Error ? error.message : String(error) };
    }
    return { spellsCast, attacksIssued };
  });
}
