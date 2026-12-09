import {
  BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Group,
  Mesh, MeshStandardMaterial, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sectionGeometry } from '../shared/sectionGeometry';
import spec from './lily.sculpt-spec.json';

export { sectionGeometry };

export type Point = readonly [x: number, y: number, z: number];
export type Section = readonly [point: Point, width: number, depth: number];
type SurfaceSample = { point: Vector3; u: number; t: number; index: number };
type SweepOptions = {
  segments?: number;
  sides?: number;
  ripple?: number;
  forward?: Vector3;
  shape?: (depth: number, angle: number, t: number) => number;
  color?: (angle: number, t: number) => Color;
};

const forward = new Vector3(0, 0, 1);
export const at = ([x, y, z]: Point) => new Vector3(x, spec.proportionGuide.ground - y, z);

export function material(name: string, value: string, roughness: number, metalness = 0) {
  return new MeshStandardMaterial({ name, color: value, roughness, metalness });
}

export function mesh(parent: Group, name: string, geometry: BufferGeometry, finish: MeshStandardMaterial) {
  const object = new Mesh(geometry, finish);
  object.name = name;
  parent.add(object);
  return object;
}

function radii(sections: readonly Section[], t: number) {
  const position = t * (sections.length - 1);
  const index = Math.min(Math.floor(position), sections.length - 2);
  const weight = position - index;
  const [, width, depth] = sections[index];
  const [, nextWidth, nextDepth] = sections[index + 1];
  return [width + (nextWidth - width) * weight, depth + (nextDepth - depth) * weight];
}

export function sweep(sections: readonly Section[], options: SweepOptions = {}) {
  const segments = options.segments ?? Math.max(9, sections.length * 3);
  const sides = options.sides ?? 12;
  const path = new CatmullRomCurve3(sections.map(([point]) => at(point)));
  const axes = Array.from({ length: segments + 1 }, (_, row) => {
    const t = row / segments;
    const tangent = path.getTangent(t);
    const across = new Vector3().crossVectors(options.forward ?? forward, tangent).normalize();
    const depthAxis = new Vector3().crossVectors(tangent, across);
    return { center: path.getPoint(t), across, depthAxis, radii: radii(sections, t) };
  });
  const geo = sectionGeometry(segments, sides, (u, t) => {
    const { center, across, depthAxis, radii: [width, depth] } = axes[Math.round(t * segments)];
    const angle = u * Math.PI * 2;
    const fold = 1 + (options.ripple ?? 0) * Math.cos(angle * 7 + t * 9) * Math.sin(t * Math.PI);
    const raisedDepth = options.shape?.(Math.sin(angle) * depth, angle, t) ?? Math.sin(angle) * depth;
    return center.clone()
      .addScaledVector(across, Math.cos(angle) * width * fold)
      .addScaledVector(depthAxis, raisedDepth * fold);
  });
  if (options.color) {
    const color: number[] = [];
    forEachSurfaceSample(geo, ({ u, t }) => color.push(...options.color!(u * Math.PI * 2, t).toArray()));
    geo.setAttribute('color', new Float32BufferAttribute(color, 3));
  }
  return geo;
}

export function forEachSurfaceSample(geo: BufferGeometry, visit: (sample: SurfaceSample) => void) {
  const positions = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let index = 0; index < positions.count; index++) {
    visit({
      point: new Vector3().fromBufferAttribute(positions, index),
      u: uv.getX(index),
      t: uv.getY(index),
      index,
    });
  }
}

export function ellipsoid(parent: Group, name: string, finish: MeshStandardMaterial, point: Point, scale: Point) {
  const object = mesh(parent, name, new SphereGeometry(1, 12, 8), finish);
  object.position.copy(at(point));
  object.scale.set(...scale);
  return object;
}

export function line(parent: Group, name: string, finish: MeshStandardMaterial, points: readonly Point[], radius: number) {
  const curve = new CatmullRomCurve3(points.map(at));
  const segments = Math.min(96, Math.max(6, points.length * 2));
  return mesh(parent, name, sectionGeometry(segments, 6, (u, t) => {
    const tangent = curve.getTangent(t);
    const reference = Math.abs(tangent.z) > 0.94 ? new Vector3(0, 1, 0) : forward;
    const across = new Vector3().crossVectors(reference, tangent).normalize();
    const normal = new Vector3().crossVectors(tangent, across);
    const angle = u * Math.PI * 2;
    return curve.getPoint(t)
      .addScaledVector(across, radius * Math.cos(angle))
      .addScaledVector(normal, radius * Math.sin(angle));
  }), finish);
}

export function part(root: Group, name: string) {
  const group = new Group();
  group.name = name;
  root.add(group);
  return group;
}

export function consolidate(group: Group) {
  group.updateMatrixWorld(true);
  const batches = new Map<MeshStandardMaterial, Mesh<BufferGeometry, MeshStandardMaterial>[]>();
  for (const object of group.children) {
    if (!(object instanceof Mesh)) continue;
    const entry = batches.get(object.material) ?? [];
    entry.push(object);
    batches.set(object.material, entry);
  }
  for (const [finish, objects] of batches) {
    if (objects.length < 2) continue;
    const geometries = objects.map((object) => object.geometry.clone().applyMatrix4(object.matrix));
    const merged = mergeGeometries(geometries);
    geometries.forEach((geometry) => geometry.dispose());
    if (!merged) continue;
    for (const object of objects) {
      object.geometry.dispose();
      group.remove(object);
    }
    mesh(group, `${group.name}_${finish.name}`, merged, finish);
  }
}
