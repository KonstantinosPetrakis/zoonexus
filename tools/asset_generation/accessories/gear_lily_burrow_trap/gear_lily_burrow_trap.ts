import { CatmullRomCurve3, ConeGeometry, Group, Mesh, Vector3 } from 'three';
import { sectionGeometry } from '../../characters/lily/lily.geometry';
import { cord, createCarrot, kitMaterial, kitPart, leafBlade } from '../../characters/shared/lilyKitGeometry';

export function createGearLilyBurrowTrapModel() {
  const trap = new Group();
  trap.name = 'lily_burrow_trap';
  const briar = kitMaterial('green_briar', '#56762d');
  const roots = kitMaterial('brown_briar_base', '#604426');
  const thorn = kitMaterial('pale_briar_thorn', '#b69853');
  const crown = createCarrot({ length: 0.19, radius: 0.053, greenLength: 0.1 });
  crown.position.y = 0.04;
  trap.add(crown);
  const ring = Array.from({ length: 37 }, (_, i): [number, number, number] => {
    const a = i / 36 * Math.PI * 2;
    const radius = 0.213 + 0.013 * Math.sin(a * 6);
    return [Math.sin(a) * radius, 0.016 + 0.008 * Math.cos(a * 3), Math.cos(a) * radius];
  });
  cord(trap, 'briar_ground_loop', ring, 0.018, roots);
  for (let i = 0; i < 3; i++) {
    const jaw = kitPart(trap, `bramble_jaw_${i}`);
    jaw.rotation.y = i * Math.PI * 2 / 3;
    const path = new CatmullRomCurve3([
      new Vector3(0.21, 0.02, -0.035), new Vector3(0.27, 0.045, 0.04),
      new Vector3(0.261, 0.085, 0.13), new Vector3(0.183, 0.14, 0.193),
      new Vector3(0.075, 0.192, 0.19),
    ]);
    const vertical = new Vector3(0, 1, 0);
    const geometry = sectionGeometry(20, 12, (u, t) => {
      const a = u * Math.PI * 2;
      const tangent = path.getTangent(t);
      const axis = new Vector3().crossVectors(vertical, tangent).normalize();
      const normal = new Vector3().crossVectors(tangent, axis);
      const radius = 0.026 * (1 - 0.98 * t ** 1.6);
      return path.getPoint(t).addScaledVector(axis, radius * Math.cos(a)).addScaledVector(normal, radius * Math.sin(a));
    });
    const branch = new Mesh(geometry, briar);
    branch.name = 'tapered_bramble';
    jaw.add(branch);
    for (const [j, [x, y, z]] of [[0.27, 0.057, 0.051], [0.253, 0.095, 0.143], [0.177, 0.148, 0.195]].entries()) {
      const spike = new Mesh(new ConeGeometry(0.022 - j * 0.003, 0.072, 7), thorn);
      spike.name = `inward_thorn_${j}`;
      spike.position.set(x, y, z);
      spike.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(-x, 0.13, -z).normalize());
      jaw.add(spike);
    }
    const leaf = kitPart(jaw, 'ground_leaf');
    leaf.position.set(0.242, 0.025, -0.014);
    leaf.rotation.x = Math.PI / 2;
    leafBlade(leaf, 'leaf', [[0, 0, 0], [0.07, 0.02, 0], [0.105, 0.065, 0]], 0.04, i);
  }
  return trap;
}
