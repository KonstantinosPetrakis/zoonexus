import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ExtrudeGeometry,
  Group, LatheGeometry, Mesh, MeshStandardMaterial, Shape, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Point = readonly [number, number, number];
export type Profile = ReadonlyArray<readonly [number, number]>;
export interface FactoryOptions {
  variant?: string;
  mergeForExport?: boolean;
}

export function paint(name: string, color: string, roughness = 0.78, metalness = 0, glow = 0) {
  return new MeshStandardMaterial({
    name, color, roughness, metalness, flatShading: true,
    emissive: glow ? new Color(color) : 0, emissiveIntensity: glow,
  });
}

export function node(parent: Group, name: string, position: Point = [0, 0, 0]) {
  const part = new Group();
  part.position.set(...position);
  part.name = name;
  parent.add(part);
  return part;
}

export function mesh(parent: Group, name: string, geometry: BufferGeometry, material: MeshStandardMaterial, position: Point = [0, 0, 0]) {
  const part = new Mesh(geometry, material);
  part.position.set(...position);
  part.name = name;
  parent.add(part);
  return part;
}

export function box(parent: Group, name: string, size: Point, material: MeshStandardMaterial, position: Point) {
  return mesh(parent, name, new BoxGeometry(...size), material, position);
}

export function slab(outline: ReadonlyArray<readonly [number, number]>, depth: number, bevel: number) {
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
  shape.closePath();
  return new ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1,
  }).translate(0, 0, -depth / 2 + bevel);
}

export function bevelBox(width: number, height: number, depth: number, bevel: number) {
  const x = width / 2 - bevel;
  const y = height / 2 - bevel;
  return slab([[-x, -y], [x, -y], [x, y], [-x, y]], depth, bevel);
}

export function lathe(profile: Profile, sides: number, axis: 'y' | 'z' | 'x' = 'y', start = 0, arc = 2 * Math.PI) {
  const geometry = new LatheGeometry(profile.map(([r, height]) => new Vector2(r, height)), sides, start, arc);
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
  return geometry;
}

export function hoop(radius: number, depth: number, width: number, sides: number, axis: 'y' | 'z' | 'x' = 'y') {
  const inner = radius - width;
  const half = depth / 2;
  const bevel = Math.min(half, width) * 0.22;
  return lathe([
    [inner, -half], [radius - bevel, -half], [radius, -half + bevel], [radius, half - bevel],
    [radius - bevel, half], [inner, half], [inner, -half],
  ], sides, axis);
}

export function sweep(points: readonly Point[], radii: readonly number[], sides = 6, segments = 10) {
  const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const frames = curve.computeFrenetFrames(segments, false);
  const vertices: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring <= segments; ring++) {
    const t = ring / segments;
    const p = curve.getPointAt(t);
    const section = t * (radii.length - 1);
    const a = Math.min(Math.floor(section), radii.length - 2);
    const radius = radii[a] + (radii[a + 1] - radii[a]) * (section - a);
    for (let side = 0; side < sides; side++) {
      const angle = side / sides * 2 * Math.PI;
      const position = p.clone()
        .addScaledVector(frames.normals[ring], -radius * Math.cos(angle))
        .addScaledVector(frames.binormals[ring], radius * Math.sin(angle));
      vertices.push(...position.toArray());
      uv.push(side / sides, t);
    }
  }
  for (let ring = 0; ring < segments; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + (side + 1) % sides;
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const end = segments * sides;
  for (let side = 1; side < sides - 1; side++) {
    indices.push(0, side, side + 1, end, end + side + 1, end + side);
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
    .setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    .setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function leaf(length: number, width: number, rise: number) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([
    0, 0, 0, -width / 2, 0, length * 0.38, 0, rise, length * 0.45, width / 2, 0, length * 0.4,
    0, rise * 0.32, length, 0, -rise * 0.5, length * 0.46,
  ]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0.5, 0, 0, 0.4, 0.5, 0.45, 1, 0.4, 0.5, 1, 0.5, 0.45]), 2));
  geometry.setIndex([
    0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3,
    0, 5, 1, 0, 3, 5, 1, 5, 4, 5, 3, 4,
  ]);
  geometry.computeVertexNormals();
  return geometry;
}

export function flightModel(root: Group, size: Point, mergeForExport = false) {
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root, true);
  const center = bounds.getCenter(new Vector3());
  const dimensions = bounds.getSize(new Vector3());
  const scale = new Vector3(size[0] / dimensions.x, size[1] / dimensions.y, size[2] / dimensions.z);
  const result = new Group();
  result.name = root.name;
  if (!mergeForExport) {
    const centered = node(result, 'projectile_geometry');
    centered.scale.copy(scale);
    root.position.copy(center).negate();
    centered.add(root);
    return result;
  }

  const byMaterial = new Map<MeshStandardMaterial, BufferGeometry[]>();
  root.traverse((part) => {
    if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    geometry.applyMatrix4(part.matrixWorld);
    geometry.translate(-center.x, -center.y, -center.z);
    geometry.scale(...scale.toArray());
    const list = byMaterial.get(part.material) ?? [];
    list.push(geometry);
    byMaterial.set(part.material, list);
  });
  for (const [material, parts] of byMaterial) {
    const geometry = mergeGeometries(parts);
    if (!geometry) throw new Error(`Could not combine ${root.name} geometry for ${material.name}`);
    mesh(result, material.name + '_surfaces', geometry, material);
  }
  return result;
}

