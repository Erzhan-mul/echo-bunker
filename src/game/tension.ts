/**
 * «Напряжение» — насколько близко угроза. Чистая логика без рендера и звука,
 * чтобы её можно было проверить тестами.
 */
import { CONFIG } from '../config';
import type { CreatureState } from '../creature/creatureBrain';

const T = CONFIG.tension;

/**
 * Целевой уровень угрозы 0…1.
 * pathDist — длина пути по коридорам от существа до игрока (м), Infinity, если пути нет.
 */
export function targetThreat(pathDist: number, state: CreatureState, seesPlayer: boolean): number {
  if (state === 'dormant' || !Number.isFinite(pathDist)) return 0;
  const k = Math.min(1, Math.max(0, (T.farDist - pathDist) / (T.farDist - T.nearDist)));
  const calm = state === 'patrol' || state === 'return';
  const base = k * (calm ? T.patrolFactor : 1);
  return Math.min(1, base + (seesPlayer ? T.huntBoost : 0));
}

/** Плавное движение текущего уровня к целевому: нарастает быстро, спадает медленно. */
export function approachThreat(current: number, target: number, dt: number): number {
  const rate = target > current ? T.rise : T.fall;
  const step = rate * dt;
  return target > current ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** Интервал между ударами сердца (с) или null, если сердца не слышно. */
export function beatInterval(threat: number): number | null {
  if (threat < T.threshold) return null;
  const k = (threat - T.threshold) / (1 - T.threshold);
  return T.beatSlow + (T.beatFast - T.beatSlow) * k;
}
