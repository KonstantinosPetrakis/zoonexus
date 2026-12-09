import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  TransformNode,
} from '@babylonjs/core';
import { EntitySnapshot, getEntityWorldMetrics, HARVEST_VALLEY_OBJECTIVES } from '@zoonexus/shared';
import { InstantiatedUnitModel, UnitModelLoader } from './animation/unit_model_loader';
import { resolveUnitModelSpec } from './animation/unit_model_registry';
import { PickupVisualHandles, resolveEntitySubType } from './entity_types';
import { VFX_PROP_MODEL_REGISTRY } from './vfx/projectile_model_registry';
import { VfxAssetCache } from './vfx/vfx_asset_cache';

export interface EntityMeshResult {
  mesh: Mesh;
  meshes?: Mesh[];
  modelInstance?: InstantiatedUnitModel;
  pickupVisuals?: PickupVisualHandles;
  disposeVisual?: () => void;
}

function createCapsuleMaterial(
  scene: Scene, name: string, color: Color3, emissive = Color3.Black()
): PBRMaterial {
  // Use the same glTF lantern falloff as the arena materials.
  const material = new PBRMaterial(name, scene);
  material.albedoColor = color.toLinearSpace();
  material.emissiveColor = emissive.toLinearSpace();
  material.metallic = 0;
  material.roughness = 1;
  material.specularIntensity = 0;
  return material;
}

export class EntityMeshFactory {
  private scene: Scene;
  private unitModelLoader?: UnitModelLoader;
  private vfxAssetCache?: VfxAssetCache;
  private blueMat: PBRMaterial;
  private redMat: PBRMaterial;
  private monsterMat: PBRMaterial;
  private vilemawMat: PBRMaterial;
  private trapMat: PBRMaterial;
  private pickupMat: PBRMaterial;
  private dummyMat: PBRMaterial;

  constructor(scene: Scene, unitModelLoader?: UnitModelLoader, vfxAssetCache?: VfxAssetCache) {
    this.scene = scene;
    this.unitModelLoader = unitModelLoader;
    this.vfxAssetCache = vfxAssetCache;
    this.blueMat = createCapsuleMaterial(scene, 'bluePlayerMat', new Color3(0.2, 0.6, 1.0));
    this.redMat = createCapsuleMaterial(scene, 'redPlayerMat', new Color3(1.0, 0.25, 0.25));
    this.monsterMat = createCapsuleMaterial(scene, 'shared_monster_mat', new Color3(0.95, 0.7, 0.1));
    this.vilemawMat = createCapsuleMaterial(scene, 'shared_vilemaw_mat', new Color3(0.6, 0.2, 0.8));
    this.trapMat = createCapsuleMaterial(
      scene, 'shared_trap_mat', new Color3(0.32, 0.78, 0.28), new Color3(0.08, 0.22, 0.06)
    );
    this.pickupMat = createCapsuleMaterial(
      scene, 'shared_pickup_mat', new Color3(1.0, 0.56, 0.12), new Color3(0.35, 0.15, 0.02)
    );
    this.dummyMat = createCapsuleMaterial(
      scene, 'shared_dummy_mat', new Color3(0.88, 0.65, 0.25), new Color3(0.22, 0.14, 0.03)
    );
  }

  public dispose(): void {
    this.blueMat.dispose();
    this.redMat.dispose();
    this.monsterMat.dispose();
    this.vilemawMat.dispose();
    this.trapMat.dispose();
    this.pickupMat.dispose();
    this.dummyMat.dispose();
  }

  private createCapsuleMesh(name: string, radius: number, height: number): Mesh {
    return MeshBuilder.CreateCapsule(
      name,
      { radius, height, tessellation: 32, subdivisions: 6 },
      this.scene
    );
  }

