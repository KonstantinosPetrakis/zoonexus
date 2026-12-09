import { CatmullRomCurve3, Color, DoubleSide, Group, MathUtils, Vector3 } from 'three';
import { add, finish, paint, sectionGeometry, type Point } from '../ignatius/ignatius.geometry';

export function forgeGlow(name: string, tint: string, glow: string, intensity = 0.9) {
  const mat = finish(name, tint, 0.72);
  mat.emissive.set(glow);
  mat.emissiveIntensity = intensity;
  return mat;
}

export const blackGlass = finish('basalt_crust', '#2d1c1a', 0.91);
export const coal = forgeGlow('dull_carbon', '#7b201c', '#9d100c', 0.55);
export const amber = forgeGlow('crimson_lava', '#dc2626', '#dc1414', 0.95);
export const pulse = forgeGlow('bright_scarlet_core', '#ff7a3d', '#ff2a08', 1.35);
export const crimsonFlame = forgeGlow('crimson_flame', '#e11d1d', '#d91212', 1.15);
export const scarletCore = forgeGlow('scarlet_core', '#ff8b47', '#ff3300', 1.45);

type RibbonOptions = {
  points: readonly Point[];
  radius: number;
  flatten?: number;
  fixedNormal?: Vector3;
};

export function heatTongue(parent: Group, name: string, mat: typeof amber, options: RibbonOptions) {
  const { points, radius, flatten = 0.72, fixedNormal } = options;
  const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  const geometry = sectionGeometry(20, 10, (u, t) => {
    const tangent = path.getTangent(t);
    const worldUp = new Vector3(0, 1, 0);
    const worldRight = new Vector3(1, 0, 0);
    const hint = fixedNormal ?? (Math.abs(tangent.y) > 0.93 ? worldRight : worldUp);
    const right = new Vector3().crossVectors(hint, tangent).normalize();
    const normal = new Vector3().crossVectors(tangent, right);
    const a = u * Math.PI * 2;
    const taper = Math.max(0.012, (0.22 + 1.7 * Math.sin(t * Math.PI) ** 0.58) * (1 - 0.9 * t));
    const uneven = 1 + 0.13 * Math.cos(a * 3 - t * 11);
    return path.getPoint(t)
      .addScaledVector(right, Math.cos(a) * radius * taper * uneven)
      .addScaledVector(normal, Math.sin(a) * radius * taper * uneven * flatten);
  });
  return add(parent, name, geometry, mat);
}

export function lavaBand(root: Group, name: string, options: {
  outer: number; width: number; height: number; wave: number; twist: number; phase?: number;
}) {
  const { outer, width, height, wave, twist, phase = 0 } = options;
  const geom = sectionGeometry(12, 96, (u, t) => {
    const a = u * Math.PI * 2;
    const layer = 0.62 + 0.38 * Math.sin(a * wave + t * twist + phase);
    const r = outer + width * (t - 1) + 0.024 * Math.sin(a * 13 + phase);
    return new Vector3(-Math.sin(a) * r, height * Math.sin(t * Math.PI) * layer,
      Math.cos(a) * r);
  });
  const molten = forgeGlow(`${name}_lava`, '#ffffff', '#b91c1c', 0.78);
  molten.vertexColors = true;
  molten.side = DoubleSide;
  const cooled = new Color('#3b0a0a');
  const warm = new Color('#dc2626');
  const hot = new Color('#ff5a26');
  paint(geom, (_point, u, t) => {
    const streak = MathUtils.smoothstep(Math.sin(u * 140 + t * (7 + twist) + phase), 0.23, 0.87);
    const rim = MathUtils.smoothstep(Math.sin(t * Math.PI), 0.48, 0.94);
    return cooled.clone().lerp(warm, rim).lerp(hot, streak * rim * 0.84);
  });
  return add(root, name, geom, molten);
}
