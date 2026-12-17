/** Настройки игрока, сохраняются в localStorage. */
import { CONFIG } from './config';

export interface Settings {
  sensitivity: number; // 0.2 … 3
  volume: number; // 0 … 1
  exposure: number; // 0.6 … 1.8
  muted: boolean;
  reducedEffects: boolean;
  debug: boolean;
}

const KEY = 'echo-bunker-settings-v1';

export function defaultSettings(): Settings {
  const reduceMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    sensitivity: CONFIG.input.sensitivityDefault,
    volume: CONFIG.audio.masterDefault,
    exposure: 1,
    muted: false,
    reducedEffects: reduceMotion,
    debug: false,
  };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      sensitivity: clampNum(p.sensitivity, 0.2, 3, d.sensitivity),
      volume: clampNum(p.volume, 0, 1, d.volume),
      exposure: clampNum(p.exposure, 0.6, 1.8, d.exposure),
      muted: typeof p.muted === 'boolean' ? p.muted : d.muted,
      reducedEffects: typeof p.reducedEffects === 'boolean' ? p.reducedEffects : d.reducedEffects,
      // режим отладки не запоминается: по умолчанию всегда выключен
      debug: false,
    };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...s, debug: false }));
  } catch {
    /* приватный режим браузера — просто не сохраняем */
  }
}

function clampNum(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
}
