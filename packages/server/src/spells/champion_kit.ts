import { ChampionDefinition } from '@zoonexus/content';
import {
  DamageInstance,
  GameEntity,
  GameWorld,
  MapDefinition,
  SpellVisualEvent,
  Vector2D,
} from '@zoonexus/shared';

export interface SpellItemHooks {
  onSpellCast?: (
    caster: GameEntity,
    slot: 'Q' | 'W' | 'E' | 'R',
    manaSpent: number,
    world: GameWorld
  ) => void;
  onSpellHit?: (
    caster: GameEntity,
    target: GameEntity,
    damage: number,
    world: GameWorld,
    isSingleTarget: boolean
  ) => void;
  onHealOrShieldAlly?: (caster: GameEntity, ally: GameEntity) => void;
  onStatsDirty?: (entity: GameEntity) => void;
  onDamageReceivedPost?: (
    target: GameEntity,
    source: GameEntity | undefined,
    damageType: 'magic' | 'physical' | 'true',
    isAutoAttack: boolean,
    finalDamage: number,
    world: GameWorld
  ) => void;
}

export type SpellCastAnimationCallback = (
  caster: GameEntity,
  slot: 'Q' | 'W' | 'E' | 'R',
  targetPos?: Vector2D,
  castTimeSec?: number,
  durationSec?: number
) => void;

export interface SpellCastContext {
  caster: GameEntity;
  champDef: ChampionDefinition;
  slot: 'Q' | 'W' | 'E' | 'R';
  rank: number;
  world: GameWorld;
  map: MapDefinition;
  gameTimeSeconds: number;
  targetPos?: Vector2D;
  targetEntity?: GameEntity;
  nextEntityId: () => number;
  itemHooks: SpellItemHooks;
  getEntityTenacity: (entity: GameEntity) => number;
  onVisualEvent?: (evt: SpellVisualEvent) => void;
  onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void;
  onOffensiveTargetedCast?: (caster: GameEntity, target: GameEntity) => void;
  onSpellCastAnimation?: SpellCastAnimationCallback;
  skipAnimationCallback?: boolean;
}

export interface AutoAttackHitContext {
  attacker: GameEntity;
  target: GameEntity;
  world: GameWorld;
  onEntityDeath: (target: GameEntity, killer?: GameEntity) => void;
  getEntityTenacity: (entity: GameEntity) => number;
  onVisualEvent?: (evt: SpellVisualEvent) => void;
}

export interface AutoAttackExecutedContext {
  attacker: GameEntity;
  itemHooks: SpellItemHooks;
}

export interface DamageReceivedContext {
  target: GameEntity;
  source: GameEntity | undefined;
  damage: DamageInstance;
  finalDamage: number;
  itemHooks: SpellItemHooks;
}

export interface ChampionTickContext {
  entity: GameEntity;
  world: GameWorld;
  map: MapDefinition;
  simDt: number;
  gameTimeSeconds: number;
  nextEntityId: () => number;
  itemHooks: SpellItemHooks;
  onVisualEvent?: (evt: SpellVisualEvent) => void;
}

export interface ChampionSpellKit {
  readonly championId: string;
  executeSpell(ctx: SpellCastContext): boolean;
  onAutoAttackHit?(ctx: AutoAttackHitContext): void;
  onAutoAttackExecuted?(ctx: AutoAttackExecutedContext): void;
  onDamageReceived?(ctx: DamageReceivedContext): void;
  onTick?(ctx: ChampionTickContext): void;
  isAutoAttackEmpowered?(entity: GameEntity): boolean;
}
