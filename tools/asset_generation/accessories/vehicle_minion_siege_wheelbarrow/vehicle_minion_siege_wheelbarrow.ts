import { BoxGeometry, CylinderGeometry, Group, SphereGeometry } from 'three';
import { bevelBox, box, hoop, lathe, mesh, node, paint, sweep, type Point } from '../../shared/harvestGeometry';

export function createSeedcartWheelbarrowModel() {
  const root = new Group();
  root.name = 'vehicle_minion_siege_wheelbarrow';
  const chassis = node(root, 'chassis');
  const frame = paint('red_oak_frame', '#874631');
  const iron = paint('hammered_iron', '#4f4849', 0.64, 0.53);
  const edge = paint('iron_edges', '#77706c', 0.57, 0.48);
  const brass = paint('dull_brass', '#b9863c', 0.5, 0.48);
  const leather = paint('saddle_leather', '#8f4a34');
  const trim = paint('team_trim', '#52477d');
  const accent = paint('team_accent', '#559ead');
  const tire = paint('rubber', '#413637');
  const tread = paint('rubber_tread', '#574545');
  const woods = ['#a75d30', '#bb713a', '#94512c', '#c6793e'].map((color, index) => paint('tub_oak_' + index, color));

  mesh(chassis, 'ladder_frame', bevelBox(.45, .09, 1.02, .016), frame, [0, .20, -.105]);
  mesh(chassis, 'rear_axle', lathe([[0, -.39], [.035, -.39], [.035, .39], [0, .39]], 10, 'x'), iron, [0, .16, -.47]);
  mesh(chassis, 'front_axle', lathe([[0, -.15], [.028, -.15], [.028, .15], [0, .15]], 10, 'x'), iron, [0, .237, .46]);
  for (const [sign, side] of [[-1, 'right'], [1, 'left']] as const) {
    mesh(chassis, 'rear_frame_rail_' + side, bevelBox(.085, .11, .63, .012), frame, [sign * .22, .23, -.24]);
    mesh(chassis, 'forward_fork_' + side, sweep([
      [sign * .102, .23, .46], [sign * .104, .365, .472], [sign * .066, .457, .459],
    ], [.048, .043, .036], 7, 6), iron);
    mesh(chassis, 'support_' + side, bevelBox(.075, .155, .07, .01), frame, [sign * .226, .305, -.48]);
  }

  const tub = node(chassis, 'tub', [0, .355, -.395]);
  tub.scale.set(.81, 1, .91);
  const staves = 18;
  for (let index = 0; index < staves; index++) {
    const step = 2 * Math.PI / staves;
    mesh(tub, 'oak_stave_' + index, lathe([
      [.265, 0], [.292, .035], [.356, .21], [.397, .341],
      [.39, .366], [.365, .363], [.331, .226], [.267, .055], [.249, .016], [.265, 0],
    ], 3, 'y', index * step + .011, step - .022), woods[index % woods.length]);
  }
  mesh(tub, 'tub_floor', lathe([[0, 0], [.255, 0], [.285, .04], [0, .04]], 18), woods[2]);
  for (const [index, [radius, height, thickness]] of [
    [.294, .037, .045], [.354, .19, .057], [.403, .351, .053],
  ].entries()) {
    mesh(tub, 'tub_hoop_' + index, hoop(radius, thickness, .033, 24), index === 2 ? trim : iron, [0, height, 0]);
    for (let rivet = 0; rivet < 10; rivet++) {
      const angle = rivet * Math.PI / 5 + index * .12;
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      const detail = index === 2
        ? mesh(tub, 'rim_lashing_' + rivet, bevelBox(.023, .063, .027, .005), accent, [x, height - .01, z])
        : mesh(tub, 'hoop_rivet_' + index + '_' + rivet, new SphereGeometry(.011, 6, 4), brass, [x, height, z]);
      detail.rotation.y = angle;
    }
  }
  mesh(tub, 'rim_cord', hoop(.396, .018, .019, 26), accent, [0, .315, 0]);

  const engine = node(chassis, 'engine', [0, .3, -.031]);
  mesh(engine, 'crankcase', bevelBox(.24, .147, .19, .024), iron);
  mesh(engine, 'cylinder_head', bevelBox(.195, .075, .149, .012), edge, [0, .089, 0]);
  for (let fin = 0; fin < 4; fin++) {
    box(engine, 'cooling_fin_' + fin, [.211, .012, .171], fin === 3 ? brass : iron, [0, .055 + .019 * fin, 0]);
  }
  const reservoir = mesh(engine, 'brass_reservoir', new SphereGeometry(.074, 10, 6), brass, [0, .025, -.142]);
  reservoir.scale.set(1.1, 1.16, .75);
  const seat = node(chassis, 'seat', [0, .45, .151]);
  mesh(seat, 'saddle_stay', bevelBox(.13, .21, .1, .013), iron, [0, -.093, 0]);
  mesh(seat, 'leather_cushion', bevelBox(.36, .061, .274, .024), leather, [0, .022, 0]);
  const back = mesh(seat, 'leather_backrest', bevelBox(.33, .211, .063, .026), leather, [0, .112, -.131]);
  back.rotation.x = -.16;
  node(seat, 'seat_anchor', [0, .083, -.052]);

  const controls = node(chassis, 'controls');
  for (const [sign, side] of [[-1, 'right'], [1, 'left']] as const) {
    mesh(engine, 'return_pipe_' + side, sweep([
      [sign * .095, .046, -.089], [sign * .147, .02, -.04],
      [sign * .144, -.05, .089], [sign * .083, -.027, .113],
    ], [.016, .015], 6, 8), brass);
    mesh(controls, 'steering_tube_' + side, sweep([
      [sign * .048, .416, .365], [sign * .128, .471, .355],
      [sign * .20, .620, .340], [sign * .25, .656, .335],
    ], [.022, .021], 7, 12), iron);
    mesh(controls, 'steering_grip_' + side, lathe([[0, -.046], [.028, -.046], [.032, -.034], [.032, .04], [.026, .047], [0, .047]], 10, 'x'), leather, [sign * .248, .657, .336]);
    node(controls, 'grip_' + side, [sign * .249, .657, .336]);

    mesh(controls, 'footrest_brace_' + side, sweep([
      [sign * .183, .213, .219], [sign * .213, .268, .227], [sign * .166, .343, .250],
    ], [.024, .020], 6, 5), iron);
    mesh(controls, 'footrest_plate_' + side, bevelBox(.153, .037, .145, .013), edge, [sign * .166, .350, .267]);
    for (let rib = 0; rib < 4; rib++) {
      box(controls, 'footrest_rib_' + side + rib, [.109, .008, .007], iron, [sign * .166, .373, .222 + .027 * rib]);
    }
    node(controls, 'footrest_' + side, [sign * .166, .377, .268]);
  }

  const bracket = node(chassis, 'cannon_bracket', [0, .507, .454]);
  mesh(bracket, 'mounting_shoe', bevelBox(.232, .047, .187, .012), edge);
  for (const sign of [-1, 1]) {
    mesh(bracket, 'mounting_rail_' + sign, bevelBox(.028, .039, .158, .006), iron, [sign * .105, .022, 0]);
  }
  node(bracket, 'cannon_mount', [0, .027, 0]);

  function addWheel(name: string, center: Point, radius: number, width: number) {
    const wheel = node(root, name, center);
    mesh(wheel, name + '_tire', lathe([
      [radius * .54, -width * .46], [radius * .83, -width * .5],
      [radius * .97, -width * .29], [radius, -width * .1], [radius, width * .1],
      [radius * .97, width * .29], [radius * .83, width * .5],
      [radius * .54, width * .46], [radius * .54, -width * .46],
    ], 18, 'x'), tire);
    const treadGeometry = new BoxGeometry(width * .35, radius * .070, radius * .24);
    for (let lug = 0; lug < 18; lug++) {
      const angle = lug * Math.PI / 9;
      for (const sign of [-1, 1]) {
        const treadAngle = angle + sign * .04;
        const block = mesh(wheel, name + '_lug_' + lug + '_' + sign, treadGeometry, tread, [
          sign * width * .205, radius * .961 * Math.cos(treadAngle), radius * .961 * Math.sin(treadAngle),
        ]);
        block.rotation.x = treadAngle;
        block.rotateY(sign * .48);
      }
    }
    const hub = mesh(wheel, name + '_hub', new CylinderGeometry(radius * .58, radius * .58, width * 1.025, 14), brass);
    hub.rotation.z = Math.PI / 2;
    for (const sign of [-1, 1]) {
      const cap = mesh(wheel, name + '_axle_cap_' + sign, new CylinderGeometry(radius * .235, radius * .235, .022, 8), edge, [sign * (width / 2 + .009), 0, 0]);
      cap.rotation.z = Math.PI / 2;
      for (let bolt = 0; bolt < 6; bolt++) {
        const a = bolt * Math.PI / 3;
        mesh(wheel, name + '_hub_bolt_' + sign + '_' + bolt, new SphereGeometry(radius * .065, 5, 4), iron, [
          sign * width * .516, Math.cos(a) * radius * .405, Math.sin(a) * radius * .405,
        ]);
      }
    }
  }
  addWheel('front_wheel', [0, .237, .46], .237, .161);
  addWheel('rear_wheel_left', [.344, .16, -.47], .16, .117);
  addWheel('rear_wheel_right', [-.344, .16, -.47], .16, .117);
  return root;
}

