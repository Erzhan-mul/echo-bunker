/**
 * Все игровые числа в одном месте. Меняйте здесь — код читает только этот объект.
 * Единицы: метры, секунды, радианы.
 */
export const CONFIG = {
  world: {
    cellSize: 2, // размер клетки карты, м
    wallHeight: 3, // высота стен, м
  },

  player: {
    eyeHeight: 1.6,
    radius: 0.3,
    walkSpeed: 3.0, // м/с
    accel: 14, // плавный разгон/торможение
    interactDistance: 1.9,
    stepInterval: 0.55, // шаг игрока (только звук, не шум для существа)
    keyLookSpeed: 2.2, // рад/с при обзоре стрелками (резерв без захвата мыши)
  },

  pulse: {
    cooldown: 2.0, // восстановление импульса
    rays: 1100, // лучей на импульс
    raysReduced: 600, // лучей в режиме уменьшенных эффектов
    range: 22, // дальность волны
    waveSpeed: 19, // скорость фронта волны, м/с
    holdTime: 0.9, // сколько точка горит в полную силу (≈ «примерно секунда»)
    fadeTime: 1.1, // плавное гашение после этого
    residualTime: 2.2, // слабый след после гашения, потом исчезает полностью
    residualLevel: 0.12,
    pointBuffer: 4, // сколько импульсов одновременно хранится (кольцевой буфер)
    edgeRange: 16, // дальность проявления контуров
    noiseRadius: 24, // радиус слышимости импульса по пути (м)
  },

  echo: {
    answerDelay: 1.3, // задержка чужого ответа после первого импульса
    rays: 260,
    range: 9,
    waveSpeed: 9,
    holdTime: 1.4,
    fadeTime: 1.6,
    // если игрок ушёл в технический коридор, не сделав импульса, ответ всё равно прозвучит
    wakeTriggerX: 8.5, // клетка по X
  },

  panel: {
    noiseRadius: 80, // щиток слышно на всём уровне
  },

  decoy: {
    noiseRadius: 22,
  },

  creature: {
    patrolSpeed: 1.35,
    investigateSpeed: 2.15,
    huntSpeed: 2.75, // когда видит игрока (игрок быстрее: 3.0)
    turnSpeed: 4.0,
    waypointPause: 1.6, // пауза на точках патруля
    listenPause: 1.1, // «прислушивается» перед тем, как пойти на шум
    searchTime: 5.0, // недолго ищет на месте
    sightRange: 6.5,
    sightFovDeg: 115,
    closeSenseRange: 2.0, // вплотную чувствует в любом направлении (если нет стены)
    catchDistance: 0.85,
    radius: 0.35,
    stepLength: 1.15, // длина шага для звука шагов
    hearingFromPath: true, // слышимость считается по длине пути, а не по прямой
  },

  tension: {
    // «Напряжение»: сердцебиение и красноватая виньетка, когда существо близко по коридорам
    farDist: 13, // м пути: дальше — тишина
    nearDist: 2.5, // м пути: максимум
    dormantFactor: 0, // спящее существо не пугает
    patrolFactor: 0.55, // обычный патруль слабее, чем поиск на шум
    huntBoost: 0.35, // добавка, когда оно видит игрока
    threshold: 0.12, // ниже — сердце не слышно
    beatSlow: 1.15, // с между ударами при слабой угрозе
    beatFast: 0.42, // с между ударами при максимальной
    sampleInterval: 0.25, // как часто пересчитывать путь до существа
    rise: 2.5, // скорость нарастания (1/с)
    fall: 0.8, // скорость спада (1/с) — медленнее, чтобы не дёргалось
    vignetteMax: 0.6,
  },

  render: {
    maxPixelRatio: 1.5,
    maxPixelRatioReduced: 1.0,
    fov: 72,
    fogDensity: 0.069,
    ambient: 0.44,
    playerLight: 0.82, // адаптация глаз в тёмных проходах
    playerLightDistance: 4.2,
  },

  audio: {
    masterDefault: 0.8,
  },

  input: {
    sensitivityDefault: 1.0, // множитель
    baseMouseFactor: 0.0022,
  },
} as const;

export type Config = typeof CONFIG;
