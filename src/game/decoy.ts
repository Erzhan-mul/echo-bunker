import { CONFIG } from '../config';
import type { LevelWorld } from '../level/world';

/** Гайка звенит при первом ударе. Учитываем даже тонкий край ящика, проверяя
 * весь отрезок полёта между кадрами, а не только конечную точку. */
export class Decoy {
  used = false;
  flying = false;
  x = 0;
  y = 0;
  z = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private hits = 0;

  reset() {
    this.flying = this.used = false;
    this.hits = 0;
  }

  throw(x: number, z: number, yaw: number, pitch: number) {
    if (this.used) return false;
    this.used = this.flying = true;
    this.x = x;
    this.y = CONFIG.player.eyeHeight - .22;
    this.z = z;
    const horizontal = 11 * Math.cos(pitch);
    this.vx = -Math.sin(yaw) * horizontal;
    this.vz = -Math.cos(yaw) * horizontal;
    this.vy = 2.6 + 8 * Math.sin(pitch);
    return true;
  }

  step(world: LevelWorld, dt: number, onImpact: (index: number) => void) {
    while (this.flying && dt > 0) {
      const h = Math.min(1 / 90, dt);
      dt -= h;
      const dx = this.vx * h;
      const dy = (this.vy - 4.905 * h) * h;
      const dz = this.vz * h;
      this.vy -= 9.81 * h;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-8) continue;
      const hit = world.raycast(this.x, this.y, this.z, dx / d, dy / d, dz / d, d);
      if (!hit) {
        this.x += dx;
        this.y += dy;
        this.z += dz;
        continue;
      }
      this.x = hit.x + hit.nx * .025;
      this.y = hit.y + hit.ny * .025;
      this.z = hit.z + hit.nz * .025;
      if (this.hits < 3) onImpact(this.hits);
      this.hits++;
      this.vx *= hit.nx ? -.24 : .34;
      this.vy *= hit.ny ? -.28 : .64;
      this.vz *= hit.nz ? -.24 : .34;
      if ((hit.ny > 0 && Math.abs(this.vy) < .65) || this.hits >= 6) this.flying = false;
    }
  }
}
