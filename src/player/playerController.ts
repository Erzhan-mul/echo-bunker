/**
 * Игрок от первого лица: обзор (yaw/pitch), ходьба WASD со столкновениями.
 * Поворот камеры не двигает игрока — позиция меняется только от клавиш движения.
 */
import { CONFIG } from '../config';
import type { Collider } from '../level/collision';
import type { Input } from './input';

export interface PlayerSettings {
  sensitivity: number;
}

export class PlayerController {
  x = 0;
  z = 0;
  yaw = 0; // 0 — смотрим на -Z
  pitch = 0;
  vx = 0;
  vz = 0;
  bob = 0;
  private stepAcc = 0;
  /** Вызывается на каждом шаге (для тихого звука шагов игрока). */
  onStep: (() => void) | null = null;

  constructor(private readonly collider: Collider) {}

  reset(x: number, z: number, yaw: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.pitch = 0;
    this.vx = 0;
    this.vz = 0;
    this.bob = 0;
    this.stepAcc = 0;
  }

  update(dt: number, input: Input, settings: PlayerSettings): void {
    const P = CONFIG.player;
    // ---- обзор ----
    const k = CONFIG.input.baseMouseFactor * settings.sensitivity;
    this.yaw -= input.mouseDX * k;
    this.pitch -= input.mouseDY * k;
    const kl = P.keyLookSpeed * dt * Math.max(0.4, settings.sensitivity);
    if (input.down('ArrowLeft')) this.yaw += kl;
    if (input.down('ArrowRight')) this.yaw -= kl;
    if (input.down('ArrowUp')) this.pitch += kl * 0.6;
    if (input.down('ArrowDown')) this.pitch -= kl * 0.6;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch));
    this.yaw = wrapAngle(this.yaw);

    // ---- движение ----
    let fx = 0;
    let fz = 0;
    if (input.down('KeyW')) fz -= 1;
    if (input.down('KeyS')) fz += 1;
    if (input.down('KeyA')) fx -= 1;
    if (input.down('KeyD')) fx += 1;
    const len = Math.hypot(fx, fz);
    let tx = 0;
    let tz = 0;
    if (len > 0) {
      fx /= len;
      fz /= len;
      const c = Math.cos(this.yaw);
      const s = Math.sin(this.yaw);
      // локальные оси → мировые (yaw вокруг Y)
      tx = (fx * c + fz * s) * P.walkSpeed;
      tz = (-fx * s + fz * c) * P.walkSpeed;
    }
    const a = 1 - Math.exp(-P.accel * dt);
    this.vx += (tx - this.vx) * a;
    this.vz += (tz - this.vz) * a;
    if (Math.abs(this.vx) < 1e-3 && tx === 0) this.vx = 0;
    if (Math.abs(this.vz) < 1e-3 && tz === 0) this.vz = 0;

    const before = { x: this.x, z: this.z };
    const res = this.collider.move(this.x, this.z, this.vx * dt, this.vz * dt, P.radius);
    this.x = res.x;
    this.z = res.z;
    const moved = Math.hypot(this.x - before.x, this.z - before.z);
    // если упёрлись в стену — гасим скорость в этом направлении
    if (dt > 0) {
      const realV = moved / dt;
      const sp = Math.hypot(this.vx, this.vz);
      if (sp > realV + 0.5) {
        const f = realV / sp;
        this.vx *= f;
        this.vz *= f;
      }
    }
    this.bob += moved * 3.2;
    this.stepAcc += moved;
    if (this.stepAcc > P.walkSpeed * P.stepInterval) {
      this.stepAcc = 0;
      this.onStep?.();
    }
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Единичный вектор взгляда в плоскости XZ. */
  forward(): { x: number; z: number } {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
  }
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
