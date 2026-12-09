import { ArcRotateCamera, Mesh, MeshBuilder, NullEngine, Scene, ShaderMaterial, Vector3 } from '@babylonjs/core';
import { HARVEST_VALLEY_OBJECTIVES, type EntitySnapshot } from '@zoonexus/shared';
import { describe, expect, it } from 'vitest';
import {
  isObjectiveTargetableSnapshot,
  isSnapshotInspectable,
  resolveObjectiveSnapshot,
} from '../src/game/entity_sync_manager';
import type { EntityRenderState } from '../src/game/entity_types';
import { HealthBarRenderer } from '../src/game/health_bar_renderer';
import { HudSyncEmitter, ItemHudState, ScoreboardChampionState } from '../src/game/hud_sync';

describe('In-Game Camera Health Bars & Respawn Timers', () => {
  it('creates champion nameplates, level badge, mana track, shield bar, and HP tick dividers cleanly in NullEngine', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const renderer = new HealthBarRenderer(scene);
    try {
      renderer.updateBar({
        entityId: 1,
        position: new Vector3(0, 0, 0),
        health: { current: 850, max: 1200 },
        mana: { current: 300, max: 500 },
        level: 7,
        team: 'blue',
        entityType: 'champion',
        isLocal: true,
        isActive: true,
        isDead: false,
        isKillable: false,
        shield: { current: 200, max: 200 },
        isPracticeDummy: false,
        displayName: 'Alice',
      });

      expect(scene.meshes.find((m) => m.name === 'hb_bg_1')).toBeDefined();
      expect(scene.meshes.find((m) => m.name === 'hb_fill_1')).toBeDefined();
      expect(scene.meshes.find((m) => m.name === 'hb_shield_1')?.isEnabled()).toBe(true);
      expect(scene.meshes.find((m) => m.name === 'hb_ticks_1')?.isEnabled()).toBe(true);
      expect(scene.meshes.find((m) => m.name === 'hb_mana_bg_1')?.isEnabled()).toBe(true);
      expect(scene.meshes.find((m) => m.name === 'hb_mana_fill_1')?.isEnabled()).toBe(true);
      expect(scene.meshes.find((m) => m.name === 'hb_lvl_1')?.isEnabled()).toBe(true);
      expect(scene.meshes.find((m) => m.name === 'hb_name_1')?.isEnabled()).toBe(true);

      // Minions keep using the batched thin-instance path without per-unit nameplates
      renderer.updateBar({
        entityId: 2,
        position: new Vector3(3, 0, 0),
        health: { current: 477, max: 477 },
        team: 'red',
        entityType: 'minion',
        isLocal: false,
        isActive: true,
        isDead: false,
        isKillable: false,
        subType: 'melee',
      });
      expect(scene.meshes.find((m) => m.name === 'hb_name_2')).toBeUndefined();

      renderer.removeBar(1);
      expect(scene.meshes.find((m) => m.name === 'hb_name_1')).toBeUndefined();
      expect(scene.meshes.find((m) => m.name === 'hb_ticks_1')).toBeUndefined();

      // Relative team color test: Red-team player sees Red ally as blue and Blue enemy as red
      renderer.updateBar({
        entityId: 10,
        position: new Vector3(1, 0, 0),
        health: { current: 500, max: 500 },
        team: 'red',
        entityType: 'champion',
        isLocal: false,
        isEnemy: false,
      });
      renderer.updateBar({
        entityId: 11,
        position: new Vector3(2, 0, 0),
        health: { current: 500, max: 500 },
        team: 'blue',
        entityType: 'champion',
        isLocal: false,
        isEnemy: true,
      });
      const redAllyFill = scene.meshes.find((m) => m.name === 'hb_fill_10');
      const blueEnemyFill = scene.meshes.find((m) => m.name === 'hb_fill_11');
      expect(redAllyFill?.material?.name).toBe('hb_blue_mat');
      expect(blueEnemyFill?.material?.name).toBe('hb_red_mat');
    } finally {
      renderer.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('emits HUD and Scoreboard updates when champion respawn countdown ticks', () => {
    const emitter = new HudSyncEmitter();
    const itemUpdates: number[] = [];
    const baseItemHud: ItemHudState = {
      stats: null,
      inventory: [],
      activeElixir: null,
      canUndoShop: false,
      isOnFountain: false,
      isDead: true,
      respawnRemainingSec: 12,
      pendingItemSlot: null,
      pendingSpellSlot: null,
    };

    emitter.emitItemHud(baseItemHud, (s) => itemUpdates.push(s.respawnRemainingSec ?? 0));
    emitter.emitItemHud({ ...baseItemHud }, (s) => itemUpdates.push(s.respawnRemainingSec ?? 0));
    emitter.emitItemHud({ ...baseItemHud, respawnRemainingSec: 11 }, (s) =>
      itemUpdates.push(s.respawnRemainingSec ?? 0)
    );
    expect(itemUpdates).toEqual([12, 11]);

    const scoreboardUpdates: Array<number | undefined> = [];
    const champ: ScoreboardChampionState = {
      entityId: 1,
      playerId: 'p1',
      playerName: 'Alice',
      championId: 'kikicha',
      team: 'blue',
      isLocalPlayer: true,
      level: 5,
      isDead: true,
      respawnRemainingSec: 12,
      isVisible: true,
      kills: 0,
      deaths: 1,
      assists: 0,
      minionKills: 0,
      monsterKills: 0,
      inventory: [],
      activeElixir: null,
    };
    emitter.emitScoreboard([champ], (list) => scoreboardUpdates.push(list[0]?.respawnRemainingSec));
    emitter.emitScoreboard([{ ...champ, respawnRemainingSec: 11 }], (list) =>
      scoreboardUpdates.push(list[0]?.respawnRemainingSec)
    );
    expect(scoreboardUpdates).toEqual([12, 11]);
  });

  it('resolves baseline/last-known health and inspectability only for outer/targetable FoW objectives', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const dummyMesh = MeshBuilder.CreateBox('obj_probe', { size: 1 }, scene);
      const entState: EntityRenderState = {
        id: 50,
        mesh: dummyMesh,
        team: 'red',
        targetPos: { x: 80, y: 0, z: 57 },
        isLocal: false,
        entityType: 'objective',
        objectiveId: 'red_top_turret',
      };

      // Fogged outer turret (never seen yet): inspectable and displays full baseline HP + stats
      const initialFoggedOuter: EntitySnapshot = {
        id: 50,
        position: { x: 80, yVisual: 0, z: 57 },
        team: 'red',
        entityType: 'objective',
        objectiveId: 'red_top_turret',
        isActive: true,
        isDead: false,
        isFogged: true,
      };
      expect(isObjectiveTargetableSnapshot(initialFoggedOuter)).toBe(true);
      expect(isSnapshotInspectable(initialFoggedOuter)).toBe(true);
      const resolvedInitial = resolveObjectiveSnapshot(initialFoggedOuter, entState);
      expect(resolvedInitial.health).toEqual({
        current: HARVEST_VALLEY_OBJECTIVES.red_top_turret.maxHealth,
        max: HARVEST_VALLEY_OBJECTIVES.red_top_turret.maxHealth,
      });
      expect(resolvedInitial.stats?.armor).toBe(HARVEST_VALLEY_OBJECTIVES.red_top_turret.armor);

      // Observed damaged in vision -> leaving into FoW preserves last-seen HP without server leak
      const seenDamaged: EntitySnapshot = {
        ...initialFoggedOuter,
        isFogged: false,
        health: { current: 1320, max: 2500 },
        shield: { current: 100, max: 100 },
      };
      resolveObjectiveSnapshot(seenDamaged, entState);
      const foggedAfterDamage = resolveObjectiveSnapshot(initialFoggedOuter, entState);
      expect(foggedAfterDamage.health).toEqual({ current: 1320, max: 2500 });
      expect(foggedAfterDamage.shield).toEqual({ current: 100, max: 100 });

      // Locked inner turret or untargetable fountain obelisk in FoW stays non-inspectable with no health bar
      const foggedLockedInner: EntitySnapshot = {
        id: 51,
        position: { x: 133, yVisual: 3, z: 47 },
        team: 'red',
        entityType: 'objective',
        objectiveId: 'red_top_inhibitor_turret',
        isActive: false,
        isDead: false,
        isFogged: true,
      };
      expect(isObjectiveTargetableSnapshot(foggedLockedInner)).toBe(false);
      expect(isSnapshotInspectable(foggedLockedInner)).toBe(false);
      expect(resolveObjectiveSnapshot(foggedLockedInner).health).toBeUndefined();

      const foggedFountain: EntitySnapshot = {
        id: 52,
        position: { x: 179, yVisual: 6, z: -2 },
        team: 'red',
        entityType: 'objective',
        objectiveId: 'red_fountain_turret',
        isActive: true,
        untargetable: true,
        isDead: false,
        isFogged: true,
      };
      expect(isSnapshotInspectable(foggedFountain)).toBe(false);

      // Fogged mobile enemy unit must never be inspectable
      expect(
        isSnapshotInspectable({
          id: 99,
          position: { x: 0, yVisual: 0, z: 0 },
          team: 'red',
          entityType: 'champion',
          isFogged: true,
        })
      ).toBe(false);

      // Deployables (Lily passive pickup & W trap) must never be inspectable
      expect(
        isSnapshotInspectable({
          id: 100,
          position: { x: 0, yVisual: 0, z: 0 },
          team: 'blue',
          entityType: 'pickup',
          isFogged: false,
        })
      ).toBe(false);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('renders batched minion and monster HP bars with per-instance ShaderMaterial colors and dynamic health width', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new ArcRotateCamera('cam', -Math.PI / 2, Math.PI / 3, 25, Vector3.Zero(), scene);
    const renderer = new HealthBarRenderer(scene);
    try {
      const batchMesh = scene.meshes.find((m) => m.name === 'hb_batch_all') as Mesh | undefined;
      expect(batchMesh).toBeDefined();
      expect(batchMesh!.material).toBeInstanceOf(ShaderMaterial);
      renderer.freezeMaterials();

      renderer.updateBar({
        entityId: 42,
        position: new Vector3(0, 0, 0),
        health: { current: 200, max: 400 },
        team: 'red',
        entityType: 'minion',
        isEnemy: true,
        isKillable: false,
        subType: 'melee',
      });
      renderer.updateBar({
        entityId: 43,
        position: new Vector3(2, 0, 0),
        health: { current: 50, max: 400 },
        team: 'red',
        entityType: 'minion',
        isEnemy: true,
        isKillable: true,
        subType: 'melee',
      });
      renderer.flush(camera);

      expect(batchMesh!.isEnabled()).toBe(true);
      expect(batchMesh!.thinInstanceCount).toBe(4);

      const colorBuf = batchMesh!.getVertexBuffer('barColor')?.getData();
      expect(colorBuf).toBeInstanceOf(Float32Array);
      const colors = colorBuf as Float32Array;
      // Instance 0 = dark bg, 1 = red fill, 2 = dark bg, 3 = gold killable fill
      expect(colors[0]).toBeCloseTo(0.02, 2);
      expect(colors[4]).toBeCloseTo(0.95, 2);
      expect(colors[5]).toBeCloseTo(0.21, 2);
      expect(colors[8]).toBeCloseTo(0.02, 2);
      expect(colors[12]).toBeCloseTo(1.0, 2);
      expect(colors[13]).toBeCloseTo(0.85, 2);
      expect(colors[14]).toBeCloseTo(0.1, 2);

      const mats = batchMesh!.thinInstanceGetWorldMatrices();
      const bgScaleX = Math.hypot(mats[0]!.m[0]!, mats[0]!.m[1]!, mats[0]!.m[2]!);
      const fillScale50 = Math.hypot(mats[1]!.m[0]!, mats[1]!.m[1]!, mats[1]!.m[2]!);
      const fillScale12 = Math.hypot(mats[3]!.m[0]!, mats[3]!.m[1]!, mats[3]!.m[2]!);
      expect(fillScale50).toBeLessThan(bgScaleX * 0.6);
      expect(fillScale12).toBeCloseTo(fillScale50 * 0.25, 3);
    } finally {
      renderer.dispose();
      scene.dispose();
      engine.dispose();
    }
  });
});
