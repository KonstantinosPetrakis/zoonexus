import {
  GameEntity,
  GameWorld,
  Lane,
  MapDefinition,
  computeElevation,
  getLanePath,
  getCachedLanePaths,
  generateLaneCenterlines,
  NavGrid,
  MINION_WAVE_START_TIME_SECONDS,
  MINION_WAVE_INTERVAL_SECONDS,
  getMinionWaveComposition,
  getMinionStatsAtGameTime,
  getPureEntityDefinition,
  MinionType,
} from '@zoonexus/shared';

interface PendingMinionSpawn {
  spawnTime: number;
  lane: Lane;
  team: 'blue' | 'red';
  type: MinionType;
}

export class MinionWaveSpawner {
  public nextSpawnTimeSeconds = MINION_WAVE_START_TIME_SECONDS; // 1:15
  public readonly spawnIntervalSeconds = MINION_WAVE_INTERVAL_SECONDS; // 30s
  public readonly intraWaveCooldownSeconds = 0.6; // Cooldown between individual minions in wave
  public currentWaveNumber = 0;

  private pendingSpawns: PendingMinionSpawn[] = [];

  public checkSpawn(
    gameTimeSeconds: number,
    world: GameWorld,
    nextEntityId: () => number,
    map: MapDefinition,
    isPrimalHarvestActive?: (team: 'blue' | 'red') => boolean
  ): GameEntity[] {
    // If next wave round has arrived, schedule the wave's minions with intra-wave cooldown
    while (gameTimeSeconds >= this.nextSpawnTimeSeconds) {
      this.currentWaveNumber++;
      const waveStartTime = this.nextSpawnTimeSeconds;
      this.nextSpawnTimeSeconds += this.spawnIntervalSeconds;

      const lanes: Lane[] = ['top', 'bot'];
      const teams: Array<'blue' | 'red'> = ['blue', 'red'];
      const waveTypes = getMinionWaveComposition(this.currentWaveNumber);

      for (let i = 0; i < waveTypes.length; i++) {
        const type = waveTypes[i]!;
        const spawnTime = waveStartTime + i * this.intraWaveCooldownSeconds;

        for (const lane of lanes) {
          for (const team of teams) {
            this.pendingSpawns.push({
              spawnTime,
              lane,
              team,
              type,
            });
          }
        }
      }
    }

    if (this.pendingSpawns.length === 0) {
      return [];
    }

    if (!getCachedLanePaths()) {
      generateLaneCenterlines(new NavGrid(map));
    }

    // Extract all pending minions ready to spawn at current game time
    const readyToSpawn: PendingMinionSpawn[] = [];
    const remaining: PendingMinionSpawn[] = [];

    for (const pending of this.pendingSpawns) {
      if (pending.spawnTime <= gameTimeSeconds) {
        readyToSpawn.push(pending);
      } else {
        remaining.push(pending);
      }
    }
    this.pendingSpawns = remaining;

    const spawned: GameEntity[] = [];

    for (const item of readyToSpawn) {
      const lanePath = getLanePath(item.lane, item.team);
      if (lanePath.length === 0) continue;

      const origin = lanePath[0]!;
      const isPrimalHarvest = Boolean(isPrimalHarvestActive?.(item.team));
      const stats = getMinionStatsAtGameTime(item.type, gameTimeSeconds, isPrimalHarvest);
      const posX = origin.x;
      const posZ = origin.z;
      const yVisual = computeElevation(posX, posZ, map);

      const entity: GameEntity = {
        id: nextEntityId(),
        position: { x: posX, z: posZ, yVisual },
        velocity: { vx: 0, vz: 0 },
        health: { current: stats.maxHealth, max: stats.maxHealth },
        stats: {
          attackDamage: stats.attackDamage,
          abilityPower: 0,
          armor: stats.armor,
          magicResist: stats.magicResist,
          moveSpeed: stats.moveSpeed,
        },
        team: item.team,
        minion: {
          type: item.type,
          lane: item.lane,
          pathIndex: 0,
          isPrimalHarvest: isPrimalHarvest || undefined,
        },
        autoAttack: {
          attackRange: stats.worldStats.attackRange,
          attackDamage: stats.attackDamage,
          cooldownRemaining: 0,
          attackSpeed: stats.attackSpeed,
          projectileSpeed: stats.worldStats.projectileSpeed,
          windupDuration: getPureEntityDefinition('minion', item.type).combat.windupDuration,
        },
        pathNav: {
          waypoints: [...lanePath],
          speed: stats.worldStats.moveSpeed,
        },
      };

      world.add(entity);
      spawned.push(entity);
    }

    return spawned;
  }

  public reset(): void {
    this.nextSpawnTimeSeconds = MINION_WAVE_START_TIME_SECONDS;
    this.currentWaveNumber = 0;
    this.pendingSpawns = [];
  }
}
