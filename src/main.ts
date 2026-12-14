import './style.css';
import { Game } from './game/game';
import { installTestApi } from './game/testApi';

function boot(): void {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  try {
    const game = new Game(canvas);
    // Отладочный API для автопрогона — только с ?test в адресе, в обычной игре его нет
    if (new URLSearchParams(location.search).has('test')) installTestApi(game);
  } catch (err) {
    console.error(err);
    const status = document.getElementById('load-status');
    if (status)
      status.textContent =
        'Не удалось запустить WebGL. Обновите браузер или включите аппаратное ускорение в его настройках.';
  }
}

boot();
