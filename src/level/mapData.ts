/**
 * Ручная карта уровня «Нижний технический сектор Н-2».
 * Данные отделены от рендера: levelBuilder строит из них 3D, а Grid — логику.
 *
 * Легенда:  # стена   . пол   D аварийный выход (дверь)   P стена со щитком
 * Ось X — вправо (восток), строки — вниз (юг, +Z). Клетка = CONFIG.world.cellSize метров.
 *
 *   x: 0         1         2
 *      01234567890123456789012345
 *   0  ##########################
 *   1  ############...........###   ← обход (длинный путь, тусклая лампа)
 *   2  ############.#########.###
 *   3  ####.#######.#######....##   ← ниша у выхода; щитовая (x20–23)
 *   4  #D......T....F.......R...P#   ← T-развилка (x7), развилка путей F (x12), короткий тёмный путь
 *   5  #######.########.###....##   ← ниша-укрытие на коротком пути (x16)
 *   6  ######...#################   ← стартовая ниша
 *   7  ##########################
 */
export const MAP_ROWS: readonly string[] = [
  '##########################',
  '############...........###',
  '############.#########.###',
  '####.#######.#######....##',
  '#D......................P#',
  '#######.########.###....##',
  '######...#################',
  '##########################',
];

export type Face = 'N' | 'S' | 'E' | 'W'; // направление нормали лицевой стороны (куда «смотрит» поверхность)

export interface CellRef {
  x: number;
  z: number;
}

export interface Decal {
  /** клетка-стена, на которой нанесена надпись */
  cell: CellRef;
  face: Face;
  text: string;
  /** смещение вдоль стены от центра грани, м */
  offset: number;
  /** высота центра надписи, м */
  height: number;
  size: number; // высота букв, м
  color: string;
  style: 'stencil' | 'scratch';
}

export interface LightDef {
  cell: CellRef;
  /** смещение от центра клетки (м) */
  dx: number;
  dz: number;
  y: number;
  color: number;
  intensity: number;
  distance: number;
  flicker?: boolean;
  castsShadow?: boolean;
  role: 'exitSign' | 'panel' | 'lamp' | 'alarm';
}

export interface PropDef {
  kind: 'crate' | 'locker' | 'rubble' | 'barrel' | 'cabinet';
  /** центр в мировых координатах */
  x: number;
  z: number;
  w: number; // размер по X
  d: number; // размер по Z
  h: number;
  rotY?: number;
  solid: boolean;
}

export interface PipeRun {
  /** клетка-стена и грань, вдоль которой идут трубы */
  cells: CellRef[];
  face: Face;
  y: number;
  count: number;
  radius: number;
}

export interface LevelData {
  rows: readonly string[];
  start: { cell: CellRef; yaw: number };
  door: { cell: CellRef; face: Face };
  panel: { cell: CellRef; face: Face };
  rubbleHatch: { cell: CellRef; face: Face };
  creatureStart: { cell: CellRef; yaw: number };
  patrol: CellRef[];
  decals: Decal[];
  lights: LightDef[];
  props: PropDef[];
  pipes: PipeRun[];
  ceilingLamps: CellRef[];
}

const C = 2; // для читаемости координат пропов (метры = клетка * 2)
const wc = (cx: number) => cx * C + C / 2;

