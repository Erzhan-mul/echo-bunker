/**
 * DOM-интерфейс: меню, пауза, настройки, экран конца и HUD.
 * UI не знает правил игры — Game вызывает его методы и подписывается на кнопки.
 */
import type { Settings } from '../settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Нет элемента #${id}`);
  return el as T;
};

export type Screen = 'menu' | 'pause' | 'settings' | 'controls' | 'end' | 'none';

export interface UiHandlers {
  play(): void;
  resume(): void;
  restart(): void;
  toMenu(): void;
  settingsChanged(s: Settings): void;
  noticeClicked(): void;
}

export class UI {
  private readonly hud = $('hud');
  private readonly objective = $('objective');
  private readonly prompt = $('prompt');
  private readonly caption = $('caption');
  private readonly hint = $('hint');
  private readonly pulse = $('pulse');
  private readonly pulseFill = $('pulse-fill');
  private readonly notice = $('notice');
  private readonly debug = $('debug');
  private readonly flash = $('flash');
  private readonly danger = $('danger');
  private readonly screens: Record<Exclude<Screen, 'none'>, HTMLElement> = {
    menu: $('menu'),
    pause: $('pause'),
    settings: $('settings'),
    controls: $('controls'),
    end: $('end'),
  };
  private settingsReturn: Screen = 'menu';
  private captionTimer = 0;
  private hintTimer = 0;
  private objectiveFlashTimer = 0;
  current: Screen = 'menu';

  constructor(
    private settings: Settings,
    h: UiHandlers,
  ) {
    $('btn-play').addEventListener('click', () => h.play());
    $('btn-settings').addEventListener('click', () => this.openSettings('menu'));
    $('btn-resume').addEventListener('click', () => h.resume());
    $('btn-pause-settings').addEventListener('click', () => this.openSettings('pause'));
    $('btn-restart').addEventListener('click', () => h.restart());
    $('btn-menu').addEventListener('click', () => h.toMenu());
    $('btn-again').addEventListener('click', () => h.restart());
    $('btn-end-menu').addEventListener('click', () => h.toMenu());
    $('btn-settings-back').addEventListener('click', () => this.show(this.settingsReturn));
    $('btn-controls').addEventListener('click', () => this.show('controls'));
    $('btn-pause-controls').addEventListener('click', () => {
      this.settingsReturn = 'pause';
      this.show('controls');
    });
    $('btn-controls-back').addEventListener('click', () => this.show(this.settingsReturn));
    window.addEventListener('keydown', e => {
      if (e.code === 'Escape' && (this.current === 'settings' || this.current === 'controls')) this.show(this.settingsReturn);
    });
    this.notice.addEventListener('click', () => h.noticeClicked());

    const sens = $<HTMLInputElement>('set-sens');
    const vol = $<HTMLInputElement>('set-vol');
    const exposure = $<HTMLInputElement>('set-exposure');
    const mute = $<HTMLInputElement>('set-mute');
    const reduced = $<HTMLInputElement>('set-reduced');
    const dbg = $<HTMLInputElement>('set-debug');
    const sync = () => {
      sens.value = String(this.settings.sensitivity);
      vol.value = String(this.settings.volume);
      exposure.value = String(this.settings.exposure);
      mute.checked = this.settings.muted;
      reduced.checked = this.settings.reducedEffects;
      dbg.checked = this.settings.debug;
      $('sens-val').textContent = `×${this.settings.sensitivity.toFixed(2)}`;
      $('vol-val').textContent = `${Math.round(this.settings.volume * 100)}%`;
      $('exposure-val').textContent = `${Math.round(this.settings.exposure * 100)}%`;
    };
    const changed = () => {
      this.settings = {
        sensitivity: parseFloat(sens.value),
        volume: parseFloat(vol.value),
        exposure: parseFloat(exposure.value),
        muted: mute.checked,
        reducedEffects: reduced.checked,
        debug: dbg.checked,
      };
      sync();
      h.settingsChanged(this.settings);
    };
    for (const el of [sens, vol, exposure]) el.addEventListener('input', changed);
    for (const el of [mute, reduced, dbg]) el.addEventListener('change', changed);
    this.syncSettings = (s: Settings) => {
      this.settings = s;
      sync();
    };
    sync();
  }