  public createMesh(
    s: EntitySnapshot,
    objectiveMeshes: Map<string, Mesh[]>,
    localEntityId: number | null = null
  ): EntityMeshResult {
    const isObjective = s.entityType === 'objective';
    const isMinion = s.entityType === 'minion';

    if (isObjective) {
      const realMeshes = s.objectiveId ? objectiveMeshes.get(s.objectiveId) : undefined;
      const isTargetable = !s.untargetable && (s.isActive ?? true) && !s.isDead;
      if (realMeshes && realMeshes.length > 0) {
        for (const m of realMeshes) {
          m.metadata = { isCombatTarget: isTargetable, entityId: s.id, objectiveId: s.objectiveId };
          m.isPickable = !s.isDead;
        }
        return { mesh: realMeshes[0]!, meshes: realMeshes };
      }

      const objType = s.objectiveId
        ? (HARVEST_VALLEY_OBJECTIVES[s.objectiveId]?.type ?? s.objectiveId)
        : undefined;
      const metrics = getEntityWorldMetrics('objective', objType);
      const diamBottom = metrics.visualRadius * 2;
      const diamTop = metrics.visualRadius;
      const mesh = MeshBuilder.CreateCylinder(
        `objective_fallback_${s.id}`,
        {
          diameterBottom: diamBottom,
          diameterTop: diamTop,
          height: metrics.visualHeight,
          tessellation: 48,
        },
        this.scene
      );
      mesh.visibility = 0.001; // Pickable and outlineable, allows GLB map to show through
      mesh.position.x = s.position.x;
      mesh.position.y = s.position.yVisual + metrics.visualHeight / 2;
      mesh.position.z = s.position.z;
      return { mesh };
    }

    const subType = resolveEntitySubType(s);
    const modelSpec = resolveUnitModelSpec(s.entityType, s);
    if (modelSpec && this.unitModelLoader?.hasLoaded(modelSpec.glbPath)) {
      const unitMetrics = getEntityWorldMetrics(s.entityType ?? 'champion', subType);
      const instance = this.unitModelLoader.instantiate(
        modelSpec,
        `${s.entityType ?? 'champion'}_${s.id}`,
        unitMetrics.visualHeight / 2,
        s.team
      );
      if (instance) {
        return { mesh: instance.rootMesh, meshes: instance.meshes, modelInstance: instance };
      }
    }

    if (s.entityType === 'monster') {
      const metrics = getEntityWorldMetrics('monster', s.monsterType);
      const isVilemaw = s.monsterType === 'vilemaw';
      const mesh = this.createCapsuleMesh(`monster_${s.id}`, metrics.visualRadius, metrics.visualHeight);
      mesh.material = isVilemaw ? this.vilemawMat : this.monsterMat;
      return { mesh };
    }

    if (s.entityType === 'altar' || s.entityType === 'relic') {
      const metrics = getEntityWorldMetrics(s.entityType);
      const mesh = MeshBuilder.CreateCylinder(
        `${s.entityType}_${s.id}`,
        {
          diameter: metrics.visualRadius * 2,
          height: metrics.visualHeight,
          tessellation: 32,
        },
        this.scene
      );
      mesh.isVisible = false;
      mesh.isPickable = false;
      return { mesh };
    }

    if (s.entityType === 'trap') {
      const propSpec = VFX_PROP_MODEL_REGISTRY['gear_lily_burrow_trap'];
      const anchor = MeshBuilder.CreateDisc(
        `trap_${s.id}`,
        { radius: Math.max(0.75, s.radius ?? 0.95), tessellation: 20 },
        this.scene
      );
      anchor.rotation.x = Math.PI / 2;
      anchor.isPickable = false;
      anchor.material = this.trapMat;
      anchor.visibility = 0.28;

      let disposeVisual: (() => void) | undefined;
      if (propSpec && this.vfxAssetCache?.hasProjectileLoaded(propSpec.glbPath)) {
        const inst = this.vfxAssetCache.instantiateProjectile(
          propSpec,
          `trap_${s.id}`,
          false,
          s.team
        );
        if (inst) {
          inst.rootNode.parent = anchor;
          inst.rootNode.rotation.x = -Math.PI / 2;
          inst.rootNode.position.set(0, 0, 0);
          disposeVisual = inst.dispose;
        }
      } else {
        const visual = MeshBuilder.CreateTorus(
          `trap_vis_${s.id}`,
          { diameter: 1.5, thickness: 0.16, tessellation: 18 },
          this.scene
        );
        visual.parent = anchor;
        visual.rotation.x = -Math.PI / 2;
        visual.position.z = 0.08;
        visual.material = this.trapMat;
        visual.isPickable = false;
      }

      return { mesh: anchor, disposeVisual };
    }

    if (s.entityType === 'pickup') {
      return this.createPickupMesh(s, localEntityId);
    }

    if (isMinion) {
      const metrics = getEntityWorldMetrics('minion', s.minionType);
      const mesh = this.createCapsuleMesh(`minion_${s.id}`, metrics.visualRadius, metrics.visualHeight);
      mesh.material = s.team === 'red' ? this.redMat : this.blueMat;
      return { mesh };
    }

    // Fallback: Champion / Dummy capsule
    const metrics = getEntityWorldMetrics('champion');
    const mesh = this.createCapsuleMesh(`entity_${s.id}`, metrics.visualRadius, metrics.visualHeight);
    if (s.isPracticeDummy || s.championId === 'dummy') {
      mesh.material = this.dummyMat;
    } else {
      mesh.material = s.team === 'red' ? this.redMat : this.blueMat;
    }
    return { mesh };
  }

