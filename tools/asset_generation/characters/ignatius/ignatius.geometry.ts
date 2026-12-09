import {
  BufferGeometry, CatmullRomCurve3, Color, ExtrudeGeometry, Float32BufferAttribute, Group,
  MathUtils, Mesh, MeshStandardMaterial, Shape, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sectionGeometry } from '../shared/sectionGeometry';
import spec from './ignatius.sculpt-spec.json';

export type Point = readonly [number, number, number];
export type Section = readonly [Point, number, number];
export type Band = readonly [number, number, number, number];
export const yGround = spec.proportionGuide.ground;
export const assetScale = spec.proportionGuide.standingHeight / (yGround - spec.proportionGuide.crown);
export const at = ([x, y, z]: Point) => new Vector3(x, yGround - y, z);
export { sectionGeometry };

export const finish = (name: string, tint: string, roughness: number, metalness = 0) =>
  new MeshStandardMaterial({ name, color: tint, roughness, metalness });

export function part(root: Group, name: string) {
  const group = new Group();
  group.name = name;
  root.add(group);
  return group;
}

export function add(root: Group, name: string, geo: BufferGeometry, material: MeshStandardMaterial) {
  const object = new Mesh(geo, material);
  object.name = name;
  root.add(object);
  return object;
}

export function ellipsoid(root: Group, name: string, mat: MeshStandardMaterial, p: Point, size: Point) {
  const object = add(root, name, new SphereGeometry(1, 12, 8), mat);
  object.position.copy(at(p));
  object.scale.set(...size);
  return object;
}

export function bandAt(rows: readonly Band[], t: number) {
  const s = t * (rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(s));
  return rows[i].map((value, j) => MathUtils.lerp(value, rows[i + 1][j], s - i));
}

const forward = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);

export function sweep(rows: readonly Section[], options: { sides?: number; segments?: number; flank?: Vector3; folds?: number } = {}) {
  const path = new CatmullRomCurve3(rows.map(([point]) => at(point)));
  const segments = options.segments ?? Math.max(8, rows.length * 3);
  const frames = Array.from({ length: segments + 1 }, (_, step) => {
    const t = step / segments;
    const p = t * (rows.length - 1);
    const i = Math.min(Math.floor(p), rows.length - 2);
    const tangent = path.getTangent(t);
    const hint = options.flank ?? (Math.abs(tangent.z) > 0.96 ? up : forward);
    const across = new Vector3().crossVectors(hint, tangent).normalize();
    return {
      center: path.getPoint(t), across, normal: new Vector3().crossVectors(tangent, across),
      width: MathUtils.lerp(rows[i][1], rows[i + 1][1], p - i),
      depth: MathUtils.lerp(rows[i][2], rows[i + 1][2], p - i),
    };
  });
  return sectionGeometry(segments, options.sides ?? 12, (u, t) => {
    const frame = frames[Math.round(t * segments)];
    const phase = u * Math.PI * 2;
    const ripple = 1 + (options.folds ?? 0) * Math.sin(phase * 7 + t * 9) * Math.sin(t * Math.PI);
    return frame.center.clone()
      .addScaledVector(frame.across, frame.width * Math.cos(phase) * ripple)
      .addScaledVector(frame.normal, frame.depth * Math.sin(phase) * ripple);
  });
}

export function paint(geometry: BufferGeometry, sample: (p: Vector3, u: number, t: number) => Color) {
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const point = new Vector3();
  const colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i);
    colors.push(...sample(point, uv.getX(i), uv.getY(i)).toArray());
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

type PlateOptions = { center: Point; outline: readonly (readonly [number, number])[]; thickness: number; bevel?: number };

export function plate(root: Group, name: string, material: MeshStandardMaterial, { center, outline, thickness, bevel = 2 }: PlateOptions) {
  const shape = new Shape();
  for (const [i, [x, y]] of outline.entries()) {
    if (i === 0) shape.moveTo(x, -y);
    else shape.lineTo(x, -y);
  }
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth: thickness, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 2,
  });
  const object = add(root, name, geo, material);
  object.position.copy(at(center));
  return object;
}

export function batch(root: Group) {
  const buckets = new Map<string, Mesh<BufferGeometry, MeshStandardMaterial>[]>();
  for (const obj of root.children) {
    if (!(obj instanceof Mesh)) continue;
    const { geometry, material } = obj;
    const key = [material.id, Boolean(geometry.index), ...Object.keys(geometry.attributes).sort()].join('/');
    const entries = buckets.get(key) ?? [];
    entries.push(obj);
    buckets.set(key, entries);
  }
  for (const objects of buckets.values()) {
    if (objects.length < 2) continue;
    const geometries = objects.map((obj) => {
      obj.updateMatrix();
      return obj.geometry.clone().applyMatrix4(obj.matrix);
    });
    const result = mergeGeometries(geometries);
    for (const geometry of geometries) geometry.dispose();
    if (!result) continue;
    for (const object of objects) {
      root.remove(object);
      object.geometry.dispose();
    }
    const mat = objects[0].material;
    add(root, `${root.name}_${mat.name}`, result, mat);
  }
  for (const node of root.children) if (node instanceof Group) batch(node);
}
