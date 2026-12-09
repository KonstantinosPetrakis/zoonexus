import {
  applyDamage,
  executeAutoAttack,
  GameEntity,
  GameWorld,
  getEntityCenterYOffset,
  getEntityLaunchYOffset,
  isPointOnAlliedFountain,
  MapDefinition,
  RecentCombatTracker,
  selectTurretTarget,
  SpellVisualEvent,
} from '@zoonexus/shared';

export class TurretCombatController {
  public step(
    world: GameWorld,
    simDt: number,
    gameTimeSeconds: number,
    combatTracker: RecentCombatTracker,
    nextEntityId: () => number,
    canSeeTarget?: (viewerTeam: 'blue' | 'red', target: GameEntity) => boolean,
    onAttackExecuted?: (attacker: GameEntity, target: GameEntity) => void,
    onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void,
    onSpellEvent?: (event: SpellVisualEvent) => void,
    map?: MapDefinition
  ): void {
    const activeTurrets = world.entities.filter(
      (e: GameEntity) =>
        e.objectiveState &&
        !e.objectiveState.destroyed &&
        e.autoAttack &&
        e.autoAttack.attackDamage > 0
    );

    for (const turret of activeTurrets) {
      if (!turret.position || !turret.autoAttack) continue;

      if (turret.autoAttack.cooldownRemaining > 0) {
        turret.autoAttack.cooldownRemaining -= simDt;
      }

      const viewerTeam = turret.team === 'blue' || turret.team === 'red' ? turret.team : null;
      const isFountain = turret.objectiveState?.type === 'fountain_turret';
      const targetId = selectTurretTarget(
        turret,
        turret.combatTarget?.targetEntityId,
        world,
        combatTracker,
        gameTimeSeconds,
        canSeeTarget && viewerTeam
          ? (tgt) =>
              canSeeTarget(viewerTeam, tgt) ||
              (isFountain &&
                Boolean(map && tgt.position && isPointOnAlliedFountain(tgt.position, viewerTeam, map)))
          : undefined
      );

      turret.combatTarget = targetId !== null ? { targetEntityId: targetId } : undefined;

      // Fire turret attack on cooldown
      if (turret.combatTarget && turret.autoAttack.cooldownRemaining <= 0) {
        const target = world.entities.find(
          (e: GameEntity) => e.id === turret.combatTarget!.targetEntityId
        );
        if (!target || !target.position) continue;

        if (turret.objectiveState?.type === 'fountain_turret') {
          this.fireFountainLaser(
            turret,
            target,
            world,
            gameTimeSeconds,
            combatTracker,
            onAttackExecuted,
            onEntityDeath,
            onSpellEvent
          );
          continue;
        }

        executeAutoAttack({
          attacker: turret,
          target,
          nextEntityId,
          world,
          combatTracker,
          currentSimTime: gameTimeSeconds,
          onAttackExecuted,
        });
      }
    }
  }

  private fireFountainLaser(
    turret: GameEntity,
    target: GameEntity,
    world: GameWorld,
    gameTimeSeconds: number,
    combatTracker: RecentCombatTracker,
    onAttackExecuted?: (attacker: GameEntity, target: GameEntity) => void,
    onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void,
    onSpellEvent?: (event: SpellVisualEvent) => void
  ): void {
    if (!turret.position || !turret.autoAttack || !target.position) return;

    const cyclePeriod = 1 / Math.max(0.1, turret.autoAttack.attackSpeed);
    turret.autoAttack.cooldownRemaining = cyclePeriod;
    combatTracker.recordAttack(turret.id, target.id, gameTimeSeconds);
    onAttackExecuted?.(turret, target);

    const result = applyDamage(
      target,
      {
        rawAmount: turret.autoAttack.attackDamage,
        type: 'true',
        sourceEntityId: turret.id,
        isSingleTarget: true,
        bypassProtections: true,
      },
      world,
      turret,
      { currentSimSec: gameTimeSeconds }
    );

    const launchY = (turret.position.yVisual ?? 0) + getEntityLaunchYOffset(turret);
    const targetY = (target.position.yVisual ?? 0) + getEntityCenterYOffset(target);
    onSpellEvent?.({
      type: 'fountain_laser',
      sourceId: turret.id,
      targetId: target.id,
      sourcePos: { x: turret.position.x, yVisual: launchY, z: turret.position.z },
      targetPos: { x: target.position.x, yVisual: targetY, z: target.position.z },
      team: turret.team,
    });

    if (result.isDead) {
      onEntityDeath?.(target, turret);
    }
  }
}
