import {
  computeElevation,
  computeChampionStats,
  GameEntity,
  GameWorld,
  getLanePath,
  getMinionStatsAtGameTime,
  getPureEntityDefinition,
  MAGE_BASELINE_ARCHETYPE,
  MapDefinition,
  MinionType,
} from '@zoonexus/shared';
import { getTeamSpawnPosition } from '../room/snapshot_builder';

export const PRACTICE_STARTING_GOLD = 100000;
export const PRACTICE_DUMMY_RESET_SECONDS = 5;
export const PRACTICE_START_TIME_SECONDS = 180;

export function isPracticeModeEnabled(): boolean {
  return process.env.PRACTICE_MODE === 'true';
}

export function isPracticeWaveClashEnabled(): boolean {
  return isPracticeModeEnabled() && process.env.PRACTICE_WAVE_CLASH === 'true';
}

export function isPracticeClashSustainEnabled(): boolean {
  return isPracticeModeEnabled() && process.env.PRACTICE_CLASH_SUSTAIN === 'true';
}

export function getPracticeWaveClashWaveCount(): number {
  const raw = Number(process.env.PRACTICE_WAVE_CLASH_WAVES);
  if (!Number.isInteger(raw)) return 2;
  return Math.max(1, Math.min(4, raw));
}

const clashMinionsByWorld = new WeakMap<GameWorld, WeakSet<GameEntity>>();

interface AveragedDefensiveStats {
  maxHealth: number;
  armor: number;
  magicResist: number;
}

function computeAverageOpposingStats(
  world: GameWorld,
  opposingTeam: 'blue' | 'red',
  fallbackLevel: number
): AveragedDefensiveStats {
  const realChamps = world.entities.filter(
    (e: GameEntity) => Boolean(e.champion && !e.champion.isPracticeDummy && e.health && e.stats)
  );
  const opposingChamps = realChamps.filter((e: GameEntity) => e.team === opposingTeam);
  const pool = opposingChamps.length > 0 ? opposingChamps : realChamps;

  if (pool.length === 0) {
    const baseline = computeChampionStats(MAGE_BASELINE_ARCHETYPE, fallbackLevel);
    return {
      maxHealth: Math.round(baseline.maxHealth),
      armor: Math.round(baseline.armor),
      magicResist: Math.round(baseline.magicResist),
    };
  }

  let totalHp = 0;
  let totalArmor = 0;
  let totalMr = 0;
  for (const champ of pool) {
    totalHp += champ.health!.max;
    totalArmor += champ.stats!.armor;
    totalMr += champ.stats!.magicResist;
  }

  return {
    maxHealth: Math.max(1, Math.round(totalHp / pool.length)),
    armor: Math.round(totalArmor / pool.length),
    magicResist: Math.round(totalMr / pool.length),
  };
}

/**
 * Spawns one immortal opposing-team training dummy inside each team's spawn platform.
 */
export function spawnPracticeDummies(
  world: GameWorld,
  map: MapDefinition,
  nextEntityId: () => number,
  fallbackLevel = 1
): GameEntity[] {
  const spawned: GameEntity[] = [];

  for (const spawnTeam of ['blue', 'red'] as const) {
    const spawnPos = getTeamSpawnPosition(spawnTeam, map);
    const offsetX = spawnTeam === 'blue' ? 5.5 : -5.5;
    const dummyTeam: 'blue' | 'red' = spawnTeam === 'blue' ? 'red' : 'blue';
    const avg = computeAverageOpposingStats(world, dummyTeam, fallbackLevel);

    const dummy: GameEntity = {
      id: nextEntityId(),
      position: { x: spawnPos.x + offsetX, z: spawnPos.z, yVisual: spawnPos.yVisual },
      velocity: { vx: 0, vz: 0 },
      health: { current: avg.maxHealth, max: avg.maxHealth },
      stats: {
        attackDamage: 0,
        abilityPower: 0,
        armor: avg.armor,
        magicResist: avg.magicResist,
        moveSpeed: 0,
      },
      team: dummyTeam,
      champion: {
        championId: 'dummy',
        isPracticeDummy: true,
      },
      practiceDummy: {
        spawnTeam,
        lastDamagedSimSec: -Infinity,
      },
    };

    world.add(dummy);
    spawned.push(dummy);
  }

  return spawned;
}

/**
 * Updates practice dummy defensive stats to match the opposing team average
 * and restores 100% HP after >5 seconds out of combat.
 */
export function stepPracticeDummies(
  world: GameWorld,
  gameTimeSeconds: number,
  fallbackLevel = 1
): void {
  for (const entity of world.entities) {
    if (!entity.champion?.isPracticeDummy || !entity.practiceDummy || !entity.health || !entity.stats) {
      continue;
    }

    if (entity.practiceDummy.dirtyCombat) {
      entity.practiceDummy.lastDamagedSimSec = gameTimeSeconds;
      entity.practiceDummy.dirtyCombat = false;
    }

    const dummyTeam = entity.team === 'red' ? 'red' : 'blue';
    const avg = computeAverageOpposingStats(world, dummyTeam, fallbackLevel);
    const wasFullHp = entity.health.current >= entity.health.max;

    entity.stats.armor = avg.armor;
    entity.stats.magicResist = avg.magicResist;
    entity.health.max = avg.maxHealth;

    if (wasFullHp) {
      entity.health.current = avg.maxHealth;
    } else if (entity.health.current > avg.maxHealth) {
      entity.health.current = avg.maxHealth;
    }

    const lastDamaged = entity.practiceDummy.lastDamagedSimSec;
    if (
      lastDamaged > -Infinity &&
      gameTimeSeconds - lastDamaged > PRACTICE_DUMMY_RESET_SECONDS &&
      entity.health.current < entity.health.max
    ) {
      entity.health.current = entity.health.max;
      entity.activeDebuffs = undefined;
      entity.crowdControl = undefined;
      entity.bleedDamagePool = undefined;
    }
  }
}

