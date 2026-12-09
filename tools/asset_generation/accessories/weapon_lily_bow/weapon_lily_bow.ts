import { CatmullRomCurve3, CylinderGeometry, Group, Mesh, TorusGeometry, Vector3 } from 'three';
import { sectionGeometry } from '../../characters/lily/lily.geometry';
import { cord, kitMaterial, kitPart, leafBlade } from '../../characters/shared/lilyKitGeometry';

const wood = kitMaterial('honeywood', '#a7653b', 0.72);
const lacquer = kitMaterial('dark_wood_laminate', '#5b3b26', 0.76);
const hide = kitMaterial('green_grip_wrap', '#4b5e31');
const hemp = kitMaterial('bowstring', '#d2bd8c');

export function createWeaponLilyBowModel() {
  const bow = new Group();
  bow.name = 'lily_bow';
  const grip = new Mesh(new CylinderGeometry(0.033, 0.035, 0.21, 14), hide);
  grip.name = 'bow_grip';
  bow.add(grip);
  for (let i = 0; i < 7; i++) {
    const wrap = new Mesh(new TorusGeometry(0.034, 0.0044, 6, 18), hemp);
    wrap.name = `grip_turn_${i}`;
    wrap.position.y = -0.084 + i * 0.028;
    wrap.rotation.x = Math.PI / 2;
    bow.add(wrap);
  }
  for (const sign of [-1, 1]) {
    const limb = kitPart(bow, sign > 0 ? 'upper_limb' : 'lower_limb');
    const path = new CatmullRomCurve3([
      new Vector3(0, sign * 0.084, 0),
      new Vector3(0, sign * 0.24, 0.034),
      new Vector3(0, sign * 0.43, -0.061),
      new Vector3(0, sign * 0.56, -0.199),
      new Vector3(0, sign * 0.65, -0.214),
      new Vector3(0, sign * 0.71, -0.143),
    ]);
    function buildLimb(layer: string, finish: typeof wood, lamination: number) {
      const bearing = new Vector3(sign, 0, 0);
      const geometry = sectionGeometry(30, 12, (u, t) => {
        const angle = Math.PI * 2 * u;
        const camber = new Vector3().crossVectors(path.getTangent(t), bearing);
        const width = (0.038 - 0.032 * t) * (1 + 0.18 * Math.sin(t * Math.PI));
        return path.getPoint(t)
          .addScaledVector(bearing, width * Math.cos(angle))
          .addScaledVector(camber, width * (lamination + 0.52 * Math.sin(angle)));
      });
      const mesh = new Mesh(geometry, finish);
      mesh.name = layer;
      limb.add(mesh);
    }
    buildLimb('shaped_honeywood_limb', wood, 0);
    buildLimb('back_laminate', lacquer, 0.305);
    const leaves = kitPart(limb, 'leaf_inlays');
    leaves.rotation.y = Math.PI / 2;
    leaves.position.set(0.035, sign * 0.17, 0.005);
    leafBlade(leaves, 'leaf_inlay_outer', [[0, 0, 0], [0.023, sign * 0.10, 0], [0.043, sign * 0.20, -0.008]], 0.021, 0);
    leafBlade(leaves, 'leaf_inlay_inner', [[0, sign * 0.07, 0], [-0.026, sign * 0.15, 0], [0.003, sign * 0.23, -0.008]], 0.017, 1);
    cord(limb, 'tip_binding', [[-0.007, sign * 0.678, -0.187], [0, sign * 0.69, -0.172], [0.007, sign * 0.703, -0.152]],
      0.011, hide);
  }
  const string = new Mesh(new CylinderGeometry(0.0026, 0.0026, 1.41, 8), hemp);
  string.name = 'bowstring_rest';
  string.position.z = -0.143;
  bow.add(string);
  kitPart(bow, 'bow_grip_anchor');
  kitPart(bow, 'projectile_origin').position.set(0, 0.075, 0.038);
  kitPart(bow, 'string_nock_anchor').position.set(0, 0.06, -0.143);
  return bow;
}
