import {
  CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Group,
  LatheGeometry, MathUtils, Mesh, MeshStandardMaterial, TubeGeometry, Vector2, Vector3,
} from 'three';
import { sectionGeometry } from '../lily/lily.geometry';

type Point = readonly [number, number, number];
type CarrotOptions = { length: number; radius: number; greenLength: number; radiant?: boolean };
export const kitMaterial = (name: string, color: string, roughness = 0.82) =>
  new MeshStandardMaterial({ name, color, roughness });

const greens = ['#688635', '#82a541', '#416b31'].map((color, i) => {
  const finish = kitMaterial(`carrot_leaf_${i}`, color);
  finish.side = DoubleSide;
  return finish;
});
const vein = kitMaterial('leaf_midrib', '#a8b34f');
const wood = kitMaterial('straight_grain_wood', '#795033');
const hide = kitMaterial('brown_binding', '#593625');
const copper = kitMaterial('copper_ferrules', '#b57c3e', 0.55);
copper.metalness = 0.36;

export function kitPart(parent: Group, name: string) {
  const group = new Group();
  group.name = name;
  parent.add(group);
  return group;
}

export function cord(parent: Group, name: string, points: readonly Point[], radius: number, finish: MeshStandardMaterial) {
  const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const result = new Mesh(new TubeGeometry(curve, Math.max(4, points.length * 3), radius, 6), finish);
  result.name = name;
  parent.add(result);
  return result;
}

export function leafBlade(parent: Group, name: string, points: [Point, Point, Point], width: number, index: number) {
  const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const up = new Vector3(0, 0, 1);
  const geometry = sectionGeometry(12, 8, (u, t) => {
    const tangent = path.getTangent(t);
    const axis = new Vector3().crossVectors(tangent, up).normalize();
    const taper = Math.sin(t * Math.PI) ** 0.78;
    const serration = 0.92 + 0.08 * Math.cos(t * Math.PI * 12);
    return path.getPoint(t)
      .addScaledVector(axis, (2 * u - 1) * width * taper * serration)
      .addScaledVector(up, width * 0.28 * taper * (1 - (2 * u - 1) ** 2));
  });
  const mesh = new Mesh(geometry, greens[index % greens.length]);
  mesh.name = name;
  parent.add(mesh);
  const ribs = Array.from({ length: 5 }, (_, i): Point => {
    const t = i / 5;
    const { x, y, z } = path.getPoint(t);
    return [x, y, z + width * (0.28 * Math.sin(t * Math.PI) ** 0.78 + 0.022)];
  });
  cord(parent, `${name}_midrib`, ribs, width * 0.052, vein);
}

const carrotProfile = [
  [-0.5, 0], [-0.455, 0.081], [-0.34, 0.25], [-0.22, 0.43], [-0.07, 0.64],
  [0.09, 0.8], [0.27, 0.99], [0.36, 1], [0.43, 0.83], [0.47, 0.55], [0.481, 0],
];

export function createCarrot({ length, radius, greenLength, radiant = false }: CarrotOptions) {
  const root = new Group();
  root.name = 'carrot';
  const clay = kitMaterial('carrot_root', '#ffffff', 0.79);
  clay.vertexColors = true;
  if (radiant) {
    clay.emissive.set('#f06814');
    clay.emissiveIntensity = 0.34;
  }
  const geometry = new LatheGeometry(
    carrotProfile.map(([y, r]) => new Vector2(r * radius, y * length)), 28,
  );
  const vertices = geometry.getAttribute('position');
  const color: number[] = [];
  const burnt = new Color('#ce571d');
  const orange = new Color(radiant ? '#ffb331' : '#f3922c');
  for (let i = 0; i < vertices.count; i++) {
    const y = vertices.getY(i) / length;
    const a = Math.atan2(vertices.getX(i), vertices.getZ(i));
    const facet = 0.86 + 0.13 * Math.cos(a * 5 + y * 4);
    const t = MathUtils.clamp((0.52 + y * 0.48) * facet, 0, 1);
    color.push(...burnt.clone().lerp(orange, t).toArray());
  }
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  const carrot = new Mesh(geometry, clay);
  carrot.name = 'tapered_orange_root';
  root.add(carrot);

  const score = kitMaterial('root_scars', '#bb4d1f');
  for (const [i, slice] of [2, 3, 5, 6, 7].entries()) {
    const [y, r] = carrotProfile[slice];
    const angle = 0.92 + i * 2.45;
    const band = Array.from({ length: 5 }, (_, j): Point => {
      const a = angle + (j - 2) * 0.16;
      const diameter = r * radius * 1.01;
      return [Math.sin(a) * diameter, length * (y - Math.sin(j * Math.PI / 4) * 0.003), Math.cos(a) * diameter];
    });
    cord(root, `skin_groove_${i}`, band, radius * 0.027, score);
  }
  const crown = kitPart(root, 'leaf_crown');
  crown.position.y = length * 0.455;
  for (let i = 0; i < 6; i++) {
    const blade = kitPart(crown, `leaf_${i}`);
    blade.rotation.y = i * 2.4;
    const spread = greenLength * (0.24 + (i % 3) * 0.12);
    const stem = greenLength * (0.72 + (i % 3) * 0.13);
    leafBlade(blade, 'leaflet', [[0, 0, 0], [spread * 0.44, stem * 0.64, 0], [spread, stem, 0.02 * length]],
      greenLength * 0.115, i);
  }
  return root;
}

export function createCarrotArrow(q: boolean) {
  const arrow = new Group();
  arrow.name = q ? 'carrot_shot' : 'carrot_basic_attack';
  const length = q ? 1.18 : 0.39;
  const radius = q ? 0.21 : 0.064;
  const carrot = createCarrot({ length, radius, greenLength: length * 0.22, radiant: q });
  carrot.rotation.x = -Math.PI / 2;
  carrot.position.z = length * 0.13;
  arrow.add(carrot);
  cord(arrow, 'cedar_shaft', [[0, 0, -length * 0.77], [0, 0, -length * 0.47], [0, 0, -length * 0.18]],
    radius * 0.17, wood);
  const feathers = kitPart(arrow, 'leaf_fletching');
  feathers.position.z = -length * 0.76;
  for (let i = 0; i < 3; i++) {
    const leaf = kitPart(feathers, `fletching_${i}`);
    leaf.rotation.set(Math.PI / 2, 0, i * Math.PI * 2 / 3, 'ZXY');
    leafBlade(leaf, 'cut_leaf', [[0, 0, 0], [radius * 0.55, length * 0.05, 0], [0, length * 0.22, 0]],
      radius * 0.44, i);
  }
  cord(arrow, 'nock_binding', [[0, 0, -length * 0.82], [0, 0, -length * 0.795], [0, 0, -length * 0.77]],
    radius * 0.25, hide);
  cord(arrow, 'head_binding', [[0, 0, -length * 0.345], [0, 0, -length * 0.325], [0, 0, -length * 0.30]],
    radius * 0.32, copper);
  return arrow;
}
