/**
 * Процедурные текстуры: бетон, пол, потолок, металл, ящики, надписи.
 * Всё рисуется на canvas при запуске — никаких внешних файлов и чужих ассетов.
 * Генератор псевдослучайных чисел детерминирован (одинаковая картинка каждый раз).
 */
import * as THREE from 'three';

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Тайлящийся value-noise: решётка period×period, сглаженная интерполяция. */
function makeNoise(period: number, seed: number) {
  const r = rng(seed);
  const lat = new Float32Array(period * period);
  for (let i = 0; i < lat.length; i++) lat[i] = r();
  return (u: number, v: number) => {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const i = (a: number, b: number) => lat[(((b % period) + period) % period) * period + (((a % period) + period) % period)];
    const a = i(x0, y0) + (i(x0 + 1, y0) - i(x0, y0)) * sx;
    const b = i(x0, y0 + 1) + (i(x0 + 1, y0 + 1) - i(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}

function fbm(u: number, v: number, layers: ((u: number, v: number) => number)[]): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (const n of layers) {
    sum += n(u, v) * amp;
    norm += amp;
    amp *= 0.55;
  }
  return sum / norm;
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

interface NoiseFieldOpts {
  size: number;
  seed: number;
  base: [number, number, number];
  contrast: number;
  periods: number[];
}

function noiseField(o: NoiseFieldOpts): [HTMLCanvasElement, CanvasRenderingContext2D, Float32Array] {
  const [c, ctx] = canvas(o.size);
  const layers = o.periods.map((p, i) => makeNoise(p, o.seed + i * 101));
  const img = ctx.createImageData(o.size, o.size);
  const height = new Float32Array(o.size * o.size);
  const r = rng(o.seed + 7);
  for (let y = 0; y < o.size; y++)
    for (let x = 0; x < o.size; x++) {
      const n = fbm(x / o.size, y / o.size, layers);
      const grain = (r() - 0.5) * 0.08;
      const k = 1 + (n - 0.5) * o.contrast + grain;
      const i = (y * o.size + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, o.base[0] * k));
      img.data[i + 1] = Math.max(0, Math.min(255, o.base[1] * k));
      img.data[i + 2] = Math.max(0, Math.min(255, o.base[2] * k));
      img.data[i + 3] = 255;
      height[y * o.size + x] = n;
    }
  ctx.putImageData(img, 0, 0);
  return [c, ctx, height];
}

/** Текстура покрывает 3×3 м стены (v=0 — пол, v=1 — потолок). */
export function concreteWall(): { map: THREE.Texture; bump: THREE.Texture } {
  const S = 768;
  const [c, ctx, relief] = noiseField({ size: S, seed: 11, base: [142, 141, 126], contrast: 1.05, periods: [4, 8, 16, 32, 64, 128] });
  const r = rng(99);
  // Старая эмаль. Под ней проступает бетон, по краям сколов виден рыжий грунт.
  const paint = ctx.getImageData(0, 0, S, S);
  const chips = makeNoise(66, 122);
  const runs = makeNoise(48, 402);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const u = x / S, v = y / S;
      const grain = r() - 0.5;
      const edge = v + grain * 0.002 + 0.005 * chips(u, 0);
      const scratch = relief[i] * 0.6 + chips(u, v) * 0.4 + grain * 0.15;
      const stripe = (edge > 0.53 && edge < 0.555) || (edge > 0.561 && edge < 0.567);
      const enamel = edge > 0.576;
      const burn = Math.max(0, runs(u, v * 0.09) - 0.49) * Math.max(0, 1 - v * 1.55);
      const value = paint.data[i * 4] * (1 - burn) + grain * 39;
      const bare = !(stripe || enamel) || scratch < 0.29;
      const stain = !bare && scratch < 0.32;
      paint.data[i * 4] = value * (bare ? 1 : stain ? 0.75 : stripe ? 1.34 : 0.36);
      paint.data[i * 4 + 1] = value * (bare ? 0.99 : stain ? 0.4 : stripe ? 1.02 : 0.57);
      paint.data[i * 4 + 2] = value * (bare ? 0.91 : stain ? 0.22 : stripe ? 0.49 : 0.55);
    }
  ctx.putImageData(paint, 0, 0);
  for (let i = 0; i < 900; i++) {
    const x = r() * S, y = r() * S, width = 0.6 + r() ** 5 * 4;
    ctx.fillStyle = 'rgba(220,210,184,.24)';
    ctx.fillRect(x, y + 1, width, width * 0.65);
    ctx.fillStyle = 'rgba(22,20,14,.55)';
    ctx.fillRect(x, y, width, width * 0.65);
  }
  // подтёки сверху вниз
  for (let i = 0; i < 70; i++) {
    const x = r() * S;
    const len = 40 + r() * 330;
    const w = 1 + r() * 5;
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, `rgba(70,32,12,${0.24 + r() * 0.46})`);
    g.addColorStop(1, 'rgba(25,24,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, r() * 60, w, len);
  }
  // шов опалубки на высоте ~1.15 м и ~2.3 м
  for (const yM of [1.15, 2.3]) {
    const y = S - (yM / 3) * S;
    ctx.fillStyle = 'rgba(20,20,18,0.55)';
    ctx.fillRect(0, y - 1, S, 2);
    ctx.fillStyle = 'rgba(170,170,160,0.12)';
    ctx.fillRect(0, y + 1, S, 1);
  }
  // вертикальный стык каждые 1.5 м
  for (const xM of [0, 1.5]) {
    const x = (xM / 3) * S;
    ctx.fillStyle = 'rgba(20,20,18,0.45)';
    ctx.fillRect(x, 0, 2, S);
  }
  // отверстия от стяжек опалубки
  ctx.fillStyle = 'rgba(15,15,13,0.7)';
  for (let gx = 0; gx < 4; gx++)
    for (let gy = 0; gy < 3; gy++) {
      ctx.beginPath();
      ctx.arc((gx + 0.5) * (S / 4), S - ((gy * 0.9 + 0.55) / 3) * S, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  // грязь у пола
  const grime = ctx.createLinearGradient(0, S, 0, S * 0.72);
  grime.addColorStop(0, 'rgba(18,17,14,0.75)');
  grime.addColorStop(1, 'rgba(18,17,14,0)');
  ctx.fillStyle = grime;
  ctx.fillRect(0, S * 0.72, S, S * 0.28);
  // пятна
  for (let i = 0; i < 18; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 10 + r() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${30 + r() * 30},${28 + r() * 20},${20},${0.2 + r() * 0.2})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, S * 0.27);
  shade.addColorStop(0, 'rgba(8,9,8,.88)');
  shade.addColorStop(0.49, 'rgba(8,9,8,.38)');
  shade.addColorStop(1, 'rgba(8,9,8,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, S, S * 0.27);
  const map = toTexture(c);
  const bump = toTexture(c, false);
  return { map, bump };
}

/** Пол: 4×4 м, бетонные плиты 2×2 с трещинами. */
export function concreteFloor(): { map: THREE.Texture; bump: THREE.Texture; wet: THREE.Texture } {
  const S = 512;
  const [c, ctx, height] = noiseField({ size: S, seed: 23, base: [91, 92, 85], contrast: 1.45, periods: [4, 8, 16, 32, 128] });
  const r = rng(5);
  ctx.strokeStyle = 'rgba(12,12,10,0.7)';
  ctx.lineWidth = 2;
  for (const p of [0, S / 2]) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }
  // трещины
  ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    let x = r() * S;
    let y = r() * S;
    ctx.strokeStyle = `rgba(10,10,8,${0.35 + r() * 0.3})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 4 + Math.floor(r() * 8);
    let a = r() * Math.PI * 2;
    for (let k = 0; k < segs; k++) {
      a += (r() - 0.5) * 1.2;
      x += Math.cos(a) * (8 + r() * 18);
      y += Math.sin(a) * (8 + r() * 18);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // лужи/масляные пятна
  for (let i = 0; i < 10; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 20 + r() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(14,14,12,0.45)');
    g.addColorStop(1, 'rgba(14,14,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // R/B — наклон поверхности воды, G — шероховатость. Один сэмпл для обоих материалов.
  const [wet, wc] = canvas(S);
  const data = wc.createImageData(S, S);
  const rock = ctx.getImageData(0, 0, S, S);
  const fine = makeNoise(100, 736);
  for (let i = 0; i < height.length; i++) {
    const k = i * 4;
    const grit = (r() - 0.5) * 0.42;
    const pits = fine((i % S) / S, Math.floor(i / S) / S) - 0.5;
    const water = THREE.MathUtils.smoothstep(0.54 - height[i] - pits * 0.08 + grit * 0.09, 0, 0.14);
    const diffuse = (1 - water * 0.45) * (1 + grit + pits * 0.3);
    for (let j = k; j < k + 3; j++) rock.data[j] *= diffuse;
    data.data[k] = 128 + (pits + grit) * 170;
    data.data[k + 1] = 215 - 171 * water + grit * 90;
    data.data[k + 2] = 128 + (r() - 0.5) * 138 + pits * 85;
    data.data[k + 3] = 255;
  }
  wc.putImageData(data, 0, 0);
  ctx.putImageData(rock, 0, 0);
  return { map: toTexture(c), bump: toTexture(c, false), wet: toTexture(wet, false) };
}

export function concreteCeiling(): THREE.Texture {
  const [c, ctx] = noiseField({ size: 256, seed: 41, base: [62, 62, 60], contrast: 0.7, periods: [4, 8, 16, 32] });
  ctx.fillStyle = 'rgba(10,10,10,0.5)';
  ctx.fillRect(0, 0, 256, 2);
  ctx.fillRect(0, 0, 2, 256);
  return toTexture(c);
}

export function metalPlate(seed = 3, tint: [number, number, number] = [70, 74, 72]): THREE.Texture {
  const S = 256;
  const [c, ctx] = noiseField({ size: S, seed, base: tint, contrast: 0.5, periods: [4, 8, 32] });
  const r = rng(seed + 1);
  // рёбра жёсткости
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 24; y < S; y += 58) ctx.fillRect(10, y, S - 20, 3);
  ctx.fillStyle = 'rgba(200,200,190,0.08)';
  for (let y = 27; y < S; y += 58) ctx.fillRect(10, y, S - 20, 1);
  // ржавчина
  for (let i = 0; i < 26; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 4 + r() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${90 + r() * 30},${45 + r() * 15},20,${0.35 + r() * 0.3})`);
    g.addColorStop(1, 'rgba(90,45,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // заклёпки по периметру
  ctx.fillStyle = 'rgba(25,25,25,0.8)';
  for (let k = 8; k < S; k += 24) {
    for (const [x, y] of [
      [6, k],
      [S - 6, k],
      [k, 6],
      [k, S - 6],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return toTexture(c);
}

export function crateTexture(): THREE.Texture {
  const S = 256;
  const [c, ctx] = noiseField({ size: S, seed: 77, base: [72, 70, 56], contrast: 0.5, periods: [4, 16, 32] });
  ctx.strokeStyle = 'rgba(15,15,10,0.8)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, S - 8, S - 8);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(8, 8);
  ctx.lineTo(S - 8, S - 8);
  ctx.stroke();
  ctx.fillStyle = 'rgba(190,170,110,0.35)';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('Н-2 / 117', 40, S - 30);
  return toTexture(c);
}

export function hazardStripes(): THREE.Texture {
  const [c, ctx] = canvas(128);
  ctx.fillStyle = '#2b2a22';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#cda14e';
  for (let i = -128; i < 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i + 16 + 128, 128);
    ctx.lineTo(i + 128, 128);
    ctx.fill();
  }
  return toTexture(c);
}

/** Табличка «ВЫХОД» для светового указателя. */
export function exitSignTexture(): THREE.Texture {
  const [c, ctx] = canvas(256);
  c.height = 96;
  ctx.fillStyle = '#0b6134';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#ddffed';
  ctx.strokeStyle = '#beffe0';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 244, 84);
  ctx.font = 'bold 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ВЫХОД', 128, 52);
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Надпись на стене: трафарет или нацарапанный текст. Возвращает текстуру и соотношение сторон. */
export function decalTexture(text: string, color: string, style: 'stencil' | 'scratch', seed: number): { tex: THREE.Texture; aspect: number } {
  const H = 96;
  const [c, ctx] = canvas(64);
  ctx.font = style === 'stencil' ? `bold ${H * 0.7}px "Arial Narrow", Arial, sans-serif` : `${H * 0.72}px "Segoe Print", "Comic Sans MS", cursive`;
  const w = Math.ceil(ctx.measureText(text).width + H * 0.5);
  c.width = w;
  c.height = H;
  ctx.font = style === 'stencil' ? `bold ${H * 0.7}px "Arial Narrow", Arial, sans-serif` : `${H * 0.72}px "Segoe Print", "Comic Sans MS", cursive`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const r = rng(seed);
  if (style === 'stencil') {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.fillText(text, w / 2, H / 2 + 2);
    // облупившаяся краска: выбиваем пятна
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < w / 3; i++) {
      ctx.globalAlpha = 0.3 + r() * 0.7;
      ctx.beginPath();
      ctx.arc(r() * w, r() * H, 1 + r() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // трафаретные перемычки
    ctx.globalAlpha = 1;
    for (let x = 6; x < w; x += H * 0.38) ctx.fillRect(x, H * 0.47, 3, 4);
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.9;
    for (let k = 0; k < 3; k++) {
      ctx.save();
      ctx.translate((r() - 0.5) * 3, (r() - 0.5) * 3);
      ctx.strokeText(text, w / 2, H / 2);
      ctx.restore();
    }
  }
  const tex = toTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return { tex, aspect: w / H };
}

/** Небольшая текстура зерна для оверлея (data URL), анимируется через CSS. */
export function grainDataUrl(): string {
  const [c, ctx] = canvas(128);
  const img = ctx.createImageData(128, 128);
  const r = rng(1234);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = r() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/**
 * Кожа существа: почти чёрная, с бурыми пятнами и рельефом,
 * плюс отдельная карта свечения — тонкие ветвящиеся прожилки (светятся тускло-красным).
 */
export function creatureSkin(): { map: THREE.Texture; bump: THREE.Texture; veins: THREE.Texture } {
  const size = 256;
  const [mc] = noiseField({ size, seed: 913, base: [26, 20, 22], contrast: 1.5, periods: [4, 9, 23, 57] });
  // рельеф: мелкие складки и «сухожилия» вдоль текстуры
  const [bc, bctx] = canvas(size);
  const bimg = bctx.createImageData(size, size);
  // «гребни» (ridged noise): складки и жилы, без регулярных полос
  const ridges = [makeNoise(6, 77), makeNoise(13, 78), makeNoise(29, 79)];
  const fine = makeNoise(61, 80);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let h = 0;
      let amp = 0.55;
      for (const n of ridges) {
        h += (1 - Math.abs(n(u, v) * 2 - 1)) ** 3 * amp;
        amp *= 0.6;
      }
      h = h * 0.8 + fine(u, v) * 0.2;
      const i = (y * size + x) * 4;
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = Math.max(0, Math.min(255, h * 255));
      bimg.data[i + 3] = 255;
    }
  bctx.putImageData(bimg, 0, 0);
  // прожилки: ветвящиеся случайные блуждания, детерминированно
  const [vc, vctx] = canvas(size);
  vctx.fillStyle = '#000';
  vctx.fillRect(0, 0, size, size);
  const r = rng(4242);
  vctx.lineCap = 'round';
  const walk = (x: number, y: number, ang: number, len: number, w: number, depth: number): void => {
    for (let s = 0; s < len; s++) {
      const nx = x + Math.cos(ang) * 4;
      const ny = y + Math.sin(ang) * 4;
      vctx.strokeStyle = `rgba(255, ${40 + Math.floor(r() * 30)}, 20, ${0.55 + r() * 0.45})`;
      vctx.lineWidth = w;
      // рисуем со сдвигами, чтобы прожилки бесшовно переходили через край текстуры
      for (const ox of [-size, 0, size])
        for (const oy of [-size, 0, size]) {
          vctx.beginPath();
          vctx.moveTo(x + ox, y + oy);
          vctx.lineTo(nx + ox, ny + oy);
          vctx.stroke();
        }
      x = nx;
      y = ny;
      ang += (r() - 0.5) * 0.7;
      w = Math.max(0.6, w * 0.985);
      if (depth < 3 && r() < 0.06) walk(x, y, ang + (r() < 0.5 ? 0.9 : -0.9), Math.floor(len * 0.5), w * 0.7, depth + 1);
    }
  };
  for (let i = 0; i < 7; i++) walk(r() * size, r() * size, Math.PI / 2 + (r() - 0.5) * 0.8, 40 + Math.floor(r() * 30), 2.2, 0);
  return { map: toTexture(mc), bump: toTexture(bc, false), veins: toTexture(vc) };
}
