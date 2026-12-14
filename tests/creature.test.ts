import { describe, expect, it } from 'vitest';
import { CreatureBrain } from '../src/creature/creatureBrain';
import { LEVEL } from '../src/level/mapData';
import { LevelWorld } from '../src/level/world';

function setup() {
  const world = new LevelWorld();
  const brain = new CreatureBrain(world.grid, world.collider, {
    start: LEVEL.creatureStart.cell,
    yaw: LEVEL.creatureStart.yaw,
    patrol: LEVEL.patrol,
  });
  return { world, brain };
}

/** Прогон логики с фиксированным шагом; игрок стоит на месте. */
function run(brain: CreatureBrain, seconds: number, px: number, pz: number, dt = 0.05) {
  const log: string[] = [];
  let caught = false;
  let spotted = false;
  for (let t = 0; t < seconds; t += dt) {
    const ev = brain.update(dt, px, pz);
    if (ev.stateChanged) log.push(ev.stateChanged);
    if (ev.caught) caught = true;
    if (ev.spotted) spotted = true;
  }
  return { log, caught, spotted };
}

describe('CreatureBrain', () => {
  it('спит до пробуждения и не слышит обычный шум', () => {
    const { brain } = setup();
    expect(brain.hearNoise(15, 9, 24)).toBe(false);
    run(brain, 5, 15, 13);
    expect(brain.state).toBe('dormant');
  });

  // укрытия за углом от T-развилки: обе стороны стартовой ниши и ниша со шкафчиками у выхода
  it.each([
    [13.07, 12.99],
    [12.4, 13.3],
    [17.0, 12.9],
    [17.6, 13.4],
    [9.1, 7.3],
  ])('идёт к последней точке шума, ищет и возвращается к патрулю, не видя игрока в укрытии (%s, %s)', (hx, hz) => {
    const { brain } = setup();
    brain.wake();
    brain.hearNoise(15, 9.17, Infinity, true);
    const r = run(brain, 60, hx, hz);
    expect(r.spotted).toBe(false);
    expect(r.caught).toBe(false);
    expect(r.log).toContain('investigate');
    expect(r.log).toContain('search');
    expect(r.log).toContain('return');
  });

  it('реагирует на координаты шума, а не на игрока', () => {
    const { brain } = setup();
    brain.wake();
    brain.hearNoise(9, 9, Infinity, true); // шум у западного коридора
    for (let t = 0; t < 40 && brain.state !== 'search'; t += 0.05) brain.update(0.05, 31, 3); // игрок далеко на обходе
    expect(brain.state).toBe('search');
    expect(Math.hypot(brain.x - 9, brain.z - 9)).toBeLessThan(0.6);
  });

  it('стены перекрывают прямое обнаружение', () => {
    const { brain } = setup();
    brain.wake();
    // существо в коротком коридоре, игрок прямо за стеной на обходе (по прямой ~5 м)
    brain.x = 31;
    brain.z = 9;
    brain.yaw = 0; // смотрит на север — на стену
    const r = run(brain, 0.5, 31, 3);
    expect(r.spotted).toBe(false);
  });

  it('замечает игрока в поле зрения на короткой дистанции и ловит стоящего', () => {
    const { brain } = setup();
    brain.wake();
    brain.x = 31;
    brain.z = 9;
    brain.yaw = Math.PI / 2; // смотрит на запад
    const r = run(brain, 6, 27, 9);
    expect(r.spotted).toBe(true);
    expect(r.caught).toBe(true);
  });

  it('патруль обходит весь маршрут, не застревая', () => {
    const { brain } = setup();
    brain.wake();
    const visited = new Set<string>();
    for (let t = 0; t < 120; t += 0.05) {
      brain.update(0.05, 3, 9); // игрок у выхода, далеко
      const c = brain.cell;
      visited.add(`${c.x},${c.z}`);
    }
    for (const p of LEVEL.patrol) expect(visited.has(`${p.x},${p.z}`)).toBe(true);
  });

  it('слышит импульс по длине пути, а не сквозь стену', () => {
    const { brain } = setup();
    brain.wake();
    brain.x = 31;
    brain.z = 3; // обход
    // по прямой до места шума у T-развилки 16.5 м, по пути — 22+ м
    expect(brain.hearNoise(15, 9, 12)).toBe(false);
    expect(brain.hearNoise(15, 9, 40)).toBe(true);
  });
});