  private createPickupMesh(
    s: EntitySnapshot,
    localEntityId: number | null
  ): EntityMeshResult {
    const anchor = new Mesh(`pickup_${s.id}`, this.scene);
    anchor.isVisible = false;
    anchor.isPickable = false;

    const carrotPivot = new TransformNode(`pickup_carrot_pivot_${s.id}`, this.scene);
    carrotPivot.parent = anchor;
    carrotPivot.position.set(0, 0.42, 0);

    const cleanupCallbacks: Array<() => void> = [];
    const propSpec = VFX_PROP_MODEL_REGISTRY['gear_lily_harvest_carrot'];
    if (propSpec && this.vfxAssetCache?.hasProjectileLoaded(propSpec.glbPath)) {
      const inst = this.vfxAssetCache.instantiateProjectile(
        propSpec,
        `pickup_${s.id}`,
        false,
        s.team
      );
      if (inst) {
        inst.rootNode.parent = carrotPivot;
        inst.rootNode.rotation.set(0, 0, 0);
        inst.rootNode.position.set(0, 0, 0);
        cleanupCallbacks.push(inst.dispose);
      }
    } else {
      const visual = MeshBuilder.CreateCylinder(
        `pickup_vis_${s.id}`,
        { diameterTop: 0.56, diameterBottom: 0.12, height: 1.15, tessellation: 12 },
        this.scene
      );
      visual.parent = carrotPivot;
      visual.position.set(0, 0, 0);
      visual.material = this.pickupMat;
      visual.isPickable = false;
    }

    let outerAura: Mesh | undefined;
    let innerAura: Mesh | undefined;
    let ownerColumn: Mesh | undefined;
    let ownerArrowRoot: TransformNode | undefined;
    let arrowHead: Mesh | undefined;
    let arrowShaft: Mesh | undefined;

    if (this.vfxAssetCache) {
      const assetCache = this.vfxAssetCache;
      outerAura = assetCache.meshPool.acquire('unit_ground', {
        name: `pickup_aura_outer_${s.id}`,
        renderingGroupId: 1,
      });
      outerAura.parent = anchor;
      outerAura.position.set(0, 0.03, 0);
      outerAura.material = assetCache.getFrozenMaskMaterial(
        'vfx_ring_arcane_outer',
        new Color3(1.0, 0.84, 0.2),
        true
      );

      innerAura = assetCache.meshPool.acquire('unit_ground', {
        name: `pickup_aura_inner_${s.id}`,
        renderingGroupId: 1,
      });
      innerAura.parent = anchor;
      innerAura.position.set(0, 0.02, 0);
      innerAura.material = assetCache.getFrozenMaskMaterial(
        'vfx_shockwave_ring_soft',
        new Color3(0.45, 1.0, 0.32),
        true
      );

      ownerColumn = assetCache.meshPool.acquire('unit_cylinder_open', {
        name: `pickup_owner_col_${s.id}`,
        renderingGroupId: 1,
      });
      ownerColumn.parent = anchor;
      ownerColumn.position.set(0, 0.85, 0);
      ownerColumn.scaling.set(1.1, 1.7, 1.1);
      ownerColumn.visibility = 0.42;
      ownerColumn.material = assetCache.getFrozenMaskMaterial(
        'vfx_noise_streaks_vertical',
        new Color3(1.0, 0.86, 0.28),
        true
      );

      ownerArrowRoot = new TransformNode(`pickup_owner_arrow_${s.id}`, this.scene);
      ownerArrowRoot.parent = anchor;
      ownerArrowRoot.position.set(0, 1.65, 0);

      const arrowMat = assetCache.getFrozenSolidMaterial(new Color3(1.0, 0.88, 0.25), false);
      arrowHead = assetCache.meshPool.acquire('unit_bolt_cone', {
        name: `pickup_arrow_head_${s.id}`,
        renderingGroupId: 2,
      });
      arrowHead.parent = ownerArrowRoot;
      arrowHead.position.set(0, 0, 0);
      arrowHead.scaling.set(1.2, 0.55, 1.2);
      arrowHead.material = arrowMat;

      arrowShaft = assetCache.meshPool.acquire('unit_cylinder_solid', {
        name: `pickup_arrow_shaft_${s.id}`,
        renderingGroupId: 2,
      });
      arrowShaft.parent = ownerArrowRoot;
      arrowShaft.position.set(0, 0.38, 0);
      arrowShaft.scaling.set(0.14, 0.38, 0.14);
      arrowShaft.material = arrowMat;

      cleanupCallbacks.push(() => {
        assetCache.meshPool.release('unit_ground', outerAura!);
        assetCache.meshPool.release('unit_ground', innerAura!);
        assetCache.meshPool.release('unit_cylinder_open', ownerColumn!);
        assetCache.meshPool.release('unit_bolt_cone', arrowHead!);
        assetCache.meshPool.release('unit_cylinder_solid', arrowShaft!);
      });
    }

    const setOwnerHighlight = (isOwner: boolean): void => {
      if (outerAura) {
        outerAura.scaling.set(isOwner ? 2.9 : 1.55, 1, isOwner ? 2.9 : 1.55);
        outerAura.visibility = isOwner ? 0.96 : 0.36;
      }
      if (innerAura) {
        innerAura.scaling.set(isOwner ? 2.0 : 1.1, 1, isOwner ? 2.0 : 1.1);
        innerAura.visibility = isOwner ? 0.92 : 0.3;
      }
      ownerColumn?.setEnabled(isOwner);
      arrowHead?.setEnabled(isOwner);
      arrowShaft?.setEnabled(isOwner);
    };

    const initialIsOwner =
      s.ownerEntityId !== undefined && localEntityId !== null && s.ownerEntityId === localEntityId;
    setOwnerHighlight(initialIsOwner);

    cleanupCallbacks.push(() => {
      ownerArrowRoot?.dispose(false, false);
      carrotPivot.dispose(false, false);
    });

    return {
      mesh: anchor,
      pickupVisuals: { carrotPivot, ownerArrowRoot, setOwnerHighlight },
      disposeVisual: () => {
        for (const cb of cleanupCallbacks) cb();
      },
    };
  }
}
