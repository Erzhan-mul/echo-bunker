/**
 * Контурные отрезки уровня для эффекта импульса: стыки стен с полом и потолком,
 * шов опалубки и вертикальные углы. Чистые данные, без Three.js.
 */
import type { Grid } from '../level/grid';

export interface EdgeSeg {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  /** точка, из которой проверяется видимость (чуть внутри клетки пола) */
  px: number;
  py: number;
  pz: number;
  weight: number; // яркость: стыки ярче, шов слабее
}

const PIECE = 0.9; // максимальная длина куска, чтобы контур проявлялся обрывками

export function buildEdges(grid: Grid, height: number, seamY = 1.15): EdgeSeg[] {
  const out: EdgeSeg[] = [];
  const s = grid.size;
  const inset = 0.03;
  const addSplit = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    nx: number,
    nz: number,
    weight: number,
  ) => {
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    const n = Math.max(1, Math.ceil(len / PIECE));
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const sx = ax + (bx - ax) * t0 + nx * inset;
      const sy = ay + (by - ay) * t0;
      const sz = az + (bz - az) * t0 + nz * inset;
      const ex = ax + (bx - ax) * t1 + nx * inset;
      const ey = ay + (by - ay) * t1;
      const ez = az + (bz - az) * t1 + nz * inset;
      out.push({
        ax: sx,
        ay: sy,
        az: sz,
        bx: ex,
        by: ey,
        bz: ez,
        px: (sx + ex) / 2 + nx * 0.08,
        py: (sy + ey) / 2,
        pz: (sz + ez) / 2 + nz * 0.08,
        weight,
      });
    }
  };

  for (let z = 0; z < grid.h; z++)
    for (let x = 0; x < grid.w; x++) {
      if (!grid.isFloor(x, z)) continue;
      const x0 = x * s;
      const x1 = x0 + s;
      const z0 = z * s;
      const z1 = z0 + s;
      const faces: [boolean, number, number, number, number, number, number][] = [
        [grid.isSolid(x, z - 1), x0, z0, x1, z0, 0, 1],
        [grid.isSolid(x, z + 1), x0, z1, x1, z1, 0, -1],
        [grid.isSolid(x - 1, z), x0, z0, x0, z1, 1, 0],
        [grid.isSolid(x + 1, z), x1, z0, x1, z1, -1, 0],
      ];
      for (const [solid, ax, az, bx, bz, nx, nz] of faces) {
        if (!solid) continue;
        addSplit(ax, 0.02, az, bx, 0.02, bz, nx, nz, 1.0);
        addSplit(ax, height - 0.02, az, bx, height - 0.02, bz, nx, nz, 0.75);
        addSplit(ax, seamY, az, bx, seamY, bz, nx, nz, 0.55);
      }
    }

  // вертикальные углы: вершины сетки, где сходятся стены и пол не по прямой линии
  for (let vz = 0; vz <= grid.h; vz++)
    for (let vx = 0; vx <= grid.w; vx++) {
      const a = grid.isFloor(vx - 1, vz - 1); // NW
      const b = grid.isFloor(vx, vz - 1); // NE
      const c = grid.isFloor(vx - 1, vz); // SW
      const d = grid.isFloor(vx, vz); // SE
      const count = +a + +b + +c + +d;
      if (count === 0 || count === 4) continue;
      // прямая стена: две соседние клетки пола по одной стороне
      if (count === 2 && ((a && b) || (c && d) || (a && c) || (b && d))) continue;
      // направление внутрь пола — среднее по центрам клеток пола
      let nx = 0;
      let nz = 0;
      if (a) (nx -= 1), (nz -= 1);
      if (b) (nx += 1), (nz -= 1);
      if (c) (nx -= 1), (nz += 1);
      if (d) (nx += 1), (nz += 1);
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      const px = vx * s;
      const pz = vz * s;
      addSplit(px, 0, pz, px, height, pz, nx, nz, 0.9);
    }
  return out;
}
