import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';

export function sectionGeometry(rows: number, columns: number, sample: (u: number, t: number) => Vector3) {
  const vertices: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= columns; col++) {
      const u = col / columns;
      const t = row / rows;
      vertices.push(...sample(u, t).toArray());
      uv.push(u, t);
      if (row === rows || col === columns) continue;
      const a = row * (columns + 1) + col;
      const b = a + columns + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const result = new BufferGeometry();
  result.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  result.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}
