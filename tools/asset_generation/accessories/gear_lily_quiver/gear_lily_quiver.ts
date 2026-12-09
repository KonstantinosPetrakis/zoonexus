import { BoxGeometry, CatmullRomCurve3, ExtrudeGeometry, Group, LatheGeometry, Mesh, Shape, Vector2, Vector3 } from 'three';
import { sectionGeometry } from '../../characters/lily/lily.geometry';
import { cord, createCarrotArrow, kitMaterial, kitPart, leafBlade } from '../../characters/shared/lilyKitGeometry';

const leather = kitMaterial('quiver_leather', '#73432e');
const binding = kitMaterial('quiver_rolled_edging', '#c37d55');
const flapLeather = kitMaterial('pouch_flap', '#895636');
const brass = kitMaterial('quiver_buckle', '#b48f58', 0.53);
brass.metalness = 0.42;
const strapMaterial = kitMaterial('chest_strap', '#634028');
const stitching = kitMaterial('waxed_thread', '#b2855d');

function quiverModel() {
  const quiver = new Group();
  quiver.name = 'lily_hip_quiver';
  const sleeve = new Mesh(new LatheGeometry([
    new Vector2(0, -0.323), new Vector2(0.054, -0.323), new Vector2(0.068, -0.30),
    new Vector2(0.087, -0.19), new Vector2(0.111, 0.15), new Vector2(0.111, 0.226),
    new Vector2(0.089, 0.226), new Vector2(0.086, 0.18), new Vector2(0.057, -0.281), new Vector2(0, -0.283),
  ], 28), leather);
  sleeve.name = 'stitched_open_quiver';
  quiver.add(sleeve);
  for (const [at, radius] of [[0.227, 0.107], [-0.282, 0.069]]) {
    const points = Array.from({ length: 41 }, (_, i): [number, number, number] => {
      const a = i * Math.PI / 20;
      return [Math.sin(a) * radius, at, Math.cos(a) * radius];
    });
    cord(quiver, 'rolled_leather_rim', points, 0.013, binding);
  }
  cord(quiver, 'longitudinal_seam', [[0.058, -0.28, 0.033], [0.075, -0.19, 0.044],
    [0.089, 0.03, 0.056], [0.095, 0.21, 0.057]], 0.0028, stitching);
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9;
    const leaf = kitPart(quiver, `quiver_trim_leaf_${i}`);
    leaf.rotation.y = a;
    leaf.position.set(Math.sin(a) * 0.107, 0.21, Math.cos(a) * 0.107);
    leafBlade(leaf, 'trim', [[0, 0, 0], [0, -0.021, 0.004], [0.004, -0.052, 0.014]], 0.016, i);
  }
  for (let i = 0; i < 4; i++) {
    const arrow = createCarrotArrow(false);
    const a = i * Math.PI * 0.5;
    arrow.position.set(Math.sin(a) * 0.036, 0.108 + 0.022 * i, Math.cos(a) * 0.036);
    arrow.quaternion.setFromUnitVectors(
      new Vector3(0, 0, 1),
      new Vector3(-0.09 * Math.sin(a), -1, -0.09 * Math.cos(a)).normalize(),
    );
    arrow.rotateZ(i * 0.82);
    quiver.add(arrow);
  }
  kitPart(quiver, 'hip_mount').position.set(0, 0.1, -0.104);
  return quiver;
}

function harnessModel() {
  const harness = new Group();
  harness.name = 'lily_quiver_harness';
  const strap = new CatmullRomCurve3([
    new Vector3(-0.219, 1.21, 0.087), new Vector3(-0.095, 1.44, 0.122),
    new Vector3(0.018, 1.58, 0.139), new Vector3(0.096, 1.68, 0.097),
    new Vector3(0.121, 1.72, 0.01), new Vector3(0.104, 1.67, -0.095),
    new Vector3(0.027, 1.53, -0.119), new Vector3(-0.069, 1.36, -0.122),
    new Vector3(-0.219, 1.21, -0.069),
  ]);
  const direction = new Vector3(1, 0, 0);
  const geometry = sectionGeometry(44, 8, (u, t) => {
    const tangent = strap.getTangent(t);
    const out = new Vector3().crossVectors(direction, tangent).normalize();
    const a = Math.PI * 2 * u;
    return strap.getPoint(t).addScaledVector(direction, 0.018 * Math.cos(a)).addScaledVector(out, 0.0038 * Math.sin(a));
  });
  const band = new Mesh(geometry, strapMaterial);
  band.name = 'shoulder_crossbody_strap';
  harness.add(band);
  const pouchOutline = new Shape();
  pouchOutline.moveTo(-0.053, 0.057);
  pouchOutline.lineTo(0.053, 0.057);
  pouchOutline.quadraticCurveTo(0.058, -0.035, 0.034, -0.051);
  pouchOutline.quadraticCurveTo(0, -0.064, -0.034, -0.051);
  pouchOutline.quadraticCurveTo(-0.058, -0.035, -0.053, 0.057);
  const pouch = new Mesh(new ExtrudeGeometry(pouchOutline, {
    depth: 0.036, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3,
  }), leather);
  pouch.name = 'hip_pouch';
  pouch.position.set(-0.191, 1.204, 0.08);
  pouch.rotation.z = -0.24;
  harness.add(pouch);
  cord(harness, 'folded_pouch_flap', [[-0.234, 1.234, 0.12], [-0.219, 1.219, 0.130],
    [-0.182, 1.213, 0.135], [-0.153, 1.226, 0.128], [-0.137, 1.246, 0.12]], 0.007, flapLeather);
  const latch = new Mesh(new BoxGeometry(0.034, 0.043, 0.012), brass);
  latch.name = 'hip_pouch_latch';
  latch.position.set(-0.187, 1.222, 0.133);
  harness.add(latch);
  return harness;
}

export function createGearLilyQuiverModel({ variant = 'default' } = {}) {
  return variant === 'harness' ? harnessModel() : quiverModel();
}
