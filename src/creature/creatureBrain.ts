/**
 * Поведение существа — чистая логика (без Three.js), её проверяют тесты.
 *
 * Состояния:
 *   dormant     — спит до первого импульса (или пока игрок не зайдёт в техкоридор)
 *   patrol      — обходит замкнутый маршрут по узлам
 *   listen      — услышало шум: замирает и «прислушивается»
 *   investigate — идёт к ПОСЛЕДНЕЙ точке шума (или к месту, где последний раз видело игрока)
 *   search      — недолго ищет на месте, крутит «головой»
 *   return      — возвращается к ближайшему узлу патруля
 *
 * Существо не знает координаты игрока постоянно: только точку шума или прямую
 * видимость на короткой дистанции. Стены перекрывают и видимость, и «чутьё».
 */
import { CONFIG } from '../config';
import type { Collider } from '../level/collision';
import type { Grid, Vec2 } from '../level/grid';
import type { CellRef } from '../level/mapData';

export type CreatureState = 'dormant' | 'patrol' | 'listen' | 'investigate' | 'search' | 'return';

export interface CreatureEvents {
  footstep: boolean;
  caught: boolean;
  /** только что заметило игрока (переход «не видит → видит») */
  spotted: boolean;
  stateChanged: CreatureState | null;
  /** щелчок-«эхолокация» во время поиска */
  searchPing: boolean;
}

export interface CreatureInit {
  start: CellRef;
  yaw: number;
  patrol: CellRef[];
}

export class CreatureBrain {
  x = 0;
  z = 0;
  yaw = 0;
  state: CreatureState = 'dormant';
  speed = 0;
  lastNoise: Vec2 | null = null;
  hunting = false;
  seesPlayer = false;
  path: Vec2[] = [];
  pathI = 0;
  patrolIndex = 0;
  /** время в текущем состоянии */
  stateTime = 0;
  private timer = 0;
  private waiting = false;
  private stepAcc = 0;
  private stuckTime = 0;
  private bestDist = Infinity;
  private searchBaseYaw = 0;
  private pingTimer = 0;
  private repathTimer = 0;
  private readonly C = CONFIG.creature;

  constructor(
    private readonly grid: Grid,
    private readonly collider: Collider,
    private readonly init: CreatureInit,
  ) {
    this.reset();
  }

  reset(): void {
    const c = this.grid.cellCenter(this.init.start);
    this.x = c.x;
    this.z = c.z;
    this.yaw = this.init.yaw;
    this.state = 'dormant';
    this.speed = 0;
    this.lastNoise = null;
    this.hunting = false;
    this.seesPlayer = false;
    this.path = [];
    this.pathI = 0;
    this.patrolIndex = 0;
    this.stateTime = 0;
    this.timer = 0;
    this.waiting = false;
    this.stepAcc = 0;
    this.stuckTime = 0;
    this.bestDist = Infinity;
    this.pingTimer = 0;
    this.repathTimer = 0;
  }

  get cell(): CellRef {
    return this.grid.worldToCell(this.x, this.z);
  }

  /** Пробуждение: начинает патруль с ближайшего узла после короткой паузы. */
  wake(): void {
    if (this.state !== 'dormant') return;
    this.patrolIndex = this.nearestPatrolIndex();
    this.setState('patrol');
    this.waiting = true;
    this.timer = 1.2;
  }

  /**
   * Шум в точке (x,z). Слышимость — по длине пути, а не по прямой.
   * force — услышать независимо от расстояния (первый импульс, «пробуждающий» ответ).
   */
  hearNoise(x: number, z: number, radius: number, force = false): boolean {
    if (this.state === 'dormant' && !force) return false;
    const target = this.grid.nearestFloor(x, z);
    const d = this.grid.pathDistance(this.cell, target);
    if (!force && !(d <= radius)) return false;
    if (!Number.isFinite(d)) return false;
    this.lastNoise = { x, z };
    if (this.state === 'dormant') this.patrolIndex = this.nearestPatrolIndex();
    if (this.state === 'investigate') {
      this.planPath(this.lastNoise);
    } else {
      this.setState('listen');
      this.timer = this.C.listenPause;
    }
    return true;
  }

