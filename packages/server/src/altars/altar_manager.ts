import {
  AltarData,
  createInitialAltar,
  stepAltar,
  HARVEST_VALLEY_ALTARS,
  GameEntity,
  GameWorld,
  distance2D,
  GameEventBus,
} from '@zoonexus/shared';

export class AltarManager {
  private altars = new Map<string, AltarData>();
  private altarEntityIds = new Map<string, number>();

  public initialize(world: GameWorld, nextEntityId: () => number): void {
    this.altars.clear();
    this.altarEntityIds.clear();

    for (const def of Object.values(HARVEST_VALLEY_ALTARS)) {
      const altarData = createInitialAltar(def);
      this.altars.set(def.id, altarData);

      const entityId = nextEntityId();
      this.altarEntityIds.set(def.id, entityId);

      const altarEntity: GameEntity = {
        id: entityId,
        position: { x: def.position.x, z: def.position.z, yVisual: 0 },
        velocity: { vx: 0, vz: 0 },
        altarState: {
          id: def.id,
          state: altarData.state,
          controllingTeam: altarData.controllingTeam,
          capturingTeam: altarData.capturingTeam,
          captureProgress: altarData.captureProgress,
          lockoutRemainingSec: altarData.lockoutRemainingSec,
          radius: altarData.radius,
        },
      };

      world.add(altarEntity);
    }
  }

  public step(
    world: GameWorld,
    dt: number,
    gameTimeSeconds: number,
    eventBus: GameEventBus,
    broadcastChat: (sender: string, text: string) => void,
    onAltarControlChanged?: () => void
  ): void {
    let controlChanged = false;
    for (const [id, altar] of this.altars.entries()) {
      const prevControllingTeam = altar.controllingTeam;
      // Find all alive champions inside altar radius
      const presentChampions: Array<{ id: number; team: 'blue' | 'red'; isDead: boolean }> = [];

      for (const entity of world.entities) {
        if (!entity.champion || !entity.position || !entity.team || entity.team === 'neutral') {
          continue;
        }

        const dist = distance2D(
          { x: entity.position.x, z: entity.position.z },
          { x: altar.position.x, z: altar.position.z }
        );

        if (dist <= altar.radius) {
          presentChampions.push({
            id: entity.id,
            team: entity.team,
            isDead: entity.deathState?.isDead ?? false,
          });
        }
      }

      const result = stepAltar(altar, presentChampions, dt, gameTimeSeconds);
      if (altar.controllingTeam !== prevControllingTeam) {
        controlChanged = true;
      }

      // Sync to ECS GameEntity
      const entityId = this.altarEntityIds.get(id);
      if (entityId !== undefined) {
        const entity = this.findEntity(world, entityId);
        if (entity && entity.altarState) {
          entity.altarState.state = altar.state;
          entity.altarState.controllingTeam = altar.controllingTeam;
          entity.altarState.capturingTeam = altar.capturingTeam;
          entity.altarState.captureProgress = altar.captureProgress;
          entity.altarState.lockoutRemainingSec = altar.lockoutRemainingSec;
        }
      }

      if (result.unlockedEvent) {
        broadcastChat('System', `🏛️ ${altar.name} is now UNLOCKED and can be captured!`);
      }

      if (result.capturedEvent) {
        const teamName = result.capturedEvent.capturedByTeam.toUpperCase();
        broadcastChat(
          'System',
          `⚔️ ${teamName} TEAM has captured ${altar.name}! +80 Gold awarded globally (Locks for 90s).`
        );
        eventBus.emit('altar:captured', result.capturedEvent);
      }
    }

    if (controlChanged) {
      onAltarControlChanged?.();
    }
  }

  public hasAltarBuff(team: 'blue' | 'red'): boolean {
    for (const altar of this.altars.values()) {
      if (altar.controllingTeam === team) {
        return true;
      }
    }
    return false;
  }

  public getAltar(id: string): AltarData | undefined {
    return this.altars.get(id);
  }

  public reset(): void {
    this.altars.clear();
    this.altarEntityIds.clear();
  }

  private findEntity(world: GameWorld, id: number): GameEntity | undefined {
    return world.entities.find((e: GameEntity) => e.id === id);
  }
}
