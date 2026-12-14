/**
 * Столкновения игрока/существа: окружность в плоскости XZ против клеток-стен
 * и прямоугольников пропов. Движение разбито на подшаги, чтобы не «туннелировать».
 */
import { Grid } from './grid';

export interface AABB2 {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export class Collider {
  constructor(
    private readonly grid: Grid,
    private readonly boxes: AABB2[],
  ) {}

  /** Выталкивает окружность из всех пересекающихся препятствий. Возвращает исправленную позицию. */
  resolve(x: number, z: number, r: number): { x: number; z: number } {
    for (let iter = 0; iter < 3; iter++) {
      const s = this.grid.size;
      const c0x = Math.floor((x - r) / s);
      const c1x = Math.floor((x + r) / s);
      const c0z = Math.floor((z - r) / s);
      const c1z = Math.floor((z + r) / s);
      let moved = false;
      for (let cz = c0z; cz <= c1z; cz++)
        for (let cx = c0x; cx <= c1x; cx++) {
          if (!this.grid.isSolid(cx, cz)) continue;
          const p = pushOut(x, z, r, cx * s, cz * s, (cx + 1) * s, (cz + 1) * s);
          if (p) {
            x = p.x;
            z = p.z;
            moved = true;
          }
        }
      for (const b of this.boxes) {
        const p = pushOut(x, z, r, b.minX, b.minZ, b.maxX, b.maxZ);
        if (p) {
          x = p.x;
          z = p.z;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return { x, z };
  }

  /** Перемещение с подшагами не больше r/2. */
  move(x: number, z: number, dx: number, dz: number, r: number): { x: number; z: number } {
    const len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / (r * 0.5)));
    let px = x;
    let pz = z;
    for (let i = 0; i < steps; i++) {
      const res = this.resolve(px + dx / steps, pz + dz / steps, r);
      px = res.x;
      pz = res.z;
    }
    return { x: px, z: pz };
  }

  overlaps(x: number, z: number, r: number): boolean {
    const res = this.resolve(x, z, r);
    return Math.abs(res.x - x) > 1e-6 || Math.abs(res.z - z) > 1e-6;
  }
}

function pushOut(
  x: number,
  z: number,
  r: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): { x: number; z: number } | null {
  const qx = Math.max(minX, Math.min(x, maxX));
  const qz = Math.max(minZ, Math.min(z, maxZ));
  const dx = x - qx;
  const dz = z - qz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2);
    const k = (r - d) / d;
    return { x: x + dx * k, z: z + dz * k };
  }
  // центр внутри прямоугольника — выталкиваем по кратчайшей оси
  const left = x - minX;
  const right = maxX - x;
  const top = z - minZ;
  const bottom = maxZ - z;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { x: minX - r, z };
  if (m === right) return { x: maxX + r, z };
  if (m === top) return { x, z: minZ - r };
  return { x, z: maxZ + r };
}
