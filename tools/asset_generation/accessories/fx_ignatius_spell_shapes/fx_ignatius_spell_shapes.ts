import { DoubleSide, Group, IcosahedronGeometry, Vector3 } from 'three';
import { add, finish, part, sectionGeometry, type Point } from '../../characters/ignatius/ignatius.geometry';
import {
  amber,
  blackGlass,
  coal,
  crimsonFlame,
  heatTongue,
  lavaBand,
  scarletCore,
} from '../../characters/shared/ignatiusFxGeometry';

function flameSpout() {
  const effect = new Group();
  effect.name = 'flame_spout';

  // Normalized unit-length (z in [0, 1]) 65-deg cone so scaling by range matches exact hitbox.
  const halfAngleRad = (32.5 * Math.PI) / 180;
  const maxTan = Math.tan(halfAngleRad); // ~0.6371

  const canopyMat = crimsonFlame.clone();
  canopyMat.name = 'flame_cone_canopy';
  canopyMat.side = DoubleSide;
  canopyMat.transparent = true;
  canopyMat.opacity = 0.62;
  canopyMat.depthWrite = false;
  add(
    effect,
    'flame_cone_canopy_mesh',
    sectionGeometry(20, 24, (u, t) => {
      const a = (u - 0.5) * 2 * halfAngleRad;
      const dist = 0.04 + t * 0.96;
      const wave = 0.032 * Math.sin(u * Math.PI * 6 + t * 8) * Math.sin(t * Math.PI);
      const lift = 0.04 + 0.14 * Math.sin(t * Math.PI) ** 0.7 + wave;
      return new Vector3(Math.sin(a) * dist, lift, Math.cos(a) * dist);
    }),
    canopyMat
  );

  for (let i = 0; i < 11; i++) {
    const sweep = (i - 5) / 5; // -1..1 across full 65 deg arc
    const angle = sweep * halfAngleRad;
    const reach = 0.98 - 0.05 * Math.abs(sweep) + 0.03 * (i % 3);
    const sx = Math.sin(angle);
    const cz = Math.cos(angle);
    heatTongue(effect, `flame_lobe_${i}`, i % 2 === 0 ? crimsonFlame : amber, {
      points: [
        [sx * 0.04, 0.01, 0.03],
        [sx * 0.28, 0.05 + (i % 2) * 0.02, cz * 0.28],
        [sx * 0.62, 0.1 + (i % 3) * 0.025, cz * 0.62],
        [sx * reach, 0.14 + (i % 2) * 0.03, cz * reach],
      ],
      radius: 0.085 + 0.014 * (i % 3),
      flatten: 0.62,
    });
  }

  for (let i = 0; i < 5; i++) {
    const sweep = (i - 2) / 2;
    const xEnd = sweep * maxTan * 0.72;
    heatTongue(effect, `flame_scarlet_core_${i}`, scarletCore, {
      points: [
        [0, 0.01, 0.02],
        [xEnd * 0.28, 0.04, 0.26],
        [xEnd * 0.64, 0.08, 0.55],
        [xEnd, 0.11, 0.82],
      ],
      radius: 0.045,
      flatten: 0.58,
    });
  }
  return effect;
}

function lavaVeil() {
  const effect = new Group();
  effect.name = 'lava_veil';
  lavaBand(effect, 'low_molten_rim', { outer: 1, width: 0.2, height: 0.08, wave: 9, twist: 2.1 });
  const veilMat = crimsonFlame.clone();
  veilMat.name = 'crimson_flame_veil';
  veilMat.color.set('#ef2323');
  veilMat.emissive.set('#dc1414');
  veilMat.emissiveIntensity = 1.1;
  veilMat.side = DoubleSide;
  veilMat.transparent = true;
  veilMat.opacity = 0.52;
  veilMat.depthWrite = false;
  for (let i = 0; i < 6; i++) {
    const arc = part(effect, `shield_lobe_${i}`);
    arc.rotation.y = (Math.PI * i) / 3;
    add(
      arc,
      'molten_shield_ribbon',
      sectionGeometry(18, 22, (u, t) => {
        const a = (u - 0.5) * 0.92;
        const flare = 1 + 0.16 * Math.sin(u * Math.PI * 5 + t * 4);
        const s = 0.58 * (Math.sin(u * Math.PI) ** 0.75) * flare;
        const scale = 0.99 - 0.1 * t;
        return new Vector3(Math.sin(a) * scale, 0.026 + t * s, Math.cos(a) * scale);
      }),
      veilMat
    );
    heatTongue(arc, 'upper_lip', scarletCore, {
      points: [
        [-0.4, 0.14, 0.82],
        [-0.22, 0.45, 0.85],
        [0, 0.58, 0.89],
        [0.22, 0.45, 0.85],
        [0.4, 0.14, 0.82],
      ],
      radius: 0.028,
      flatten: 0.7,
    });
  }
  return effect;
}

function quagmire() {
  const effect = new Group();
  effect.name = 'infernal_quagmire';
  lavaBand(effect, 'outer_broken_fault', { outer: 1, width: 0.2, height: 0.055, wave: 11, twist: 1.1 });
  lavaBand(effect, 'inner_coal_eye', { outer: 0.42, width: 0.34, height: 0.065, wave: 5, twist: 3.4, phase: 2 });
  for (let i = 0; i < 6; i++) {
    const arc = part(effect, `inward_fault_${i}`);
    arc.rotation.y = (i / 6) * Math.PI * 2;
    const points: Point[] = [
      [0.82, 0.045, 0.36],
      [0.68, 0.085, 0.03],
      [0.48, 0.09, -0.15],
      [0.26, 0.065, -0.2],
      [0.12, 0.04, -0.06],
    ];
    heatTongue(arc, 'lava_current', i % 2 ? scarletCore : crimsonFlame, {
      points,
      radius: 0.15,
      flatten: 0.24,
    });
    for (let k = 0; k < 2; k++) {
      const stone = add(arc, `basalt_raft_${k}`, new IcosahedronGeometry(0.09 + k * 0.045, 0), blackGlass);
      stone.scale.set(1, 0.24, 1.3);
      stone.position.set(0.73 - k * 0.19, 0.049, 0.31 - k * 0.15);
      stone.rotation.y = -0.17 + k * 0.34;
    }
  }
  part(effect, 'pull_center');
  return effect;
}

function smotheringAsh() {
  const effect = new Group();
  effect.name = 'smothering_ash';
  const soot = finish('neutral_soot', '#494247', 1);
  soot.transparent = true;
  soot.opacity = 0.4;
  soot.depthWrite = false;
  for (let i = 0; i < 5; i++) {
    const wisp = part(effect, `ash_wisp_${i}`);
    wisp.rotation.y = Math.PI * 2 * i / 5;
    heatTongue(wisp, 'rising_soot', soot, {
      points: [[0.38,0.07,0.164],[0.44,0.22,0.029],[0.353,0.41,-0.13],
        [0.26,0.61,-0.20],[0.12,0.81,-0.225]],
      radius: 0.106 - (i % 3) * 0.017,
      flatten: 0.68,
    });
    const mote = add(wisp, 'cooling_mote', new IcosahedronGeometry(0.021, 0), coal);
    mote.position.set(0.39, 0.31 + (i % 3) * 0.11, -0.13);
  }
  return effect;
}

export function createFxIgnatiusSpellShapesModel({ variant = 'q' } = {}) {
  if (variant === 'p') return smotheringAsh();
  if (variant === 'w') return lavaVeil();
  if (variant === 'r') return quagmire();
  return flameSpout();
}
