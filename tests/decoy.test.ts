import { describe, expect, it } from 'vitest';
import { Decoy } from '../src/game/decoy';
import { LevelWorld } from '../src/level/world';

const world = new LevelWorld();

function simulate(x: number, z: number, yaw: number, pitch = 0, dt = .05) {
  const d = new Decoy();
  d.throw(x, z, yaw, pitch);
  const hits: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < 600 && d.flying; i++) {
    d.step(world, dt, () => hits.push({ x: d.x, y: d.y, z: d.z }));
  }
  expect(d.flying).toBe(false);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits.length).toBeLessThanOrEqual(3);
  return hits[0];
}

describe('Звон гайки', () => {
  it('до повторного старта доступен только один бросок', () => {
    const d = new Decoy();
    expect(d.throw(15, 9, 0, 0)).toBe(true);
    d.step(world, 0, () => { throw new Error('Время остановлено'); });
    expect(d.z).toBe(9);
    expect(d.throw(23, 9, 1, 0)).toBe(false);
    d.reset();
    expect(d.used || d.flying).toBe(false);
    expect(d.throw(23, 9, 1, 0)).toBe(true);
  });

  it('летит по дуге, точка звона не зависит от FPS', () => {
    const a = simulate(23, 9, -Math.PI / 2);
    const b = simulate(23, 9, -Math.PI / 2, 0, 1 / 144);
    expect(a.x).toBeGreaterThan(32);
    expect(a.x).toBeLessThan(33);
    expect(a.x).toBeCloseTo(b.x, 2);
    expect(a.y).toBeCloseTo(.025);
  });

  it('не проходит сквозь бетон и ящики', () => {
    const wall = simulate(15, 13, 0);
    expect(wall.z).toBeCloseTo(8.025);
    const crate = simulate(26, 8.5, -Math.PI / 2, -.52);
    expect(crate.x).toBeCloseTo(28.525);
    expect(crate.y).toBeGreaterThan(0);
    expect(crate.y).toBeLessThan(.8);
  });

  it('различает потолок и пол', () => {
    expect(simulate(15, 9, 0, 1.35).y).toBeCloseTo(2.975);
    expect(simulate(15, 9, 0, -1.35).y).toBeCloseTo(.025);
  });
});