  syncSettings: (s: Settings) => void;

  setLoading(text: string | null): void {
    const el = $('load-status');
    el.textContent = text ?? '';
    ($('btn-play') as HTMLButtonElement).disabled = text !== null;
  }

  show(screen: Screen): void {
    this.current = screen;
    for (const [k, el] of Object.entries(this.screens)) el.classList.toggle('hidden', k !== screen);
    if (screen === 'menu' || screen === 'pause') this.settingsReturn = screen;
    const focusId = {
      menu: 'btn-play', pause: 'btn-resume', end: 'btn-again', settings: 'btn-settings-back',
      controls: 'btn-controls-back', none: null,
    }[screen];
    if (focusId) requestAnimationFrame(() => $(focusId).focus({ preventScroll: true }));
  }

  private openSettings(from: Screen): void {
    this.settingsReturn = from;
    this.show('settings');
  }

  setHudVisible(v: boolean): void {
    this.hud.classList.toggle('hidden', !v);
  }

  setObjective(text: string, highlight = false): void {
    this.objective.textContent = text;
    if (highlight) {
      this.objective.classList.add('updated');
      this.objectiveFlashTimer = 4;
    }
  }

  setPrompt(html: string | null): void {
    if (html && this.prompt.innerHTML !== html) this.prompt.innerHTML = html;
    this.prompt.classList.toggle('on', !!html);
  }

  /** Короткая визуальная подсказка к звуковому событию (работает и без звука). */
  showCaption(text: string, kind: 'threat' | 'info' = 'threat', seconds = 2.8): void {
    this.caption.textContent = text;
    this.caption.classList.toggle('info', kind === 'info');
    this.caption.classList.add('on');
    this.captionTimer = seconds;
  }

  showHint(html: string, seconds = 5): void {
    this.hint.innerHTML = html;
    this.hint.classList.add('on');
    this.hintTimer = seconds;
  }

  hideHint(): void {
    this.hint.classList.remove('on');
    this.hintTimer = 0;
  }

  setPulse(readiness: number): void {
    this.pulseFill.style.width = `${Math.round(readiness * 100)}%`;
    this.pulse.classList.toggle('ready', readiness >= 1);
    this.pulse.classList.toggle('cooling', readiness < 1);
  }

  setDecoy(available: boolean): void {
    $('decoy').classList.toggle('hidden', !available);
  }

  setNotice(html: string | null): void {
    if (html) this.notice.innerHTML = html;
    this.notice.classList.toggle('hidden', !html);
  }

  setDebug(text: string | null): void {
    this.debug.classList.toggle('hidden', text === null);
    if (text !== null) this.debug.textContent = text;
  }

  /** Виньетка угрозы: opacity 0…1. */
  setDanger(opacity: number): void {
    const v = opacity < 0.005 ? '0' : opacity.toFixed(3);
    if (this.danger.style.opacity !== v) this.danger.style.opacity = v;
  }

  setFlash(on: boolean): void {
    this.flash.classList.toggle('on', on);
  }

  showEnd(title: string, text: string, stats: string): void {
    $('end-title').textContent = title;
    $('end-text').textContent = text;
    $('end-stats').textContent = stats;
    this.show('end');
  }

  /** Таймеры подсказок идут в игровом времени (на паузе замирают). */
  tick(dt: number): void {
    if (this.captionTimer > 0) {
      this.captionTimer -= dt;
      if (this.captionTimer <= 0) this.caption.classList.remove('on');
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.remove('on');
    }
    if (this.objectiveFlashTimer > 0) {
      this.objectiveFlashTimer -= dt;
      if (this.objectiveFlashTimer <= 0) this.objective.classList.remove('updated');
    }
  }

  resetTransient(): void {
    this.caption.classList.remove('on');
    this.hint.classList.remove('on');
    this.objective.classList.remove('updated');
    this.captionTimer = this.hintTimer = this.objectiveFlashTimer = 0;
    this.setPrompt(null);
    this.setFlash(false);
    this.setDanger(0);
  }
}