/**
 * Spawns N full Blue waves vs N full Red waves (default 2 = 28 minions; up to 4 = 56 minions)
 * directly in bot lane midpoint for profiling.
 */
export function spawnPracticeWaveClash(
  world: GameWorld,
  map: MapDefinition,
  nextEntityId: () => number,
  waveCount = getPracticeWaveClashWaveCount()
): GameEntity[] {
  const spawned: GameEntity[] = [];
  const centerZ = -63;
  const clampedWaves = Math.max(1, Math.min(4, Math.floor(waveCount)));
  const rowCount = Math.ceil(clampedWaves / 2);
  const hpMultiplier = isPracticeClashSustainEnabled() ? 16 : 8;
  let trackedMinions = clashMinionsByWorld.get(world);
  if (!trackedMinions) {
    trackedMinions = new WeakSet<GameEntity>();
    clashMinionsByWorld.set(world, trackedMinions);
  }

  const waveLayout: ReadonlyArray<{ type: MinionType; dx: number; dz: number }> = [
    { type: 'melee', dx: 4.5, dz: -2.4 },
    { type: 'melee', dx: 4.5, dz: 0 },
    { type: 'melee', dx: 4.5, dz: 2.4 },
    { type: 'siege', dx: 7.5, dz: 0 },
    { type: 'ranged', dx: 10.5, dz: -2.4 },
    { type: 'ranged', dx: 10.5, dz: 0 },
    { type: 'ranged', dx: 10.5, dz: 2.4 },
  ];

  for (const team of ['blue', 'red'] as const) {
    const dir = team === 'blue' ? -1 : 1;
    const lanePath = getLanePath('bot', team);
    const midIdx = Math.max(0, Math.floor(lanePath.length * 0.5));
    const remainingWaypoints = lanePath.slice(midIdx);

    for (let wave = 0; wave < clampedWaves; wave++) {
      const isPrimalHarvest = wave % 2 === 1;
      const col = wave % 2;
      const row = Math.floor(wave / 2);
      const waveOffsetX = clampedWaves <= 2 ? wave * 3.8 : col * 8.0;
      const waveOffsetZ =
        clampedWaves <= 2
          ? wave === 0
            ? -0.9
            : 0.9
          : (row - (rowCount - 1) / 2) * 5.8 + (col === 0 ? -0.4 : 0.4);

      for (const slot of waveLayout) {
        const x = dir * (slot.dx + waveOffsetX);
        const z = centerZ + slot.dz + waveOffsetZ;
        const yVisual = computeElevation(x, z, map);
        const stats = getMinionStatsAtGameTime(slot.type, 180, isPrimalHarvest);
        const hp = stats.maxHealth * hpMultiplier;

        const entity: GameEntity = {
          id: nextEntityId(),
          position: { x, z, yVisual },
          velocity: { vx: 0, vz: 0 },
          health: { current: hp, max: hp },
          stats: {
            attackDamage: stats.attackDamage,
            abilityPower: 0,
            armor: stats.armor,
            magicResist: stats.magicResist,
            moveSpeed: stats.moveSpeed,
          },
          team,
          minion: {
            type: slot.type,
            lane: 'bot',
            pathIndex: 0,
            isPrimalHarvest: isPrimalHarvest || undefined,
          },
          autoAttack: {
            attackRange: stats.worldStats.attackRange,
            attackDamage: stats.attackDamage,
            cooldownRemaining: 0,
            attackSpeed: stats.attackSpeed,
            projectileSpeed: stats.worldStats.projectileSpeed,
            windupDuration: getPureEntityDefinition('minion', slot.type).combat.windupDuration,
          },
          pathNav: {
            waypoints: remainingWaypoints.length > 0 ? [...remainingWaypoints] : [{ x: -dir * 40, z: centerZ }],
            speed: stats.worldStats.moveSpeed,
          },
        };
        world.add(entity);
        trackedMinions.add(entity);
        spawned.push(entity);
      }
    }
  }

  return spawned;
}

/**
 * Keeps champions and spawned practice-clash minions alive and topped up on mana
 * during automated profiler stress runs.
 */
export function stepPracticeClashSustain(world: GameWorld): void {
  const trackedMinions = clashMinionsByWorld.get(world);
  for (const entity of world.entities) {
    if (entity.deathState?.isDead || !entity.health) continue;
    const isRealChampion = Boolean(entity.champion && !entity.champion.isPracticeDummy);
    const isClashMinion = Boolean(trackedMinions?.has(entity));
    if (!isRealChampion && !isClashMinion) continue;

    if (entity.health.current < entity.health.max * 0.45) {
      entity.health.current = entity.health.max;
    }
    if (isRealChampion && entity.mana && entity.mana.current < entity.mana.max * 0.4) {
      entity.mana.current = entity.mana.max;
    }
  }
}
