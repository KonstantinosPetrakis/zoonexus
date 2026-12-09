import * as THREE from 'three';

export type Face = [number, number, number];
export type Cut = 'eyes' | 'mouth';

export function geometryFrom(
  position: number[],
  uv: number[],
  color: number[],
  normal?: number[]
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  if (normal) geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  else geo.computeVertexNormals();
  return geo;
}

export function carvedInset(outline: THREE.Vector3[], faces: Face[], emerald: boolean, eye: boolean) {
  const edges = new Map<string, [number, number]>();
  for (const [a, b, c] of faces) {
    for (const [x, y] of [
      [a, b],
      [b, c],
      [c, a],
    ] as [number, number][]) {
      const key = `${Math.min(x, y)}-${Math.max(x, y)}`;
      if (edges.has(key)) edges.delete(key);
      else edges.set(key, [x, y]);
    }
  }
  const front = eye ? 0.108 : 0.125;
  const rind: number[] = [];
  const wallUv: number[] = [];
  const wallColor: number[] = [];
  const panel: number[] = [];
  const panelUv: number[] = [];
  const panelColor: number[] = [];
  const rimShade = new THREE.Color('#793611');
  const cutShade = new THREE.Color('#4e2110');
  const glowA = new THREE.Color(emerald ? '#13290f' : '#290d05');
  const glowB = new THREE.Color(emerald ? '#83d64f' : '#e9a52b');
  function inset(i: number) {
    const p = outline[i].clone();
    p.z -= front;
    return p;
  }
  function wall(point: THREE.Vector3, tone: THREE.Color) {
    rind.push(...point.toArray());
    wallUv.push(point.x + 0.5, point.y);
    wallColor.push(...tone.toArray());
  }
  for (const [a, b] of edges.values()) {
    wall(outline[a], rimShade);
    wall(outline[b], rimShade);
    wall(inset(b), cutShade);
    wall(outline[a], rimShade);
    wall(inset(b), cutShade);
    wall(inset(a), cutShade);
  }
  const lowest = Math.min(...faces.flat().map((i) => outline[i].y));
  for (const triangle of faces) {
    for (const i of triangle) {
      const point = inset(i);
      const warmth = 1 - THREE.MathUtils.clamp((point.y - lowest) / 0.15, 0, 1);
      panel.push(...point.toArray());
      panelUv.push(point.x + 0.5, point.y);
      panelColor.push(...glowA.clone().lerp(glowB, 0.025 + warmth ** 2.5 * 0.9).toArray());
    }
  }
  return {
    wall: geometryFrom(rind, wallUv, wallColor),
    panel: geometryFrom(panel, panelUv, panelColor),
  };
}
