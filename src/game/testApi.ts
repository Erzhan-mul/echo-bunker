/**
 * Отладочный API для автоматического прогона (scripts/playtest.mjs).
 * Подключается только при ?test в адресе. Движение идёт через обычный
 * контроллер со столкновениями — API лишь «нажимает клавиши» и читает состояние.
 */
import { CONFIG } from '../config';
import type { Game } from './game';

export function installTestApi(game: Game): void {
  const api = {
    state() {
      const b = game.brain;
      const p = game.player;
      return {
        phase: game.phase,
        runTime: game.runTime,
        player: { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch },
        creature: {
          state: b.state,
          x: b.x,
          z: b.z,
          lastNoise: b.lastNoise,
          hunting: b.hunting,
          sees: b.seesPlayer,
        },
        pulse: { cooldown: game.pulseCooldown, count: game.pulses },
        answered: game.answered,
        decoy: { used: game.decoy.used, flying: game.decoy.flying },
        powered: game.powered,
        focus: game.focus,
        locked: game.input.locked,
        hadLock: game.hadPointerLock,
        fps: game.fps,
        scanActive: game.scan.activeCount(game.runTime),
        traces: game.scan.group.children.filter(m => m.name === 'echo-trace' && m.visible).length,
        threat: game.tension,
      };
    },
    setKey(code: string, down: boolean) {
      if (down) game.input.virtualKeys.add(code);
      else game.input.virtualKeys.delete(code);
    },
    press(code: string) {
      game.input.pressVirtual(code);
    },
    setLook(yaw: number, pitch = 0) {
      game.player.yaw = yaw;
      game.player.pitch = pitch;
    },
    teleport(x: number, z: number, yaw?: number) {
      game.player.x = x;
      game.player.z = z;
      if (yaw !== undefined) game.player.yaw = yaw;
    },
    freezeCreature(on: boolean) {
      game.creatureFrozen = on;
    },
    creatureTeleport(x: number, z: number) {
      game.brain.x = x;
      game.brain.z = z;
      game.brain.path = [];
    },
    /** Игрок стоит на полу и не пересекается ни со стеной, ни с пропом. */
    positionValid() {
      const g = game.world.grid;
      const p = game.player;
      return g.isFloor(Math.floor(p.x / g.size), Math.floor(p.z / g.size)) && !game.world.collider.overlaps(p.x, p.z, CONFIG.player.radius - 0.01);
    },
    cellCenter(x: number, z: number) {
      return game.world.grid.cellCenter({ x, z });
    },
    /** Путь по клеткам от игрока до клетки (для автопилота, который «жмёт W»). */
    pathTo(cx: number, cz: number) {
      const g = game.world.grid;
      const from = g.worldToCell(game.player.x, game.player.z);
      const cells = g.findPath(from, { x: cx, z: cz });
      return cells ? cells.map((c) => g.cellCenter(c)) : null;
    },
    /** Проверка: ни одна точка последнего импульса не лежит за стеной относительно источника. */
    validateLastScan() {
      const e = game.scan.lastEmit;
      if (!e) return null;
      const g = game.world.grid;
      let blocked = 0;
      let insideSolid = 0;
      const n = e.points.length / 3;
      for (let i = 0; i < n; i++) {
        const x = e.points[i * 3];
        const z = e.points[i * 3 + 2];
        // точка на грани стены: отступаем на 5 см к источнику и проверяем прямую видимость
        const dx = e.ox - x;
        const dz = e.oz - z;
        const l = Math.hypot(dx, dz) || 1;
        const qx = x + (dx / l) * 0.05;
        const qz = z + (dz / l) * 0.05;
        if (g.isSolid(Math.floor(qx / g.size), Math.floor(qz / g.size))) insideSolid++;
        else if (!g.lineOfSight(e.ox, e.oz, qx, qz)) blocked++;
      }
      return { total: n, blocked, insideSolid, origin: { x: e.ox, z: e.oz } };
    },
    config: CONFIG,
  };
  (window as unknown as { __echo: typeof api }).__echo = api;
}