export const LEVEL: LevelData = {
  rows: MAP_ROWS,
  // yaw = 0 — взгляд на север (-Z)
  start: { cell: { x: 7, z: 6 }, yaw: 0 },
  door: { cell: { x: 1, z: 4 }, face: 'E' },
  panel: { cell: { x: 24, z: 4 }, face: 'W' },
  rubbleHatch: { cell: { x: 7, z: 7 }, face: 'N' },
  creatureStart: { cell: { x: 20, z: 4 }, yaw: Math.PI / 2 },
  // замкнутый маршрут патруля вокруг технического блока (через щитовую)
  patrol: [
    { x: 12, z: 4 },
    { x: 19, z: 4 },
    { x: 22, z: 4 },
    { x: 22, z: 1 },
    { x: 12, z: 1 },
  ],
  decals: [
    // стена напротив выхода из стартовой ниши — главный указатель развилки
    { cell: { x: 7, z: 3 }, face: 'S', text: '◄ ВЫХОД', offset: -0.46, height: 2.02, size: 0.245, color: '#befcda', style: 'stencil' },
    { cell: { x: 7, z: 3 }, face: 'S', text: 'ЩИТОВАЯ ►', offset: -0.25, height: 1.65, size: 0.228, color: '#ffe4b2', style: 'stencil' },
    { cell: { x: 7, z: 3 }, face: 'S', text: 'Н-2', offset: -0.25, height: .84, size: .61, color: '#c9d7c5', style: 'stencil' },
    { cell: { x: 8, z: 5 }, face: 'W', text: 'НЕ ДЫШИ', offset: 0, height: 1.62, size: .19, color: '#733628', style: 'scratch' },
    { cell: { x: 9, z: 3 }, face: 'S', text: 'Н-2', offset: .03, height: .8, size: .58, color: '#c3d2c6', style: 'stencil' },
    { cell: { x: 13, z: 0 }, face: 'S', text: 'ЩИТОВАЯ ►', offset: .25, height: 1.65, size: .22, color: '#ffe4b2', style: 'stencil' },
    { cell: { x: 22, z: 0 }, face: 'S', text: '◄ ВЫХОД', offset: .02, height: 1.65, size: .22, color: '#b7ebba', style: 'stencil' },
    // стартовая ниша
    { cell: { x: 6, z: 7 }, face: 'N', text: 'НЕ ШУМИ', offset: 0.1, height: 1.3, size: 0.22, color: '#a38f80', style: 'scratch' },
    { cell: { x: 8, z: 7 }, face: 'N', text: 'ОНО СЛЫШИТ', offset: -0.1, height: 1.15, size: 0.16, color: '#9a8576', style: 'scratch' },
    { cell: { x: 9, z: 6 }, face: 'W', text: '|||| |||| ||', offset: 0, height: 1.4, size: 0.16, color: '#857a6d', style: 'scratch' },
    // развилка путей у технического коридора
    { cell: { x: 12, z: 5 }, face: 'N', text: '◄ ЩИТОВАЯ  23 м', offset: 0, height: 1.8, size: 0.16, color: '#dfcb98', style: 'stencil' },
    { cell: { x: 11, z: 3 }, face: 'S', text: 'ОБХОД ▲', offset: 0.45, height: 1.9, size: 0.16, color: '#8d9a86', style: 'stencil' },
    // короткий путь
    { cell: { x: 15, z: 5 }, face: 'N', text: 'ТИХО', offset: 0.2, height: 1.2, size: 0.2, color: '#9a8576', style: 'scratch' },
    // щитовая
    { cell: { x: 24, z: 4 }, face: 'W', text: 'ПИТАНИЕ ВЫХОДА', offset: 0, height: 2.21, size: 0.17, color: '#f3deac', style: 'stencil' },
    // у двери
    { cell: { x: 2, z: 3 }, face: 'S', text: 'АВАРИЙНЫЙ ВЫХОД', offset: -0.2, height: 2.4, size: 0.13, color: '#9fb59a', style: 'stencil' },
    { cell: { x: 2, z: 5 }, face: 'N', text: '◄ ЩИТОВАЯ Н-2', offset: 0.2, height: 1.64, size: 0.15, color: '#decea6', style: 'stencil' },
  ],
  lights: [
    // тусклая лампа в стартовой нише — первый кадр читаем
    { cell: { x: 7, z: 6 }, dx: 0, dz: 0, y: 2.62, color: 0xff713b, intensity: 4.2, distance: 5, flicker: true, role: 'lamp' },
    // клетчатая лампа на T-развилке
    { cell: { x: 7, z: 4 }, dx: 0, dz: 0, y: 2.65, color: 0xb0eeff, intensity: 7.8, distance: 6.7, flicker: true, castsShadow: true, role: 'lamp' },
    // зелёный индикатор аварийного выхода
    { cell: { x: 2, z: 4 }, dx: -0.34, dz: 0, y: 2.48, color: 0x63f0ad, intensity: 3.5, distance: 6.5, role: 'exitSign' },
    // тусклая янтарная лампа на обходе (там видно лучше, но путь длиннее)
    { cell: { x: 17, z: 1 }, dx: 0, dz: 0, y: 2.57, color: 0xffaa50, intensity: 7.2, distance: 7, flicker: true, role: 'lamp' },
    { cell: { x: 11, z: 4 }, dx: 0, dz: 0, y: 2.63, color: 0xff3921, intensity: 7.7, distance: 5.9, castsShadow: true, role: 'alarm' },
    { cell: { x: 16, z: 4 }, dx: 0, dz: 0, y: 2.61, color: 0x8badbb, intensity: 3.3, distance: 5.4, flicker: true, role: 'lamp' },
    { cell: { x: 21, z: 4 }, dx: 0, dz: 0, y: 2.56, color: 0x75bcea, intensity: 5.4, distance: 6, flicker: true, role: 'lamp' },
    // индикатор щитка
    { cell: { x: 23, z: 4 }, dx: 0.1, dz: -.22, y: 1.9, color: 0xff4926, intensity: 2.7, distance: 4, role: 'panel' },
  ],
  props: [
    // завал у заклинившего люка за спиной игрока
    { kind: 'rubble', x: wc(7), z: wc(6) + 0.75, w: 1.8, d: 0.6, h: 0.55, solid: true },
    // шкафчики в нише у выхода (за ними можно переждать)
    { kind: 'locker', x: wc(4) - 0.6, z: wc(3) - 0.62, w: 0.6, d: 0.5, h: 1.9, solid: true },
    { kind: 'locker', x: wc(4) + 0.05, z: wc(3) - 0.62, w: 0.6, d: 0.5, h: 1.9, solid: true },
    // ящики и бочка на коротком пути — сужают проход
    { kind: 'crate', x: wc(14), z: wc(4) - 0.55, w: 0.9, d: 0.8, h: 0.8, rotY: 0.12, solid: true },
    { kind: 'barrel', x: wc(18) + 0.2, z: wc(4) + 0.62, w: 0.6, d: 0.6, h: 0.9, solid: true },
    // щитовая: ящики как укрытие
    { kind: 'crate', x: wc(21) - 0.1, z: wc(5) + 0.35, w: 1.0, d: 0.9, h: 0.95, rotY: -0.08, solid: true },
    { kind: 'crate', x: wc(21) + 0.5, z: wc(5) + 0.45, w: 0.7, d: 0.6, h: 0.6, rotY: 0.3, solid: true },
    { kind: 'cabinet', x: wc(23) + 0.3, z: wc(3) - 0.55, w: 1.1, d: 0.55, h: 2.0, solid: true },
    // обход
    { kind: 'crate', x: wc(15), z: wc(1) - 0.6, w: 0.8, d: 0.7, h: 0.7, rotY: 0.2, solid: true },
  ],
  pipes: [
    // трубы на стене напротив старта: идут вдоль развилки и уходят вверх-вправо
    { cells: [{ x: 5, z: 3 }, { x: 6, z: 3 }, { x: 7, z: 3 }, { x: 8, z: 3 }, { x: 9, z: 3 }, { x: 10, z: 3 }, { x: 11, z: 3 }], face: 'S', y: 2.55, count: 3, radius: 0.06 },
    { cells: [{ x: 13, z: 3 }, { x: 14, z: 3 }, { x: 15, z: 3 }, { x: 16, z: 3 }, { x: 17, z: 3 }, { x: 18, z: 3 }, { x: 19, z: 3 }], face: 'S', y: 2.6, count: 2, radius: 0.07 },
    { cells: [{ x: 13, z: 0 }, { x: 14, z: 0 }, { x: 15, z: 0 }, { x: 16, z: 0 }, { x: 17, z: 0 }, { x: 18, z: 0 }, { x: 19, z: 0 }, { x: 20, z: 0 }, { x: 21, z: 0 }], face: 'S', y: 2.4, count: 3, radius: 0.05 },
    { cells: [{ x: 2, z: 5 }, { x: 3, z: 5 }, { x: 4, z: 5 }, { x: 5, z: 5 }, { x: 6, z: 5 }], face: 'N', y: 2.65, count: 2, radius: 0.05 },
  ],
  ceilingLamps: [
    { x: 7, z: 4 },
    { x: 7, z: 6 },
    { x: 17, z: 1 },
    { x: 4, z: 4 },
    { x: 16, z: 4 },
    { x: 11, z: 4 },
    { x: 21, z: 4 },
  ],
};
