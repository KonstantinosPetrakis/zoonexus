import {
  AbstractMesh,
  Color3,
  LinesMesh,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import { SpellVfxRenderer } from '@client/game/spell_vfx_renderer';
import { PromoCameraDirector, ShakeBurst } from '../camera_director';
import { PromoLogoStageState } from '../hud_mock_bridge';
import { PromoAudioCue, PromoSceneController } from '../../promo_types';

const DURATION_SEC = 3.5;
const IMPACT_SEC = 0.28;
const CAM_DIST = 20;
const CAM_FOV_RAD = 0.8;

interface Vec2 {
  x: number;
  y: number;
}

interface ShardItem {
  mesh: Mesh;
  velX: number;
  velY: number;
  velZ: number;
  rotVx: number;
  rotVy: number;
  rotVz: number;
  originX: number;
  originY: number;
}

function clipPolygonHalfPlane(poly: readonly Vec2[], nx: number, ny: number, c: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const da = nx * a.x + ny * a.y - c;
    const db = nx * b.x + ny * b.y - c;
    if (da <= 1e-6) out.push(a);
    if ((da < -1e-6 && db > 1e-6) || (da > 1e-6 && db < -1e-6)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

function buildVoronoiSeeds(width: number, height: number): Vec2[] {
  const seeds: Vec2[] = [{ x: 0, y: 0 }];
  const goldenAngle = 2.39996323;
  const count = 52;
  for (let i = 1; i <= count; i++) {
    const frac = i / count;
    const radiusFrac = 0.05 + Math.pow(frac, 0.85) * 0.72;
    const angle = i * goldenAngle;
    seeds.push({
      x: Math.cos(angle) * radiusFrac * width * 0.56,
      y: Math.sin(angle) * radiusFrac * height * 0.56,
    });
  }
  return seeds;
}

function buildShardMesh(
  name: string,
  poly: readonly Vec2[],
  planeW: number,
  planeH: number,
  mat: StandardMaterial,
  scene: Scene
): { mesh: Mesh; centroid: Vec2 } {
  let cx = 0;
  let cy = 0;
  for (const pt of poly) {
    cx += pt.x;
    cy += pt.y;
  }
  cx /= poly.length;
  cy /= poly.length;

  const positions: number[] = [0, 0, 0];
  const normals: number[] = [0, 0, -1];
  const uvs: number[] = [0.5 + cx / planeW, 0.5 + cy / planeH];

  for (const pt of poly) {
    positions.push(pt.x - cx, pt.y - cy, 0);
    normals.push(0, 0, -1);
    uvs.push(0.5 + pt.x / planeW, 0.5 + pt.y / planeH);
  }

  const indices: number[] = [];
  for (let i = 1; i <= poly.length; i++) {
    const next = i === poly.length ? 1 : i + 1;
    indices.push(0, i, next);
  }

  const mesh = new Mesh(name, scene);
  const vdata = new VertexData();
  vdata.positions = positions;
  vdata.normals = normals;
  vdata.uvs = uvs;
  vdata.indices = indices;
  vdata.applyToMesh(mesh);

  mesh.position.set(cx, cy, 0);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return { mesh, centroid: { x: cx, y: cy } };
}

const SHAKES: readonly ShakeBurst[] = [
  { startSec: IMPACT_SEC, durationSec: 0.42, amplitudeMeters: 0.42, frequencyHz: 32 },
];

export function createScene6GlassShatterLogo(
  scene: Scene,
  camera: PromoCameraDirector,
  spellVfxRenderer: SpellVfxRenderer,
  viewport: { width: number; height: number },
  logoUrl: string,
  shatterBgUrl: string,
  onLogoUpdate: (state: PromoLogoStageState) => void
): PromoSceneController {
  let bgMat: StandardMaterial | null = null;
  let bgTex: Texture | null = null;
  let crackLines: LinesMesh | null = null;
  let shards: ShardItem[] = [];
  let hiddenWorldMeshes: AbstractMesh[] = [];
  let gifFrames: ImageBitmap[] = [];
  let firedBurst = false;

  return {
    id: 6,
    durationSec: DURATION_SEC,
    hasHud: false,
    async setup() {
      firedBurst = false;
      shards = [];
      gifFrames = [];
      hiddenWorldMeshes = [];

      // Isolate Scene 6 stage from Harvest Valley geometry so nothing bleeds behind exploding shards
      for (const m of scene.meshes) {
        if (m.isEnabled()) {
          hiddenWorldMeshes.push(m);
          m.setEnabled(false);
        }
      }

      // 1. Decode transparent animated GIF frames upfront for deterministic frame stepping
      const gifResp = await fetch(logoUrl);
      const gifBytes = await gifResp.arrayBuffer();
      if (typeof ImageDecoder === 'function') {
        const decoder = new ImageDecoder({ data: gifBytes, type: 'image/gif' });
        await decoder.tracks.ready;
        const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
        for (let i = 0; i < count; i++) {
          const decoded = await decoder.decode({ frameIndex: i });
          const bmp = await createImageBitmap(decoded.image);
          decoded.image.close();
          gifFrames.push(bmp);
        }
        decoder.close();
      } else {
        const blob = new Blob([gifBytes], { type: 'image/gif' });
        gifFrames.push(await createImageBitmap(blob));
      }

      // 2. Load exact final frame texture of Scene 5 onto glass shard material (unlit exact RGB)
      bgTex = new Texture(shatterBgUrl, scene, false, true);
      bgTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      bgTex.wrapV = Texture.CLAMP_ADDRESSMODE;
      await new Promise<void>((resolve) => {
        if (bgTex!.isReady()) {
          resolve();
          return;
        }
        bgTex!.onLoadObservable.addOnce(() => resolve());
      });

      bgMat = new StandardMaterial('promo_glass_bg_mat', scene);
      bgMat.disableLighting = true;
      bgMat.emissiveTexture = bgTex;
      bgMat.diffuseColor = Color3.Black();
      bgMat.specularColor = Color3.Black();
      bgMat.backFaceCulling = false;

      // 3. Configure camera & exact viewport-spanning plane at z=0
      camera.setShakes(SHAKES);
      camera.setPose([0, 0, -CAM_DIST], [0, 0, 0], CAM_FOV_RAD, 0);
      const actualFov = camera.camera.fov;
      const planeH = 2 * CAM_DIST * Math.tan(actualFov / 2);
      const planeW = planeH * (viewport.width / viewport.height);

      const baseRect: Vec2[] = [
        { x: -planeW * 0.502, y: -planeH * 0.502 },
        { x: planeW * 0.502, y: -planeH * 0.502 },
        { x: planeW * 0.502, y: planeH * 0.502 },
        { x: -planeW * 0.502, y: planeH * 0.502 },
      ];

      const seeds = buildVoronoiSeeds(planeW, planeH);
      const lineSets: Vector3[][] = [];

      for (let i = 0; i < seeds.length; i++) {
        const sA = seeds[i]!;
        let poly = baseRect.slice();
        for (let j = 0; j < seeds.length; j++) {
          if (i === j) continue;
          const sB = seeds[j]!;
          const nx = sB.x - sA.x;
          const ny = sB.y - sA.y;
          const midX = (sA.x + sB.x) * 0.5;
          const midY = (sA.y + sB.y) * 0.5;
          const c = nx * midX + ny * midY;
          poly = clipPolygonHalfPlane(poly, nx, ny, c);
          if (poly.length < 3) break;
        }
        if (poly.length < 3) continue;

        const { mesh, centroid } = buildShardMesh(
          `glass_shard_${i}`,
          poly,
          planeW,
          planeH,
          bgMat,
          scene
        );

        const seamLoop = poly.map((p) => new Vector3(p.x, p.y, -0.05));
        seamLoop.push(seamLoop[0]!.clone());
        lineSets.push(seamLoop);

        const dist = Math.hypot(centroid.x, centroid.y) + 0.25;
        const dirX = centroid.x / dist;
        const dirY = centroid.y / dist;
        const centerProximity = Math.max(0.25, 1.35 - dist / (planeW * 0.45));
        const blastSpeed = (5.0 + centerProximity * 7.8) * (0.82 + ((i * 37) % 10) * 0.04);

        shards.push({
          mesh,
          originX: centroid.x,
          originY: centroid.y,
          velX: dirX * blastSpeed,
          velY: dirY * blastSpeed + 1.8,
          velZ: -(2.2 + centerProximity * 5.8), // Emerge outward cleanly without clearing frame in <0.3s
          rotVx: (((i * 19) % 7) - 3) * 1.15,
          rotVy: (((i * 23) % 7) - 3) * 1.35,
          rotVz: (((i * 13) % 7) - 3) * 0.95,
        });
      }

      crackLines = MeshBuilder.CreateLineSystem(
        'glass_crack_lines',
        { lines: lineSets, updatable: false },
        scene
      );
      crackLines.color = new Color3(0.78, 1.0, 0.58);
      crackLines.alpha = 0;
      crackLines.isVisible = false;

      onLogoUpdate({
        visible: false,
        frames: gifFrames,
        frameIndex: 0,
        scale: 0.1,
        opacity: 0,
        offsetYpx: 0,
        glowStrength: 0,
      });
    },
    step(elapsedSec, dtSec) {
      // Keep camera pose synced (with deterministic impact shake at IMPACT_SEC)
      camera.setPose([0, 0, -CAM_DIST], [0, 0, 0], CAM_FOV_RAD, elapsedSec);

      if (elapsedSec < IMPACT_SEC) {
        for (const s of shards) {
          s.mesh.position.set(s.originX, s.originY, 0);
          s.mesh.rotation.set(0, 0, 0);
        }
        if (crackLines) {
          crackLines.isVisible = elapsedSec >= IMPACT_SEC - 0.06;
          crackLines.alpha = elapsedSec >= IMPACT_SEC - 0.06 ? 0.95 : 0;
        }
        onLogoUpdate({
          visible: false,
          frames: gifFrames,
          frameIndex: 0,
          scale: 0.1,
          opacity: 0,
          offsetYpx: 0,
          glowStrength: 0,
        });
      } else {
        const afterSec = elapsedSec - IMPACT_SEC;
        if (!firedBurst) {
          firedBurst = true;
          spellVfxRenderer.handleEvent({
            type: 'projectile_explode',
            spellId: 'lily_r',
            position: { x: 0, yVisual: 0, z: -2.0 },
            radius: 7.5,
          });
        }

        if (crackLines) {
          crackLines.isVisible = afterSec < 0.16;
          crackLines.alpha = Math.max(0, 1 - afterSec / 0.16);
        }

        for (const s of shards) {
          const gravity = -9.5;
          const x = s.originX + s.velX * afterSec;
          const y = s.originY + s.velY * afterSec + 0.5 * gravity * afterSec * afterSec;
          const z = s.velZ * afterSec;
          s.mesh.position.set(x, y, z);
          s.mesh.rotation.set(s.rotVx * afterSec, s.rotVy * afterSec, s.rotVz * afterSec);
          s.mesh.visibility = Math.max(0, 1 - Math.max(0, afterSec - 0.65) / 1.15);
        }

        // Emerge transparent Zoonexus meteor GIF out of the shatter epicenter
        const emergeU = Math.min(1, afterSec / 0.62);
        const overshoot =
          emergeU < 0.72
            ? Math.pow(emergeU / 0.72, 0.55) * 1.07
            : 1.07 - 0.07 * Math.sin(((emergeU - 0.72) / 0.28) * (Math.PI * 0.5));
        const scale = Math.max(0.14, overshoot);
        const opacity = Math.min(1, afterSec / 0.12);
        const glowStrength = Math.max(0.25, 1.0 - afterSec * 0.45);
        const gifFps = 16.6667;
        const frameIdx =
          gifFrames.length > 0 ? Math.floor(afterSec * gifFps) % gifFrames.length : 0;

        onLogoUpdate({
          visible: true,
          frames: gifFrames,
          frameIndex: frameIdx,
          scale,
          opacity,
          offsetYpx: (1 - emergeU) * 18,
          glowStrength,
        });
      }

      spellVfxRenderer.update(dtSec);
    },
    getAudioCues(): readonly PromoAudioCue[] {
      return [
        { asset: '__synth_glass_shatter__', atSec: IMPACT_SEC, volume: 1.0 },
        { asset: 'audio/core/sfx_shield_break.mp3', atSec: IMPACT_SEC, volume: 0.9 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_r_surge.mp3', atSec: IMPACT_SEC + 0.02, volume: 0.85 },
      ];
    },
    dispose() {
      onLogoUpdate({
        visible: false,
        frames: [],
        frameIndex: 0,
        scale: 1,
        opacity: 0,
        offsetYpx: 0,
        glowStrength: 0,
      });
      for (const s of shards) s.mesh.dispose();
      shards = [];
      crackLines?.dispose();
      crackLines = null;
      bgMat?.dispose(true, false);
      bgMat = null;
      bgTex?.dispose();
      bgTex = null;
      for (const bmp of gifFrames) bmp.close();
      gifFrames = [];
      for (const m of hiddenWorldMeshes) {
        if (!m.isDisposed()) m.setEnabled(true);
      }
      hiddenWorldMeshes = [];
    },
  };
}
