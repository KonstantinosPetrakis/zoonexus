import {
  Box3, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Group, IcosahedronGeometry, MathUtils, Mesh, MeshStandardMaterial, Quaternion,
  Shape, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mobaToMeters } from '../../../../packages/shared/src/config';
import { PURE_ENTITY_DEFINITIONS } from '../../../../packages/shared/src/entities/registry';

export type Point = readonly [number, number, number];
type Outline = readonly (readonly [number, number])[];
type Finish = 'matte' | 'leather' | 'metal' | 'gloss' | 'ember';
type Station = readonly [Point, number, number];
type EntityId = keyof typeof PURE_ENTITY_DEFINITIONS;
export interface DraftOptions { variant?: string; mergeForExport?: boolean }

const finishSettings = {
  matte: { roughness: .88 },
  leather: { roughness: .7 },
  metal: { roughness: .55, metalness: .56 },
  gloss: { roughness: .29 },
  ember: { roughness: .42, emissive: '#ff731c', emissiveIntensity: .38 },
};
const upward = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
const vector = (p: Point) => new Vector3(...p);
export const sides = [-1, 1] as const;
export const sideName = (side: number) => side === 1 ? 'left' : 'right';

export function ellipse(x: number, y: number, z: number, rx: number, rz: number, segments = 16): Point[] {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const angle = 2 * Math.PI * i / segments;
    return [x + rx * Math.sin(angle), y, z + rz * Math.cos(angle)];
  });
}

export class Sculpt {
  readonly root = new Group();
  private readonly origins = new Map<Group, Vector3>([[this.root, new Vector3()]]);
  private readonly materials = new Map<Finish, MeshStandardMaterial>();

  constructor(private readonly id: EntityId) {
    this.root.name = id;
  }

  joint(parent: Group, name: string, pivot: Point): Group {
    const group = new Group();
    group.name = name;
    const origin = vector(pivot);
    group.position.copy(origin).sub(this.origins.get(parent)!);
    this.origins.set(group, origin);
    parent.add(group);
    return group;
  }

