import {
  BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { add, batch, finish, part, sectionGeometry, type Point } from '../../characters/ignatius/ignatius.geometry';

const iron = finish('forge_black_iron', '#4b4d48', 0.63, 0.48);
const trim = finish('hammered_edge_iron', '#77746a', 0.55, 0.55);
const brass = finish('scorched_copper', '#8e532e', 0.59, 0.43);
const dark = finish('charcoal_cavity', '#251e1a', 0.91);
const leather = finish('dark_brown_grip', '#493524', 0.88);
const hot = finish('forge_ember', '#f28226', 0.68);
hot.emissive.set('#ff5a14');
hot.emissiveIntensity = 1.15;
const warm = finish('molten_core', '#ffd661', 0.61);
warm.emissive.set('#ff8c26');
warm.emissiveIntensity = 1.6;

function box(root: Group, name: string, mat: typeof iron, size: Point, center: Point) {
  const mesh = add(root, name, new BoxGeometry(...size), mat);
  mesh.position.set(...center);
  return mesh;
}

function round(root: Group, name: string, mat: typeof iron, at: Point, r: number, depth: number, sides = 18) {
  const object = add(root, name, new CylinderGeometry(r, r, depth, sides), mat);
  object.rotation.x = Math.PI / 2;
  object.position.set(...at);
  return object;
}

function collar(root: Group, name: string, mat: typeof iron, y: number, z: number, radii: [number, number]) {
  const [radius, thickness] = radii;
  const mesh = add(root, name, new TorusGeometry(radius, thickness, 9, 28), mat);
  mesh.position.set(0, y, z);
  return mesh;
}

function cable(root: Group, name: string, mat: typeof iron, points: readonly Point[], radius: number) {
  const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  return add(root, name, new TubeGeometry(path, 26, radius, 10), mat);
}

export function createWeaponIgnatiusFireGunModel({ mergeForExport = false } = {}) {
  const kiln = new Group();
  kiln.name = 'ignatius_fire_gun';
  const barrel = part(kiln, 'forge_body');
  const radialProfile = [
    [0, -0.49], [0.102, -0.49], [0.137, -0.455], [0.146, -0.27], [0.139, -0.12],
    [0.125, -0.04], [0.119, 0.14], [0.123, 0.32], [0.158, 0.405], [0.177, 0.476],
    [0.171, 0.548], [0.144, 0.58], [0.127, 0.58], [0.118, 0.52], [0.108, 0.448], [0, 0.422],
  ];
  const silhouette = add(barrel, 'iron_furnace_shell',
    new LatheGeometry(radialProfile.map(([radius, z]) => new Vector2(radius, z)), 24), iron);
  silhouette.rotation.x = Math.PI / 2;
  silhouette.position.y = 0.18;
  for (const [i, [z, r, thickness]] of [[-0.43,0.139,0.021],[-0.19,0.142,0.019],[0.2,0.125,0.018],[0.398,0.155,0.023],[0.536,0.173,0.016]].entries()) {
    collar(barrel, `hammered_ferrule_${i}`, i % 2 ? trim : brass, 0.18, z, [r, thickness]);
  }
  round(barrel, 'recessed_nozzle', dark, [0,0.18,0.446], 0.111, 0.024);
  round(barrel, 'orange_furnace_glass', hot, [0,0.18,0.466], 0.078, 0.015, 12);
  round(barrel, 'inner_ember', warm, [0,0.18,0.475], 0.039, 0.006, 12);
  collar(barrel, 'inner_ember_rim', brass, 0.18, 0.491, [0.101, 0.009]);
  for (let i = 0; i < 7; i++) {
    const theta = i / 7 * Math.PI * 2;
    const x = 0.165 * Math.sin(theta);
    const y = 0.18 + 0.165 * Math.cos(theta);
    round(barrel, `nozzle_rivet_${i}`, trim, [x, y, 0.552], 0.012, 0.018, 8);
  }

  const hardware = part(kiln, 'forged_hardware');
  box(hardware, 'square_forge_receiver', iron, [0.245,0.225,0.325], [0,0.183,-0.23]);
  box(hardware, 'central_top_bridge', trim, [0.14,0.036,0.33], [0,0.317,-0.13]);
  for (const side of [-1, 1]) {
    box(hardware, `slow_heat_window_${side}`, hot, [0.014,0.077,0.205], [side * 0.139,0.187,-0.244]);
    for (let i = 0; i < 5; i++) {
      const shutter = box(hardware,`copper_vent_guard_${side}_${i}`,brass,
        [0.034,0.094,0.021],[side * 0.147,0.185,-0.33 + i * 0.045]);
      shutter.rotation.x = 0.22;
    }
    cable(hardware, `decorative_forge_loop_${side}`, brass, [
      [side*0.1,0.30,-0.425],[side*0.178,0.332,-0.338],[side*0.206,0.263,-0.203],
      [side*0.175,0.207,0.03],[side*0.112,0.20,0.26],
    ], 0.014);
  }

  const grip = part(kiln, 'wood_grip');
  const gripGeo = sectionGeometry(20, 20, (u, t) => {
    const angle = Math.PI * 2 * u;
    return new Vector3(-Math.sin(angle) * (0.051 + t * 0.012), 0.118 - 0.235 * t,
      -0.018 - 0.09 * t + Math.cos(angle) * (0.059 + 0.012 * Math.sin(t * Math.PI)));
  });
  add(grip, 'bound_leather_handle', gripGeo, leather);
  for (let i = 0; i < 5; i++) {
    const y = 0.062 - i * 0.036;
    const binding = add(grip, `grip_wrapping_${i}`, new TorusGeometry(0.062,0.0071,7,24),i % 2 ? dark : brass);
    binding.rotation.x = Math.PI / 2;
    binding.position.set(0,y,-0.04 - i * 0.0138);
    binding.scale.x = 0.91;
  }
  const counterweight = add(grip, 'hammered_grip_cap', new SphereGeometry(1,16,10), iron);
  counterweight.position.set(0,-0.115,-0.107);
  counterweight.scale.set(0.081,0.031,0.080);
  box(grip, 'reinforced_foregrip', leather, [0.164,0.071,0.214], [0,0.052,0.235]);
  part(kiln, 'grip_anchor');
  part(kiln, 'support_grip').position.set(0,0.036,0.228);
  part(kiln, 'projectile_origin').position.set(0,0.18,0.595);
  if (mergeForExport) batch(kiln);
  return kiln;
}
