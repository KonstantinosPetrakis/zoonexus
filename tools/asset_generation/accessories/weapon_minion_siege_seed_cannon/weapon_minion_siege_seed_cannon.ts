import { AnimationClip, ExtrudeGeometry, Group, Path, Quaternion, QuaternionKeyframeTrack, Shape, SphereGeometry, Vector3 } from 'three';
import { bevelBox, hoop, lathe, mesh, node, paint, slab } from '../../shared/harvestGeometry';

function hopperWalls() {
  const outer = new Shape();
  outer.moveTo(-.096, -.080).lineTo(.096, -.080).lineTo(.096, .080).lineTo(-.096, .080).closePath();
  const opening = new Path();
  opening.moveTo(-.076, -.060).lineTo(-.076, .060).lineTo(.076, .060).lineTo(.076, -.060).closePath();
  outer.holes.push(opening);
  const height = .077;
  const geometry = new ExtrudeGeometry(outer, {
    depth: height, bevelEnabled: true, bevelSize: .003, bevelThickness: .004, bevelSegments: 1,
  }).rotateX(-Math.PI / 2);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const taper = .71 + positions.getY(i) * .29 / height;
    positions.setX(i, positions.getX(i) * taper);
    positions.setZ(i, positions.getZ(i) * taper);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createSeedCannonModel() {
  const root = new Group();
  root.name = 'weapon_minion_siege_seed_cannon';
  const iron = paint('hammered_iron', '#685a58', .62, .51);
  const dark = paint('bore_iron', '#332827', .88, .18);
  const bronze = paint('bronze_hardware', '#a57958', .58, .48);
  const trim = paint('team_trim', '#4d3e77');
  const accent = paint('team_accent', '#64aebe');
  const woods = ['#b4763e', '#9f5d30', '#c08349', '#b06a35'].map((color, index) => paint('barrel_oak_' + index, color));

  const foot = node(root, 'cannon_mount_foot');
  mesh(foot, 'mount_plate', bevelBox(.182, .036, .156, .009), iron, [0, .018, 0]);
  node(foot, 'mount_anchor');
  for (const x of [-.071, .071]) {
    for (const z of [-.055, .055]) {
      mesh(foot, 'foot_rivet_' + x + '_' + z, new SphereGeometry(.013, 7, 4), bronze, [x, .039, z]);
    }
  }
  const yoke = node(root, 'trunnion_yoke');
  for (const side of [-1, 1]) {
    const support = mesh(yoke, 'yoke_arm_' + side, slab([[-.06, .017], [.06, .017], [.034, .169], [-.026, .169]], .038, .008),
      iron, [side * .121, 0, .009]);
    support.rotation.y = Math.PI / 2;
    const trunnion = mesh(yoke, 'trunnion_pin_' + side, lathe([
      [0, -.018], [.046, -.018], [.051, -.011], [.051, .011], [.042, .018], [0, .018],
    ], 12, 'x'), bronze, [side * .145, .162, .009]);
    trunnion.scale.set(1, .91, 1);
  }
  const pivot = node(root, 'cannon_recoil_pivot', [0, .162, .009]);
  const staves = 14;
  for (let index = 0; index < staves; index++) {
    const step = 2 * Math.PI / staves;
    mesh(pivot, 'barrel_stave_' + index, lathe([
      [.078, -.179], [.104, -.179], [.132, -.121], [.146, -.054], [.150, .052],
      [.152, .153], [.130, .156], [.105, -.132], [.078, -.179],
    ], 2, 'z', index * step + .009, step - .018), woods[index % woods.length]);
  }
  mesh(pivot, 'rear_barrel_cap', lathe([[0, -.180], [.106, -.180], [.107, -.168], [0, -.168]], 16, 'z'), woods[1]);
  mesh(pivot, 'bore_interior', lathe([
    [0, -.121], [.103, -.121], [.122, .07], [.130, .172],
    [.135, .172], [.109, -.123], [0, -.123],
  ], 18, 'z'), dark);
  for (const [index, [r, z, width]] of [[.117, -.146, .027], [.149, -.045, .029], [.163, .153, .044]].entries()) {
    mesh(pivot, 'barrel_hoop_' + index, hoop(r, width, index === 2 ? .032 : .024, 18, 'z'), iron, [0, 0, z]);
    for (let bolt = 0; bolt < 8; bolt++) {
      const a = bolt * Math.PI / 4 + .18;
      mesh(pivot, 'hoop_rivet_' + index + '_' + bolt, new SphereGeometry(.009, 6, 4),
        bronze, [r * .989 * Math.cos(a), r * .989 * Math.sin(a), z]);
    }
  }
  const flags = node(pivot, 'barrel_trim');
  mesh(flags, 'indigo_band', hoop(.153, .074, .012, 20, 'z'), trim, [0, 0, .024]);
  for (const z of [-.011, .058]) {
    mesh(flags, 'cyan_edging_' + z, hoop(.156, .010, .008, 20, 'z'), accent, [0, 0, z]);
  }
  const hopper = node(pivot, 'seed_hopper', [0, .149, -.066]);
  mesh(hopper, 'hopper_bottom', bevelBox(.126, .024, .104, .008), woods[1]);
  mesh(hopper, 'hopper_inner_floor', bevelBox(.109, .009, .089, .003), dark, [0, .014, 0]);
  mesh(hopper, 'tapered_hopper_walls', hopperWalls(), woods[0], [0, .009, 0]);
  node(pivot, 'muzzle', [0, 0, .179]);
  const axis = new Vector3(1, 0, 0);
  const angles = [0, .024, .020, -.154, .021, 0];
  const rotations = angles.flatMap((angle) => new Quaternion().setFromAxisAngle(axis, angle).toArray());
  root.animations = [new AnimationClip('cannon_recoil', .49, [
    new QuaternionKeyframeTrack('cannon_recoil_pivot.quaternion', [0, .172, .242, .25, .365, .49], rotations),
  ])];
  return root;
}

