import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { approachThreat, beatInterval, targetThreat } from '../src/game/tension';

const T = CONFIG.tension;

describe('напряжение', () => {
  it('спящее существо и недостижимый путь не пугают', () => {
    expect(targetThreat(2, 'dormant', false)).toBe(0);
    expect(targetThreat(Infinity, 'search', false)).toBe(0);
  });

  it('дальше farDist — ноль, ближе nearDist — максимум', () => {
    expect(targetThreat(T.farDist + 1, 'investigate', false)).toBe(0);
    expect(targetThreat(T.nearDist, 'investigate', false)).toBe(1);
  });

  it('ближе — страшнее', () => {
    expect(targetThreat(4, 'investigate', false)).toBeGreaterThan(targetThreat(8, 'investigate', false));
  });

  it('патруль пугает слабее, чем поиск на шум; взгляд добавляет', () => {
    const d = 5;
    expect(targetThreat(d, 'patrol', false)).toBeLessThan(targetThreat(d, 'search', false));
    expect(targetThreat(d, 'patrol', true)).toBeGreaterThan(targetThreat(d, 'patrol', false));
    expect(targetThreat(1, 'investigate', true)).toBeLessThanOrEqual(1);
  });

  it('нарастает быстрее, чем спадает, и не перескакивает цель', () => {
    const up = approachThreat(0, 1, 0.1);
    const down = 1 - approachThreat(1, 0, 0.1);
    expect(up).toBeGreaterThan(down);
    expect(approachThreat(0.5, 0.55, 1)).toBe(0.55);
    expect(approachThreat(0.5, 0.45, 1)).toBe(0.45);
  });

  it('сердце молчит ниже порога и бьётся чаще при сильной угрозе', () => {
    expect(beatInterval(T.threshold / 2)).toBeNull();
    const slow = beatInterval(T.threshold + 0.01)!;
    const fast = beatInterval(1)!;
    expect(fast).toBeCloseTo(T.beatFast);
    expect(slow).toBeGreaterThan(fast);
  });
});