  update(dt: number, px: number, pz: number): CreatureEvents {
    const ev: CreatureEvents = { footstep: false, caught: false, spotted: false, stateChanged: null, searchPing: false };
    const prevState = this.state;
    this.stateTime += dt;
    if (this.state === 'dormant') return ev;

    // ---- восприятие ----
    const dx = px - this.x;
    const dz = pz - this.z;
    const dist = Math.hypot(dx, dz);
    let sees = false;
    if (dist <= this.C.sightRange) {
      const los = this.clearSight(px, pz);
      if (los) {
        if (dist <= this.C.closeSenseRange) sees = true;
        else {
          const fx = -Math.sin(this.yaw);
          const fz = -Math.cos(this.yaw);
          const cos = (fx * dx + fz * dz) / Math.max(1e-6, dist);
          sees = cos >= Math.cos(((this.C.sightFovDeg / 2) * Math.PI) / 180);
        }
        if (dist <= this.C.catchDistance) ev.caught = true;
      }
    }
    if (sees) {
      if (!this.seesPlayer) ev.spotted = true;
      this.lastNoise = { x: px, z: pz };
      this.repathTimer -= dt;
      if (this.state !== 'investigate' || !this.hunting) {
        this.hunting = true;
        this.setState('investigate');
        this.planPath(this.lastNoise);
      } else if (this.repathTimer <= 0) {
        this.planPath(this.lastNoise);
      }
    }
    this.seesPlayer = sees;

    // ---- состояния ----
    let moveSpeed = 0;
    switch (this.state) {
      case 'patrol': {
        if (this.waiting) {
          this.timer -= dt;
          if (this.timer <= 0) {
            this.waiting = false;
            this.patrolIndex = (this.patrolIndex + 1) % this.init.patrol.length;
            this.planPath(this.grid.cellCenter(this.init.patrol[this.patrolIndex]));
          }
        } else {
          if (this.path.length === 0) this.planPath(this.grid.cellCenter(this.init.patrol[this.patrolIndex]));
          moveSpeed = this.C.patrolSpeed;
          if (this.follow(dt, moveSpeed)) {
            this.waiting = true;
            this.timer = this.C.waypointPause;
          }
        }
        break;
      }
      case 'listen': {
        if (this.lastNoise) this.turnTo(Math.atan2(-(this.lastNoise.x - this.x), -(this.lastNoise.z - this.z)), dt);
        this.timer -= dt;
        if (this.timer <= 0) {
          this.setState('investigate');
          if (this.lastNoise) this.planPath(this.lastNoise);
        }
        break;
      }
      case 'investigate': {
        moveSpeed = this.hunting ? this.C.huntSpeed : this.C.investigateSpeed;
        if (!this.lastNoise || this.follow(dt, moveSpeed)) {
          this.hunting = false;
          this.setState('search');
          this.timer = this.C.searchTime;
          this.searchBaseYaw = this.yaw;
          this.pingTimer = 0.6;
        }
        break;
      }
      case 'search': {
        this.timer -= dt;
        const t = this.C.searchTime - this.timer;
        this.yaw = this.searchBaseYaw + Math.sin(t * 1.25) * 1.5;
        this.pingTimer -= dt;
        if (this.pingTimer <= 0) {
          this.pingTimer = 2.0;
          ev.searchPing = true;
        }
        if (this.timer <= 0) {
          this.setState('return');
          this.patrolIndex = this.nearestPatrolIndex();
          this.planPath(this.grid.cellCenter(this.init.patrol[this.patrolIndex]));
        }
        break;
      }
      case 'return': {
        moveSpeed = this.C.patrolSpeed * 1.15;
        if (this.follow(dt, moveSpeed)) {
          this.setState('patrol');
          this.waiting = true;
          this.timer = this.C.waypointPause;
        }
        break;
      }
    }

    // ---- шаги ----
    this.stepAcc += this.speed * dt;
    if (this.stepAcc >= this.C.stepLength) {
      this.stepAcc -= this.C.stepLength;
      ev.footstep = true;
    }
    if (this.state !== prevState) ev.stateChanged = this.state;
    return ev;
  }

  private setState(s: CreatureState): void {
    if (this.state !== s) this.stateTime = 0;
    this.state = s;
    this.path = [];
    this.pathI = 0;
    this.speed = 0;
  }

