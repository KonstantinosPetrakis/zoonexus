import { Group, IcosahedronGeometry, Vector3 } from 'three';
import { add, part, sectionGeometry } from '../../characters/ignatius/ignatius.geometry';
import {
  amber,
  blackGlass,
  crimsonFlame,
  heatTongue,
  pulse,
  scarletCore,
} from '../../characters/shared/ignatiusFxGeometry';

export function createProjectileIgnatiusEModel() {
  const grasp = new Group();
  grasp.name = 'molten_grasp_head';

  // Broadened obsidian-basalt gauntlet bridge spanning ~1.35m to anchor wide talons
  const palm = add(grasp, 'blackened_claw_palm', new IcosahedronGeometry(0.28, 1), blackGlass);
  palm.scale.set(2.35, 0.56, 1.18);
  palm.position.z = -0.05;

  // Sweeping crimson molten arc spanning ~2.15m total width (exceeds 1.80m hitbox width)
  const arcGeo = sectionGeometry(14, 18, (u, t) => {
    const sweep = (u - 0.5) * 2; // -1..1
    const x = sweep * 1.08;
    const archZ = 0.22 - sweep * sweep * 0.24 + t * 0.14;
    const thickY = (0.045 + 0.055 * Math.sin(t * Math.PI)) * (1 - 0.35 * Math.abs(sweep));
    return new Vector3(x, thickY, archZ);
  });
  add(grasp, 'molten_sweep_arc', arcGeo, crimsonFlame);

  const talonOffsets = [-0.94, -0.48, 0, 0.48, 0.94] as const;
  for (const [i, x] of talonOffsets.entries()) {
    const edge = Math.sign(x);
    const centerBias = 1 - Math.abs(x) * 0.22;
    const length = 0.88 + centerBias * 0.32;
    const rootX = x * 0.56;
    heatTongue(grasp, `heated_talon_${i}`, i % 2 === 0 ? crimsonFlame : amber, {
      points: [
        [rootX, 0.02, -0.1],
        [x * 0.92, 0.08, 0.2],
        [x + edge * 0.11, 0.14, length * 0.65],
        [x + edge * 0.05, 0.16, length * 0.9],
        [x * 0.86, 0.1, length],
      ],
      radius: 0.095 + centerBias * 0.02,
    });
    heatTongue(grasp, `talon_core_${i}`, i === 2 ? scarletCore : pulse, {
      points: [
        [rootX * 0.98, 0.06, 0.02],
        [x * 0.94, 0.12, 0.24],
        [x + edge * 0.07, 0.17, length * 0.78],
      ],
      radius: 0.032,
      flatten: 0.52,
    });
  }

  part(grasp, 'tether_origin').position.z = -0.28;
  return grasp;
}
