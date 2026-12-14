import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { LEVEL } from '../src/level/mapData';
import { LevelWorld } from '../src/level/world';
import { buildEdges } from '../src/scan/edges';

const world = new LevelWorld();
const g = world.grid;

describe('Карта', () => {
  it('все строки одной длины, ключевые клетки на месте', () => {
    expect(g.w).toBe(26);
    expect(g.isFloor(LEVEL.start.cell.x, LEVEL.start.cell.z)).toBe(true);
    expect(g.isFloor(LEVEL.creatureStart.cell.x, LEVEL.creatureStart.cell.z)).toBe(true);
    expect(g.isSolid(LEVEL.door.cell.x, LEVEL.door.cell.z)).toBe(true);
    expect(g.isSolid(LEVEL.panel.cell.x, LEVEL.panel.cell.z)).toBe(true);
  });

  it('от старта достижимы дверь и щиток, у щитовой два выхода', () => {
    const start = LEVEL.start.cell;
    const doorFront = { x: LEVEL.door.cell.x + 1, z: LEVEL.door.cell.z };
    const panelFront = { x: LEVEL.panel.cell.x - 1, z: LEVEL.panel.cell.z };
    expect(g.findPath(start, doorFront)).not.toBeNull();
    expect(g.findPath(start, panelFront)).not.toBeNull();
    // путь назад существует, даже если один вход в щитовую перекрыт
    const viaNorth = g.findPath(panelFront, { x: 22, z: 1 });
    const viaWest = g.findPath(panelFront, { x: 19, z: 4 });
    expect(viaNorth && viaWest).toBeTruthy();
  });

  it('все узлы патруля на полу и связаны', () => {
    for (let i = 0; i < LEVEL.patrol.length; i++) {
      const a = LEVEL.patrol[i];
      const b = LEVEL.patrol[(i + 1) % LEVEL.patrol.length];
      expect(g.findPath(a, b)).not.toBeNull();
    }
  });

  it('уровень детерминирован: одинаковые данные дают одинаковые контуры', () => {
    const a = buildEdges(g, CONFIG.world.wallHeight);
    const b = buildEdges(g, CONFIG.world.wallHeight);
    expect(a.length).toBe(b.length);
    expect(a[10]).toEqual(b[10]);
  });
});

describe('Лучи и видимость', () => {
  it('луч останавливается на первой стене', () => {
    const hit = g.raycast(15, 13, 0, -1, 50);
    expect(hit).not.toBeNull();
    expect(hit!.z).toBeCloseTo(8, 5); // северная стена T-развилки
  });

  it('стена перекрывает прямую видимость', () => {
    expect(g.lineOfSight(31, 9, 31, 3)).toBe(false); // короткий путь ↔ обход
    expect(g.lineOfSight(15, 9, 35, 9)).toBe(true); // вдоль коридора
    expect(g.lineOfSight(15, 9.17, 13.07, 12.99)).toBe(false); // ниша за углом
  });

  it('3D-луч импульса не выходит за пределы помещения', () => {
    for (let i = 0; i < 400; i++) {
      const a = (i / 400) * Math.PI * 2;
      const dy = Math.sin(i * 1.7) * 0.6;
      const r = Math.sqrt(1 - dy * dy);
      const hit = world.raycast(15, 1.5, 9, Math.cos(a) * r, dy, Math.sin(a) * r, 22);
      if (!hit) continue;
      expect(hit.y).toBeGreaterThanOrEqual(-1e-6);
      expect(hit.y).toBeLessThanOrEqual(CONFIG.world.wallHeight + 1e-6);
      const qx = hit.x - Math.cos(a) * r * 0.05;
      const qz = hit.z - Math.sin(a) * r * 0.05;
      expect(g.lineOfSight(15, 9, qx, qz)).toBe(true);
    }
  });
});

describe('Столкновения', () => {
  it('игрок не проходит сквозь стену, двигаясь в неё много кадров', () => {
    let p = { x: 15, z: 11 };
    for (let i = 0; i < 200; i++) p = world.collider.move(p.x, p.z, 0, -0.1, CONFIG.player.radius);
    expect(p.z).toBeGreaterThanOrEqual(8 + CONFIG.player.radius - 1e-6);
  });

  it('большой шаг не туннелирует сквозь стену', () => {
    const p = world.collider.move(15, 9.5, 0, -5, CONFIG.player.radius);
    expect(p.z).toBeGreaterThanOrEqual(8 + CONFIG.player.radius - 1e-6);
  });

  it('закрытая дверь — препятствие', () => {
    let p = { x: 5, z: 9 };
    for (let i = 0; i < 100; i++) p = world.collider.move(p.x, p.z, -0.1, 0, CONFIG.player.radius);
    expect(p.x).toBeGreaterThanOrEqual(4 + CONFIG.player.radius - 1e-6);
  });

  it('диагональ в угол не выводит за стены', () => {
    let p = { x: 15, z: 9 };
    for (let i = 0; i < 300; i++) p = world.collider.move(p.x, p.z, -0.07, -0.07, CONFIG.player.radius);
    expect(world.collider.overlaps(p.x, p.z, CONFIG.player.radius - 0.01)).toBe(false);
    expect(g.isFloor(Math.floor(p.x / 2), Math.floor(p.z / 2))).toBe(true);
  });
});