  /** Строит путь по клеткам и укорачивает его там, где проход прямой и свободный. */
  planPath(target: Vec2): void {
    this.repathTimer = 0.35;
    const from = this.cell;
    const to = this.grid.nearestFloor(target.x, target.z);
    const cells = this.grid.findPath(from, to);
    this.path = [];
    this.pathI = 0;
    this.stuckTime = 0;
    this.bestDist = Infinity;
    if (!cells) return;
    for (const c of cells) this.path.push(this.grid.cellCenter(c));
    // последний узел — сама точка цели, если она в той же клетке пола
    const tc = this.grid.worldToCell(target.x, target.z);
    if (tc.x === to.x && tc.z === to.z) this.path[this.path.length - 1] = { x: target.x, z: target.z };
  }

  /** Двигается по пути. Возвращает true, когда дошло до конца. */
  private follow(dt: number, speed: number): boolean {
    if (this.pathI >= this.path.length) {
      this.speed = 0;
      return true;
    }
    // срезаем узлы, к которым есть свободный прямой проход (с запасом на радиус)
    while (this.pathI + 1 < this.path.length && this.clearLine(this.path[this.pathI + 1])) this.pathI++;
    const t = this.path[this.pathI];
    const dx = t.x - this.x;
    const dz = t.z - this.z;
    const d = Math.hypot(dx, dz);
    const last = this.pathI === this.path.length - 1;
    const arriveR = last ? 0.25 : 0.35;
    if (d < arriveR) {
      this.pathI++;
      this.stuckTime = 0;
      this.bestDist = Infinity;
      if (this.pathI >= this.path.length) {
        this.speed = 0;
        return true;
      }
      return false;
    }
    const step = Math.min(d, speed * dt);
    const res = this.collider.move(this.x, this.z, (dx / d) * step, (dz / d) * step, this.C.radius);
    const moved = Math.hypot(res.x - this.x, res.z - this.z);
    this.x = res.x;
    this.z = res.z;
    this.speed = dt > 0 ? moved / dt : 0;
    this.turnTo(Math.atan2(-dx, -dz), dt);
    // защита от застревания на углах/пропах
    if (d < this.bestDist - 0.05) {
      this.bestDist = d;
      this.stuckTime = 0;
    } else {
      this.stuckTime += dt;
      if (this.stuckTime > 1.2) {
        this.stuckTime = 0;
        this.bestDist = Infinity;
        this.pathI++;
        if (this.pathI >= this.path.length) return true;
      }
    }
    return false;
  }

  /**
   * «Толстая» линия взгляда: центр и два параллельных луча ±18 см.
   * Луч, скользящий по самому углу стены, не считается видимостью —
   * иначе игрок, честно спрятавшийся за поворотом, иногда был бы «виден».
   */
  private clearSight(px: number, pz: number): boolean {
    const dx = px - this.x;
    const dz = pz - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) return true;
    const ox = (-dz / d) * 0.18;
    const oz = (dx / d) * 0.18;
    const g = this.grid;
    return (
      g.lineOfSight(this.x, this.z, px, pz) &&
      g.lineOfSight(this.x + ox, this.z + oz, px + ox, pz + oz) &&
      g.lineOfSight(this.x - ox, this.z - oz, px - ox, pz - oz)
    );
  }

  private clearLine(p: Vec2): boolean {
    const dx = p.x - this.x;
    const dz = p.z - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) return true;
    const ox = (-dz / d) * (this.C.radius + 0.12);
    const oz = (dx / d) * (this.C.radius + 0.12);
    const g = this.grid;
    return (
      g.lineOfSight(this.x, this.z, p.x, p.z) &&
      g.lineOfSight(this.x + ox, this.z + oz, p.x + ox, p.z + oz) &&
      g.lineOfSight(this.x - ox, this.z - oz, p.x - ox, p.z - oz)
    );
  }

  private turnTo(target: number, dt: number): void {
    let diff = target - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const m = this.C.turnSpeed * dt;
    this.yaw += Math.max(-m, Math.min(m, diff));
  }

  nearestPatrolIndex(): number {
    const dist = this.grid.pathDistances(this.cell);
    let best = 0;
    let bd = Infinity;
    this.init.patrol.forEach((p, i) => {
      const d = dist[p.z * this.grid.w + p.x];
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }
}
