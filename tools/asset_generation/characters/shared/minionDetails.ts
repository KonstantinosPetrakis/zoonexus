import { type BufferGeometry, type Group, Mesh, MeshStandardMaterial } from 'three';
import { ellipse, type Point, type Sculpt, sides } from './sculpt';

export function teamClothMaterial(parent: Group, name: 'team_trim' | 'team_accent', surfaceNames: string[]): void {
  const surfaces = parent.children.filter((child): child is Mesh<BufferGeometry, MeshStandardMaterial> =>
    child instanceof Mesh && child.material instanceof MeshStandardMaterial && surfaceNames.includes(child.name));
  const first = surfaces[0];
  if (!first) throw new Error('Missing minion cloth surfaces for ' + name);
  const material = first.material.clone();
  material.name = name;

  // Factor the Blue base color out of COLOR_0 while retaining the authored shading and gradients.
  const colors = surfaces.map(({ geometry }) => geometry.getAttribute('color'));
  let r = 1e-6, g = 1e-6, b = 1e-6;
  for (const color of colors) {
    for (let i = 0; i < color.count; i++) {
      r = Math.max(r, color.getX(i));
      g = Math.max(g, color.getY(i));
      b = Math.max(b, color.getZ(i));
    }
  }
  material.color.setRGB(r, g, b);
  for (const [index, color] of colors.entries()) {
    for (let i = 0; i < color.count; i++) {
      color.setXYZ(i, color.getX(i) / r, color.getY(i) / g, color.getZ(i) / b);
    }
    surfaces[index].material = material;
  }
}

export function eyes(sculpt: Sculpt, head: Group, center: Point, separation: number, width: number,
  height: number, iris: string, browColor: string): void {
  const [cx, y, z] = center;
  for (const side of sides) {
    const x = cx + side * separation;
    const rotation: Point = [0, side * .24, side * .10];
    sculpt.mass(head, 'dark-eye-rim', [x, y, z - .002], [width * 1.13, height * 1.08, .016], '#4b3029', { rotation, segments: 10 });
    sculpt.mass(head, 'eye-white', [x, y, z + .005], [width, height, .016], '#fff2d7', { rotation, finish: 'gloss', segments: 10 });
    sculpt.mass(head, 'iris', [x - side * .004, y - .001, z + .017], [width * .70, height * .80, .008], iris, { finish: 'gloss', segments: 9 });
    sculpt.mass(head, 'pupil', [x - side * .005, y, z + .023], [width * .44, height * .64, .005], '#211516', { finish: 'gloss', segments: 8 });
    sculpt.mass(head, 'eye-glint', [x - .007, y + height * .35, z + .027], [width * .20, width * .20, .003], '#fff6e4', { segments: 7 });
    sculpt.sweep(head, 'brow', [
      [[x - width, y + height * 1.33, z - .005], .008, .004],
      [[x, y + height * 1.56, z - .006], .010, .005],
      [[x + width, y + height * 1.24, z - .014], .003, .003],
    ], browColor, { segments: 6 });
  }
}

export function buckle(sculpt: Sculpt, parent: Group, center: Point, width: number, height: number, tint: string): void {
  const [x, y, z] = center;
  const x0 = x - width / 2;
  const x1 = x + width / 2;
  const y0 = y - height / 2;
  const y1 = y + height / 2;
  const corner = Math.min(width, height) * .15;
  const r = corner * .59;
  sculpt.cord(parent, 'buckle-frame', [[x0, y0 + corner, z], [x0 + corner, y0, z], [x1 - corner, y0, z],
    [x1, y0 + corner, z], [x1, y1 - corner, z], [x1 - corner, y1, z], [x0 + corner, y1, z],
    [x0, y1 - corner, z], [x0, y0 + corner, z]], r, tint, 'metal', 5);
  sculpt.bar(parent, 'buckle-pin', [x0, y, z + r * .35], [x + width * .18, y, z + r * .35], r, r * .65, tint, 'metal', 5);
}

export function pouch(sculpt: Sculpt, parent: Group, point: Point, size: number, angle: number): void {
  const [x, y, z] = point;
  sculpt.panel(parent, 'leather-pouch', point, [[-size * .55, size * .6], [size * .47, size * .6],
    [size * .49, -size * .44], [size * .29, -size * .58], [-size * .41, -size * .56]], size * .38, '#754624',
  { finish: 'leather', bevel: size * .12, rotation: [0, 0, angle] });
  sculpt.panel(parent, 'pouch-flap', [x, y + size * .43, z + size * .24], [[-size * .57, size * .18],
    [size * .48, size * .18], [size * .43, -size * .22], [0, -size * .39], [-size * .48, -size * .22]],
  size * .11, '#a36a38', { finish: 'leather', rotation: [0, 0, angle] });
  sculpt.mass(parent, 'brass-stud', [x, y + size * .24, z + size * .33], [size * .11, size * .11, size * .06], '#cea156',
    { finish: 'metal', segments: 8 });
}

export function kerchief(sculpt: Sculpt, parent: Group, y: number, width: number, depth: number,
  drop: number, color: string, trim: string, knot = false): void {
  sculpt.cord(parent, 'scarf-wrap', ellipse(0, y + .008, 0, width * .86, depth, 18), .021, color);
  sculpt.sweep(parent, 'scarf-bib', [
    [[0, y + .015, depth * .65], width * .70, .027],
    [[0, y - drop * .24, depth + .004], width, .037],
    [[0, y - drop * .67, depth + .025], width * .47, .015],
    [[0, y - drop, depth + .025], .002, .002],
  ], color, { accent: trim, segments: 12 });
  if (!knot) return;
  sculpt.mass(parent, 'scarf-knot', [-width * .87, y - .005, -depth * .43], [.044, .029, .031], color);
  sculpt.leaf(parent, 'scarf-knot-upper', [-width * .92, y, -depth * .42], [-width * 1.42, y + .036, -depth * .85], .025, .014, color, trim);
  sculpt.leaf(parent, 'scarf-knot-lower', [-width * .91, y - .007, -depth * .42], [-width * 1.36, y - .044, -depth * .87], .022, .011, color, trim);
}

export function harvestLeaves(sculpt: Sculpt, parent: Group, top: number, width: number, depth: number,
  length: number, rows: number, count: number): void {
  const palette = ['#586328', '#69752d', '#79853a', '#8c8e3f'];
  for (let row = rows - 1; row >= 0; row--) {
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * (i + row * .5) / count;
      const x = Math.sin(angle) * width;
      const z = Math.cos(angle) * depth;
      const y = top - row * length * .62;
      const shade = palette[(i + row * 3) % palette.length];
      sculpt.leaf(parent, 'olive-leaf-plate', [x * .92, y, z * .88], [x * 1.04, y - length, z * 1.22],
        Math.min(width, depth) * 3.6 / count, .011, shade, '#a19a4e', [x * .12, 0, z * .08],
        [Math.sin(angle), 0, Math.cos(angle)]);
    }
  }
}

export function amberBrooch(sculpt: Sculpt, parent: Group, point: Point, size: number): void {
  const [x, y, z] = point;
  sculpt.ring(parent, 'brooch-setting', point, size * .87, size * .17, '#b78032');
  sculpt.mass(parent, 'pumpkin-crystal', [x, y, z + size * .2], [size * .84, size, size * .54], '#efa329',
    { accent: '#ffd175', facets: true, finish: 'gloss' });
  sculpt.cord(parent, 'brooch-midvein', [[x, y - size * .8, z + size * .52], [x, y, z + size * .76],
    [x, y + size * .8, z + size * .52]], size * .09, '#b76b20', 'metal', 5);
}
