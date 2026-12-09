import {
  AnimationClip, CylinderGeometry, Group, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack,
} from 'three';
import { lathe, mesh, node, paint, slab, sweep, type Point } from '../../shared/harvestGeometry';
import { wrappedGrip } from '../shared/gearDetails';

export function createSquirrelSlingshotModel() {
  const root = new Group();
  root.name = 'weapon_minion_ranged_slingshot';
  const wood = paint('orchard_wood', '#af7235');
  const endgrain = paint('wood_endgrain', '#cc924d');
  const indigo = paint('team_trim', '#423862');
  const cyan = paint('team_accent', '#66c4d0', .63, 0, .08);
  const rubber = paint('dark_elastic', '#403644');
  const leather = paint('pouch_leather', '#7f4b36');
  const stitch = paint('pouch_thread', '#c58e5b');
  wrappedGrip(root, -.014, .107, .0265, indigo);
  node(root, 'grip_anchor');
  const fork = node(root, 'fork');
  mesh(fork, 'continuous_fork', slab([
    [-.019, -.081], [.019, -.081], [.021, .024], [.031, .059], [.066, .085], [.086, .123],
    [.099, .175], [.072, .184], [.052, .148], [.035, .119], [.014, .104], [0, .098],
    [-.014, .104], [-.035, .119], [-.052, .148], [-.072, .184], [-.099, .175],
    [-.086, .123], [-.066, .085], [-.031, .059], [-.021, .024],
  ], .037, .008), wood);
  mesh(fork, 'cyan_rune', sweep([
    [.010, .083, .0195], [-.005, .076, .020], [-.011, .066, .020], [-.001, .054, .020],
    [.009, .060, .020], [.002, .067, .020],
  ], [.0014, .0027, .0015], 5, 12), cyan);
  node(fork, 'release_anchor', [0, .148, .047]);

  const pouchPositions: Point[] = [
    [0, .010, -.068], [0, .143, -.120], [0, .148, -.199], [0, .146, -.037],
    [0, .074, -.090], [0, .010, -.068],
  ];
  const times = [0, .13, .277, .30, .39, .49];
  const pouch = node(root, 'pouch', pouchPositions[0]);
  const cup = mesh(pouch, 'leather_cup', lathe([
    [0, -.019], [.017, -.019], [.028, -.011], [.033, .005],
    [.034, .011], [.029, .013], [.026, .004], [.021, -.009], [0, -.011],
  ], 12), leather);
  cup.scale.z = .53;
  node(pouch, 'pouch_draw_anchor', [0, .010, 0]);
  const tracks: Array<VectorKeyframeTrack | QuaternionKeyframeTrack> = [
    new VectorKeyframeTrack('pouch.position', times, pouchPositions.flat()),
  ];

  for (const [side, name] of [[1, 'left'], [-1, 'right']] as const) {
    const tip = mesh(fork, 'fork_end_' + name, new CylinderGeometry(.019, .023, .012, 8), endgrain,
      [side * .078, .171, 0]);
    tip.rotation.z = -side * .32;
    mesh(fork, 'fork_binding_' + name, sweep([
      [side * .053, .151, .013], [side * .071, .145, .024], [side * .095, .142, .012],
      [side * .095, .146, -.016], [side * .072, .154, -.027], [side * .053, .152, -.015],
    ], [.006, .007, .007], 5, 10), rubber);
    for (let offset = 0; offset < 3; offset++) {
      const x = side * (.027 - offset * .004);
      const y = .005 - offset * .006;
      mesh(pouch, 'leather_stitch_' + name + offset, sweep(
        [[x - .003, y, .010], [x, y - .001, .013], [x + .003, y, .011]],
        [.0014, .0014], 4, 3,
      ), stitch);
    }
    const anchor: Point = [side * .081, .145, -.018];
    node(fork, 'band_tip_' + name, anchor);
    const elastic = node(root, 'elastic_' + name, anchor);
    mesh(elastic, 'band_' + name, new CylinderGeometry(.005, .006, 1, 6).translate(0, .5, 0), rubber);
    const scales: number[] = [];
    const rotations: number[] = [];
    const up = new Vector3(0, 1, 0);
    const start = new Vector3(...anchor);
    for (const [i, position] of pouchPositions.entries()) {
      const end = new Vector3(position[0] + side * .029, position[1] + .006, position[2]);
      const direction = end.sub(start);
      const length = direction.length();
      const rotation = new Quaternion().setFromUnitVectors(up, direction.normalize());
      scales.push(1, length, 1);
      rotations.push(...rotation.toArray());
      if (i === 0) {
        elastic.scale.y = length;
        elastic.quaternion.copy(rotation);
      }
    }
    tracks.push(new QuaternionKeyframeTrack(elastic.name + '.quaternion', times, rotations));
    tracks.push(new VectorKeyframeTrack(elastic.name + '.scale', times, scales));
  }
  root.animations = [new AnimationClip('slingshot_draw_release', .49, tracks)];
  return root;
}

