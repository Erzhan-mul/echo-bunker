/**
 * Автоматический игровой прогон «ЭХО».
 *
 *   npm run build && npm run playtest
 *
 * Скрипт сам поднимает `vite preview`, открывает игру в установленном
 * Microsoft Edge или Google Chrome (через playwright-core, без скачивания браузеров)
 * и проходит сценарии настоящими нажатиями клавиш. Движение идёт через обычный
 * контроллер со столкновениями: отладочный API (?test) только поворачивает взгляд,
 * читает состояние и иногда переносит игрока в нужную точку для отдельных проверок.
 *
 * Результат: таблица PASS/FAIL в консоли, скриншоты в playtest-output/.
 * Флаги: --headed (видимое окно), --url=http://... (не поднимать свой сервер),
 *        --software (SwiftShader), --shots=docs/screenshots (куда класть скриншоты).
 */
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const PORT = Number(args.port) || 4318;
const OUT = args.shots || 'playtest-output';
mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

function findBrowser() {
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  return candidates.find((p) => existsSync(p));
}

async function startServer() {
  if (args.url) return { url: args.url, stop() {} };
  const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true, open: false } });
  return { url: `http://127.0.0.1:${PORT}/`, stop: () => server.close() };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const executablePath = findBrowser();
  if (!executablePath) throw new Error('Не найден Edge или Chrome. Установите один из них.');
  const server = await startServer();
  const browser = await chromium.launch({
    executablePath,
    headless: !args.headed,
    args: [...(args.software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []), '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const url = server.url + (server.url.includes('?') ? '&' : '?') + 'test';
  await page.goto(url);
  await page.waitForFunction(() => !!window.__echo, null, { timeout: 30000 });

  const S = () => page.evaluate(() => window.__echo.state());
  const api = (fn, ...a) => page.evaluate(({ fn, a }) => window.__echo[fn](...a), { fn, a });
  /** ждём условия по состоянию игры (в игровом времени, а не по часам) */
  async function waitState(pred, timeoutMs = 60000, label = '') {
    const t0 = Date.now();
    for (;;) {
      const s = await S();
      if (pred(s)) return s;
      if (Date.now() - t0 > timeoutMs) throw new Error('Таймаут ожидания: ' + label + ' ' + JSON.stringify(s));
      await sleep(100);
    }
  }
  async function waitGameTime(seconds) {
    const s0 = await S();
    return waitState((s) => s.runTime >= s0.runTime + seconds, seconds * 1000 * 8 + 10000, 'время');
  }
  /** Автопилот: поворачивает взгляд к узлам пути и держит W (настоящая клавиша). */
  async function walkTo(cx, cz, timeoutMs = 90000) {
    const path = await api('pathTo', cx, cz);
    if (!path) throw new Error(`нет пути до ${cx},${cz}`);
    const t0 = Date.now();
    for (let i = 0; i < path.length; i++) {
      const wp = path[i];
      const last = i === path.length - 1;
      let pressed = false;
      for (;;) {
        const s = await S();
        if (s.phase !== 'playing') {
          if (pressed) await page.keyboard.up('KeyW');
          return s;
        }
        const dx = wp.x - s.player.x;
        const dz = wp.z - s.player.z;
        const d = Math.hypot(dx, dz);
        if (d < (last ? 0.3 : 0.45)) break;
        await api('setLook', Math.atan2(-dx, -dz), 0);
        if (!pressed) {
          await page.keyboard.down('KeyW');
          pressed = true;
        }
        if (Date.now() - t0 > timeoutMs) {
          await page.keyboard.up('KeyW');
          throw new Error(`автопилот не дошёл до ${cx},${cz}: ${JSON.stringify(s.player)}`);
        }
        await sleep(30);
      }
      if (pressed) await page.keyboard.up('KeyW');
    }
    await sleep(150);
    return S();
  }
  const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
  const visible = (sel) => page.locator(sel).isVisible();

  // ================================================================ 1. запуск
  check('Меню видно при загрузке', await visible('#menu'));
  await shot('00-title');
  await page.click('#btn-controls');
  check('В меню доступно управление', await visible('#controls'));
  await page.keyboard.press('Escape');
  await page.click('#btn-settings');
  await page.check('#set-reduced');
  await page.check('#set-mute');
  await page.locator('#set-exposure').focus();
  await page.keyboard.press('ArrowRight');
  await page.reload();
  await page.waitForFunction(() => !!window.__echo);
  await page.click('#btn-settings');
  check('Яркость, звук и уменьшенные эффекты сохраняются', await page.isChecked('#set-reduced') &&
    await page.isChecked('#set-mute') && (await page.inputValue('#set-exposure')) === '1.05');
  await page.uncheck('#set-reduced');
  await page.uncheck('#set-mute');
  await page.locator('#set-exposure').focus();
  await page.keyboard.press('ArrowLeft');
  await page.click('#btn-settings-back');
  await page.click('#btn-play');
  let s = await waitState((x) => x.phase === 'playing', 20000, 'старт');
  check('«Играть» запускает игру', s.phase === 'playing');
  check('На старте нет «напряжения» (существо спит)', s.threat === 0, `threat=${s.threat}`);
  await waitGameTime(1.7);
  s = await S();
  check(
    'Захват мыши: получен, либо показана подсказка «щёлкните снова / стрелки»',
    s.locked || (await visible('#notice')),
    s.locked ? 'захват получен' : 'захват недоступен (headless) — показано уведомление',
  );
  await page.evaluate(() => document.getElementById('notice')?.classList.add('hidden'));
  await shot('01-start');

  // ================================================================ 2. движение и столкновения
  const start = await S();
  await page.keyboard.down('KeyW');
  await waitGameTime(0.8);
  s = await S();
  check('W двигает вперёд (на север)', start.player.z - s.player.z > 1.2, `Δz=${(start.player.z - s.player.z).toFixed(2)}`);
  await waitGameTime(4);
  await page.keyboard.up('KeyW');
  s = await S();
  check('Стена T-развилки не пропускает (z ≥ 8.3)', s.player.z >= 8.29, `z=${s.player.z.toFixed(3)}`);
  check('Движение по прямой не сносит вбок', Math.abs(s.player.x - start.player.x) < 0.05, `x=${s.player.x.toFixed(3)}`);
  // поворот стрелкой не двигает игрока
  const beforeTurn = await S();
  await page.keyboard.down('ArrowLeft');
  await waitGameTime(0.5);
  await page.keyboard.up('ArrowLeft');
  s = await S();
  check(
    'Поворот камеры не двигает игрока',
    Math.abs(s.player.yaw - beforeTurn.player.yaw) > 0.3 && Math.hypot(s.player.x - beforeTurn.player.x, s.player.z - beforeTurn.player.z) < 0.02,
    `Δyaw=${(s.player.yaw - beforeTurn.player.yaw).toFixed(2)}`,
  );
  // упираемся по диагонали в угол ниши (W+A) — игрок остаётся на полу и не входит в стены
  await walkTo(7, 6);
  await api('setLook', 0, 0);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyA');
  await waitGameTime(2.5);
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');
  s = await S();
  check('Диагональ в угол не выводит за стены', await api('positionValid'), `x=${s.player.x.toFixed(2)} z=${s.player.z.toFixed(2)}`);
  // возвращаемся в центр развилки
  await walkTo(7, 4);

  // ================================================================ 3. импульс и восстановление
  await api('setLook', -Math.PI / 2, 0); // смотрим вправо (восток)
  await page.keyboard.press('KeyQ');
  await waitGameTime(0.15);
  s = await S();
  check('Q выпускает импульс', s.pulse.count === 1 && s.pulse.cooldown > 1.5, `cooldown=${s.pulse.cooldown.toFixed(2)}`);
  const pulsePos = { x: s.player.x, z: s.player.z };
  let v = await api('validateLastScan');
  check('Точки импульса лежат только на видимых поверхностях (не сквозь стены)', v && v.total > 200 && v.blocked === 0 && v.insideSolid === 0, JSON.stringify(v));
  await page.keyboard.press('KeyQ');
  await waitGameTime(0.1);
  s = await S();
  check('Повторный Q во время восстановления не срабатывает', s.pulse.count === 1);
  check('Волна на развилке проявляет отпечатки на стене', s.traces > 0);
  await waitGameTime(0.12);
  await shot('02-pulse-junction');
  s = await waitState((x) => x.answered, 30000, 'ответ');
  check('После первого импульса звучит чужой ответ', s.answered);
  await waitGameTime(0.6);
  await shot('03-echo-answer');
  s = await S();
  check(
    'Существо идёт на ПОСЛЕДНЮЮ точку шума (место импульса)',
    ['listen', 'investigate'].includes(s.creature.state) &&
      s.creature.lastNoise &&
      Math.hypot(s.creature.lastNoise.x - pulsePos.x, s.creature.lastNoise.z - pulsePos.z) < 0.3,
    `state=${s.creature.state}`,
  );
  s = await waitState((x) => x.pulse.cooldown === 0, 30000, 'восстановление');
  check('Импульс восстанавливается (~2 с игрового времени)', s.pulse.cooldown === 0);

  // ================================================================ 4. прячемся: уходим от места импульса за угол (пешком)
  await walkTo(6, 6); // боковая часть стартовой ниши — за углом от развилки
  await api('setLook', 0, 0);
  check('Отпечатки гаснут после импульса', (await S()).traces === 0);
  s = await waitState((x) => x.creature.state === 'search' || x.phase !== 'playing', 120000, 'поиск');
  check('Существо дошло до места шума и ищет там, а не у игрока', s.phase === 'playing' && Math.hypot(s.creature.x - pulsePos.x, s.creature.z - pulsePos.z) < 1.0, `существо ${s.creature.x.toFixed(1)},${s.creature.z.toFixed(1)}`);
  await shot('04-hiding');
  s = await waitState((x) => x.creature.state === 'return' || x.creature.state === 'patrol' || x.phase !== 'playing', 120000, 'возврат');
  check('Не найдя игрока за углом, существо возвращается к патрулю', s.phase === 'playing' && ['return', 'patrol'].includes(s.creature.state), s.creature.state);

  // ================================================================ 5. дверь без питания → щиток → выход (пешком)
  await api('freezeCreature', true);
  await api('creatureTeleport', 31, 3); // на дальнем обходе — чтобы проверка маршрута не зависела от патруля
  s = await walkTo(2, 4);
  await api('setLook', Math.PI / 2, 0); // на запад, к двери
  await waitGameTime(0.2);
  s = await S();
  check('У двери появляется подсказка E', s.focus === 'door' && (await visible('#prompt.on')));
  await page.keyboard.press('KeyE');
  await waitGameTime(0.3);
  s = await S();
  check('Без питания дверь не открывается и объясняет почему', s.phase === 'playing' && !s.powered && (await page.locator('#caption').textContent()).includes('Нет питания'));
  await shot('05-door-unpowered');
  s = await walkTo(23, 4); // короткий тёмный путь до щитовой
  await api('setLook', -Math.PI / 2, 0);
  await waitGameTime(0.2);
  s = await S();
  check('У щитка есть подсказка E', s.focus === 'panel');
  await api('freezeCreature', false);
  await page.keyboard.press('KeyE');
  await waitGameTime(0.3);
  s = await S();
  check('E на щитке включает питание выхода', s.powered);
  check('Щиток шумит: существо идёт к щитку', ['listen', 'investigate'].includes(s.creature.state) && s.creature.lastNoise && s.creature.lastNoise.x > 44, JSON.stringify(s.creature.lastNoise));
  check('Цель обновилась', (await page.locator('#objective').textContent()).includes('Вернуться'));
  await shot('06-panel-on');
  // существо идёт к щитку по обходу (оно было на севере) — уходим коротким путём, без заморозки
  s = await walkTo(12, 4);
  check('Ушли из щитовой другим путём, не встретив существо', s.phase === 'playing', s.creature.state);
  s = await walkTo(2, 4);
  await api('setLook', Math.PI / 2, 0);
  await waitGameTime(0.2);
  await page.keyboard.press('KeyE');
  s = await waitState((x) => x.phase !== 'playing', 20000, 'победа');
  check('E у запитанной двери завершает игру победой', s.phase === 'won');
  await sleep(600);
  check('Экран победы показан', (await visible('#end')) && (await page.locator('#end-title').textContent()).includes('выбрались'));
  await shot('07-win');

  // ================================================================ 6. перезапуск без перезагрузки
  await page.click('#btn-again');
  s = await waitState((x) => x.phase === 'playing', 10000, 'рестарт');
  check(
    '«Заново» возвращает на старт и чистит состояние',
    Math.abs(s.player.x - 15) < 0.01 && Math.abs(s.player.z - 13) < 0.2 && s.creature.state === 'dormant' && s.pulse.count === 0 && !s.powered && !s.answered && s.scanActive === 0,
    JSON.stringify({ p: s.player, c: s.creature.state, scan: s.scanActive }),
  );

  // ================================================================ 7. пауза
  await page.keyboard.down('KeyW');
  await waitGameTime(0.4);
  await page.keyboard.up('KeyW');
  await waitGameTime(0.2);
  await page.keyboard.press('Escape');
  s = await waitState((x) => x.phase === 'paused', 5000, 'пауза');
  check('Escape ставит паузу', s.phase === 'paused' && (await visible('#pause')));
  const pausedAt = s;
  await sleep(1500);
  s = await S();
  check('На паузе игровое время стоит', s.runTime === pausedAt.runTime);
  await page.click('#btn-resume');
  s = await waitState((x) => x.phase === 'playing', 5000, 'продолжить');
  check('«Продолжить» не переносит игрока на старт', Math.hypot(s.player.x - pausedAt.player.x, s.player.z - pausedAt.player.z) < 0.01, `z=${s.player.z.toFixed(2)}`);

  // ================================================================ 8. проигрыш
  await page.evaluate(() => document.getElementById('notice')?.classList.add('hidden'));
  await page.keyboard.press('KeyQ');
  s = await waitState((x) => x.answered, 20000, 'ответ 2');
  await waitState((x) => x.creature.state === 'investigate', 20000, 'идёт на шум');
  // встаём у него на пути в коридоре
  await api('teleport', 25, 9, -Math.PI / 2);
  s = await waitState((x) => x.threat > 0.4 || x.phase !== 'playing', 60000, 'напряжение');
  const dangerOpacity = Number(await page.evaluate(() => getComputedStyle(document.getElementById('danger')).opacity));
  check('Существо приближается — растёт «напряжение» и видна красная виньетка', s.phase === 'playing' && s.threat > 0.4 && dangerOpacity > 0.15, `threat=${s.threat.toFixed(2)} opacity=${dangerOpacity}`);
  s = await waitState((x) => x.phase !== 'playing', 60000, 'встреча');
  check('Столкновение с существом завершает попытку', s.phase === 'lost');
  await sleep(1800);
  check('Экран проигрыша показан', (await visible('#end')) && (await page.locator('#end-title').textContent()).includes('нашло'));
  await shot('08-lose');
  await page.click('#btn-again');
  s = await waitState((x) => x.phase === 'playing', 10000, 'рестарт 2');
  check('После проигрыша «Заново» снова даёт чистую попытку', s.creature.state === 'dormant' && s.pulse.count === 0 && Math.abs(s.player.z - 13) < 0.2);
  check('После «Заново» виньетка угрозы сброшена', s.threat === 0 && Number(await page.evaluate(() => getComputedStyle(document.getElementById('danger')).opacity)) === 0);

  // ================================================================ 9. отладка и уменьшенные эффекты
  await page.keyboard.press('F3');
  await waitGameTime(0.3);
  check('F3 включает режим отладки', await visible('#debug'));
  await page.keyboard.press('F3');
  await waitGameTime(0.2);
  check('Режим отладки выключается', !(await visible('#debug')));

  // Проверка отвлечения в прямом коридоре без подмены реакции ИИ.
  await page.keyboard.press('KeyR');
  await waitGameTime(.2);
  check('Гайка остаётся до первого отклика', !(await S()).decoy.used);
  await api('teleport', 23, 9, -Math.PI / 2);
  await waitState(x => x.answered);
  await page.keyboard.press('KeyR');
  s = await waitState(x => x.decoy.used && !x.decoy.flying, 30000, 'бросок');
  const target = s.creature.lastNoise;
  check('Слушатель идёт на звон впереди игрока', target && target.x > 30 && target.x < 35 && Math.abs(target.z - 9) < .1);
  await api('setLook', Math.PI / 2, 0);
  await page.keyboard.press('KeyR');
  await waitGameTime(.5);
  s = await S();
  check('Повторный бросок невозможен', !s.decoy.flying && target?.x === s.creature.lastNoise?.x);
  await page.keyboard.press('Escape');
  await page.click('#btn-pause-controls');
  await page.click('#btn-controls-back');
  check('Из управления можно вернуться на паузу', await visible('#pause'));
  await page.click('#btn-restart');
  await waitGameTime(.2);
  check('На новой попытке гайка возвращается', !(await S()).decoy.used);
  await api('teleport', 23, 9, -Math.PI / 2);
  await waitState(x => x.answered);
  await page.keyboard.press('KeyQ');
  await waitGameTime(.32);
  s = await S();
  check('После пробуждения без импульса первый Q тоже слышен', Math.abs(s.creature.lastNoise?.x - 23) < .1);
  await api('teleport', 13, 13, 0);
  await waitState(x => x.pulse.cooldown === 0);
  await page.keyboard.press('KeyQ');
  await waitGameTime(.45);
  check('В укрытии проявляется след', (await S()).traces > 0);
  await shot('09-trace');

  check('Нет ошибок JavaScript в консоли', errors.length === 0, errors.slice(0, 3).join(' | '));
  s = await S();
  console.log(`\nFPS в этом браузере: ${s.fps.toFixed(0)} (${args.software ? "SwiftShader" : "стандартный WebGL"})`);

  await browser.close();
  await server.stop();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nИтого: ${results.length - failed.length}/${results.length} PASS`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