  private surface(parent: Group, name: string, geometry: BufferGeometry, tint: string,
    finish: Finish, accent?: string): void {
    const position = geometry.getAttribute('position');
    const weight = geometry.getAttribute('tone');
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    const base = new Color(tint);
    const tip = new Color(accent ?? tint);
    const color = new Color();
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const h = (position.getY(i) - min.y) / Math.max(.001, max.y - min.y);
      const gradient = weight ? weight.getX(i) : h;
      const tone = MathUtils.smoothstep(gradient, .48, .96);
      const variation = Math.sin(position.getX(i) * 77 + position.getZ(i) * 38 + position.getY(i) * 29);
      color.copy(base).lerp(tip, accent ? tone : 0).multiplyScalar(.82 + .18 * h + .026 * variation);
      color.toArray(colors, i * 3);
    }
    geometry.deleteAttribute('tone');
    geometry.deleteAttribute('uv');
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const pivot = this.origins.get(parent)!;
    geometry.translate(-pivot.x, -pivot.y, -pivot.z);
    let material = this.materials.get(finish);
    if (!material) {
      material = new MeshStandardMaterial({ name: finish, vertexColors: true, ...finishSettings[finish] });
      this.materials.set(finish, material);
    }
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
  }

  mass(parent: Group, name: string, point: Point, radius: Point, tint: string, options: {
    finish?: Finish; rotation?: Point; accent?: string; facets?: boolean; segments?: number; floor?: number;
  } = {}): void {
    const segments = options.segments ?? 12;
    const geometry = options.facets
      ? new IcosahedronGeometry(1, 1)
      : new SphereGeometry(1, segments, Math.max(4, Math.round(segments * .61)));
    geometry.scale(...radius);
    if (options.facets) geometry.computeVertexNormals();
    const [rx, ry, rz] = options.rotation ?? [0, 0, 0];
    geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(...point);
    if (options.floor !== undefined) {
      const positions = geometry.getAttribute('position');
      for (let i = 0; i < positions.count; i++) positions.setY(i, Math.max(options.floor, positions.getY(i)));
      geometry.computeVertexNormals();
    }
    this.surface(parent, name, geometry, tint, options.finish ?? 'matte', options.accent);
  }

  sweep(parent: Group, name: string, stations: readonly Station[], tint: string, options: {
    finish?: Finish; accent?: string; segments?: number; samples?: number; across?: Point;
  } = {}): void {
    const curve = new CatmullRomCurve3(stations.map(([point]) => vector(point)), false, 'centripetal');
    const segments = options.segments ?? 8;
    const samples = options.samples ?? (stations.length - 1) * 2;
    const reference = vector(options.across ?? [0, 0, 1]);
    const along = new Vector3();
    const across = new Vector3();
    const out = new Vector3();
    const position = [];
    const indices = [];
    const tones = [];
    for (let row = 0; row <= samples; row++) {
      const t = row / samples;
      const station = t * (stations.length - 1);
      const low = Math.min(stations.length - 2, Math.floor(station));
      const [, a, b] = stations[low];
      const [, nextA, nextB] = stations[low + 1];
      const width = Math.max(.00015, MathUtils.lerp(a, nextA, station - low));
      const depth = Math.max(.00015, MathUtils.lerp(b, nextB, station - low));
      const center = curve.getPoint(t);
      curve.getTangent(t, along);
      const fallback = Math.abs(along.y) > .7 ? forward : upward;
      const normal = Math.abs(along.dot(reference)) > .985 ? fallback : reference;
      across.crossVectors(normal, along).normalize();
      out.crossVectors(along, across);
      for (let i = 0; i < segments; i++) {
        const phase = i * 2 * Math.PI / segments;
        const u = width * Math.cos(phase);
        const v = depth * Math.sin(phase);
        position.push(center.x + u * across.x + v * out.x,
          center.y + u * across.y + v * out.y, center.z + u * across.z + v * out.z);
        tones.push(t);
        if (row === samples) continue;
        const current = row * segments + i;
        const next = row * segments + (i + 1) % segments;
        indices.push(current, next, current + segments, next, next + segments, current + segments);
      }
    }
    for (let i = 1; i < segments - 1; i++) {
      const end = samples * segments;
      indices.push(0, i + 1, i, end, end + i, end + i + 1);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setAttribute('tone', new Float32BufferAttribute(tones, 1));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    this.surface(parent, name, geometry, tint, options.finish ?? 'matte', options.accent);
  }

  cord(parent: Group, name: string, path: readonly Point[], radius: number, tint: string,
    finish: Finish = 'matte', segments = 6): void {
    const stations = path.map((point): Station => [point, radius, radius]);
    this.sweep(parent, name, stations, tint, { finish, segments, samples: path.length - 1 });
  }

  panel(parent: Group, name: string, point: Point, outline: Outline, thickness: number, tint: string, options: {
    bevel?: number; finish?: Finish; rotation?: Point; accent?: string;
  } = {}): void {
    const shape = new Shape();
    const [[x, y], ...rest] = outline;
    shape.moveTo(x, y);
    for (const [px, py] of rest) shape.lineTo(px, py);
    shape.closePath();
    const bevel = options.bevel ?? .003;
    const geometry = new ExtrudeGeometry(shape, {
      depth: thickness, curveSegments: 4, bevelEnabled: bevel > 0,
      bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
    });
    const [rx, ry, rz] = options.rotation ?? [0, 0, 0];
    geometry.translate(0, 0, -thickness / 2).rotateX(rx).rotateY(ry).rotateZ(rz).translate(...point);
    this.surface(parent, name, geometry, tint, options.finish ?? 'matte', options.accent);
  }

  bar(parent: Group, name: string, start: Point, end: Point, startRadius: number, endRadius: number,
    tint: string, finish: Finish = 'matte', segments = 8): void {
    const direction = vector(end).sub(vector(start));
    const geometry = new CylinderGeometry(endRadius, startRadius, direction.length(), segments);
    geometry.applyQuaternion(new Quaternion().setFromUnitVectors(upward, direction.clone().normalize()));
    const center = vector(start).addScaledVector(direction, .5);
    geometry.translate(center.x, center.y, center.z);
    this.surface(parent, name, geometry, tint, finish);
  }

  ring(parent: Group, name: string, point: Point, radius: number, tube: number, tint: string,
    rotation: Point = [0, 0, 0], finish: Finish = 'metal'): void {
    const geometry = new TorusGeometry(radius, tube, 6, 16);
    geometry.rotateX(rotation[0]).rotateY(rotation[1]).rotateZ(rotation[2]).translate(...point);
    this.surface(parent, name, geometry, tint, finish);
  }

  leaf(parent: Group, name: string, from: Point, tip: Point, width: number, thickness: number,
    color: string, highlight: string, bow: Point = [0, 0, 0], across: Point = [0, 0, 1], rounded = false): void {
    const mid = (t: number): Point => [
      MathUtils.lerp(from[0], tip[0], t) + bow[0] * Math.sin(t * Math.PI),
      MathUtils.lerp(from[1], tip[1], t) + bow[1] * Math.sin(t * Math.PI),
      MathUtils.lerp(from[2], tip[2], t) + bow[2] * Math.sin(t * Math.PI),
    ];
    const stations: Station[] = [[from, width * .36, thickness * .6], [mid(.33), width, thickness],
      [mid(.70), width * (rounded ? .88 : .66), thickness * .60]];
    if (rounded) stations.push([mid(.93), width * .61, thickness * .38]);
    stations.push([tip, 0, 0]);
    this.sweep(parent, name, stations, color, { segments: 6, samples: 5, accent: highlight, across });
  }

  complete(options: DraftOptions, variant = 'base'): Group {
    if (options.mergeForExport) this.merge();
    const bounds = new Box3().setFromObject(this.root, true);
    const height = mobaToMeters(PURE_ENTITY_DEFINITIONS[this.id].visual.capsuleHeight);
    const scale = height / (bounds.max.y - bounds.min.y);
    this.root.scale.setScalar(scale);
    this.root.position.y = -bounds.min.y * scale;
    this.root.userData.sculptRuntime = { assetId: this.id, variant, forward: '+Z', pose: 'bind-pose draft' };
    return this.root;
  }

  private merge(): void {
    for (const group of this.origins.keys()) {
      const finishes = new Map<MeshStandardMaterial, Mesh[]>();
      for (const child of group.children) {
        if (!(child instanceof Mesh) || !(child.material instanceof MeshStandardMaterial)) continue;
        const meshes = finishes.get(child.material) ?? [];
        meshes.push(child);
        finishes.set(child.material, meshes);
      }
      for (const [material, meshes] of finishes) {
        if (meshes.length < 2) continue;
        const geometries = meshes.map(({ geometry }) => geometry.index ? geometry.toNonIndexed() : geometry);
        const geometry = mergeGeometries(geometries);
        if (!geometry) throw new Error('Character surfaces must share export attributes');
        const merged = new Mesh(geometry, material);
        merged.name = group.name + '_' + material.name;
        group.remove(...meshes).add(merged);
        for (const source of new Set([...geometries, ...meshes.map((mesh) => mesh.geometry)])) source.dispose();
      }
    }
  }
}
