/**
 * Наращивает одну сетку на неподвижном участке скелета. Все сухожилия,
 * костяные гребни и складки участка с общим материалом рисуются за один вызов.
 */
import * as THREE from 'three';

type Knot = [x: number, y: number, z: number, width: number, depth?: number];
export type Point = [x: number, y: number, z: number];
export type Tint = [red: number, green: number, blue: number];

export class Tissue {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];
  private readonly seams: [number, number][] = [];

  /** Полоса из поперечных сечений. У замкнутой полосы шов нужен только для UV. */
  surface(
    rows: Point[][],
    tint: Tint | ((row: number, col: number) => Tint),
    closed = false,
    uvScale = 1,
  ): void {
    const width = rows[0].length;
    const stride = closed ? width + 1 : width;
    for (let row = 0; row < rows.length; row++) {
      const start = this.positions.length / 3;
      if (closed) this.seams.push([start, start + width]);
      for (let col = 0; col < stride; col++) {
        const j = col % width;
        this.positions.push(...rows[row][j]);
        this.colors.push(...(typeof tint === 'function' ? tint(row, j) : tint));
        this.uvs.push(col / (stride - 1), (row / (rows.length - 1)) * uvScale);
        if (row > 0 && col > 0) {
          const i = start + col;
          this.indices.push(i - 1 - stride, i - stride, i - 1, i - stride, i, i - 1);
        }
      }
    }
  }

  /** Переносим плоскость поперечного сечения по изгибу без поворотов вокруг оси. */
  sweep(path: Knot[], sides = 7, tint: Tint = [1, 1, 1]): void {
    const rows: Point[][] = [];
    const axis = new THREE.Vector3(1, 0, 0);
    const other = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    let length = 0;
    for (let i = 0; i < path.length; i++) {
      const prev = path[Math.max(0, i - 1)];
      const next = path[Math.min(path.length - 1, i + 1)];
      const [x, y, z, w, d = w] = path[i];
      length += Math.hypot(x - prev[0], y - prev[1], z - prev[2]);
      tangent.set(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]).normalize();
      if (Math.abs(tangent.dot(axis)) > 0.98) axis.set(0, 0, 1);
      axis.addScaledVector(tangent, -axis.dot(tangent)).normalize();
      other.crossVectors(tangent, axis);
      const row: Point[] = [];
      for (let j = 0; j < sides; j++) {
        const theta = (j / sides) * Math.PI * 2;
        const a = Math.cos(theta) * w;
        const b = Math.sin(theta) * d;
        row.push([x + axis.x * a + other.x * b, y + axis.y * a + other.y * b, z + axis.z * a + other.z * b]);
      }
      rows.push(row);
    }
    this.surface(rows, tint, true, Math.max(0.28, length * 1.8));
  }

  attach(parent: THREE.Object3D, material: THREE.Material): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    const normals = geo.getAttribute('normal');
    const n = new THREE.Vector3();
    const m = new THREE.Vector3();
    for (const [a, b] of this.seams) {
      n.fromBufferAttribute(normals, a).add(m.fromBufferAttribute(normals, b)).normalize();
      normals.setXYZ(a, n.x, n.y, n.z);
      normals.setXYZ(b, n.x, n.y, n.z);
    }
    parent.add(new THREE.Mesh(geo, material));
  }
}
