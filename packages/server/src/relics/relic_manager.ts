import {
  RelicData,
  RelicChampionPresence,
  HARVEST_VALLEY_RELICS,
  GameEntity,
  GameWorld,
  applyHealing,
  computeRelicRestore,
  createInitialRelic,
  distance2D,
  stepRelic,
} from '@zoonexus/shared';

export class RelicManager {
  private relics = new Map<string, RelicData>();
  private relicEntityIds = new Map<string, number>();

  public initialize(world: GameWorld, nextEntityId: () => number): void {
    this.relics.clear();
    this.relicEntityIds.clear();

    for (const def of Object.values(HARVEST_VALLEY_RELICS)) {
      const relicData = createInitialRelic(def);
      this.relics.set(def.id, relicData);

      const entityId = nextEntityId();
      this.relicEntityIds.set(def.id, entityId);

      const relicEntity: GameEntity = {
        id: entityId,
        position: { x: def.position.x, z: def.position.z, yVisual: 0 },
        velocity: { vx: 0, vz: 0 },
        relicState: {
          id: def.id,
          state: relicData.state,
          respawnRemainingSec: relicData.respawnRemainingSec,
          pickupRadius: relicData.pickupRadius,
        },
      };

      world.add(relicEntity);
    }
  }

  public step(
    world: GameWorld,
    dt: number,
    gameTimeSeconds: number,
    onPickedUp?: (recipient: GameEntity, healthRestored: number, manaRestored: number) => void
  ): void {
    for (const [id, relic] of this.relics.entries()) {
      const presentChampions: RelicChampionPresence[] = [];

      for (const entity of world.entities) {
        if (!entity.champion || !entity.position || !entity.team || entity.team === 'neutral') {
          continue;
        }
        if (entity.deathState?.isDead) continue;
        if (entity.stasisUntilSimSec !== undefined && gameTimeSeconds < entity.stasisUntilSimSec) {
          continue;
        }

        const dist = distance2D(
          { x: entity.position.x, z: entity.position.z },
          { x: relic.position.x, z: relic.position.z }
        );

        if (dist <= relic.pickupRadius) {
          const hpRatio =
            entity.health && entity.health.max > 0 ? entity.health.current / entity.health.max : 1;
          presentChampions.push({
            id: entity.id,
            team: entity.team,
            isDead: false,
            healthRatio: hpRatio,
            distanceMeters: dist,
          });
        }
      }

      const result = stepRelic(relic, presentChampions, dt, gameTimeSeconds);

      const entityId = this.relicEntityIds.get(id);
      if (entityId !== undefined) {
        const entity = world.entities.find((e: GameEntity) => e.id === entityId);
        if (entity?.relicState) {
          entity.relicState.state = relic.state;
          entity.relicState.respawnRemainingSec = relic.respawnRemainingSec;
        }
      }

      if (result.pickedUpEvent) {
        const recipient = world.entities.find(
          (e: GameEntity) => e.id === result.pickedUpEvent!.recipientId
        );
        if (recipient) {
          const level = recipient.progression?.level ?? 1;
          const restore = computeRelicRestore(level);
          const healthRestored = applyHealing(recipient, restore.healthRestore, {
            healer: recipient,
          });
          let manaRestored = 0;
          if (recipient.mana) {
            const missingMana = Math.max(0, recipient.mana.max - recipient.mana.current);
            manaRestored = Math.min(missingMana, restore.manaRestore);
            recipient.mana.current += manaRestored;
          }
          onPickedUp?.(recipient, healthRestored, manaRestored);
        }
      }
    }
  }

  public getRelic(id: string): RelicData | undefined {
    return this.relics.get(id);
  }

  public reset(): void {
    this.relics.clear();
    this.relicEntityIds.clear();
  }
}
