/**
 * Клавиатура, мышь и захват указателя.
 * Если захват мыши недоступен, обзор работает стрелками (резервное управление).
 */
export type PointerLockListener = (locked: boolean) => void;

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  locked = false;
  /** Клавиши, заданные отладочным API (автотесты), складываются с реальными. */
  readonly virtualKeys = new Set<string>();
  private lockListeners: PointerLockListener[] = [];
  private lockErrorListeners: (() => void)[] = [];
  private lockRequestedAt = 0;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || (e.target instanceof HTMLButtonElement && e.code === 'Space')) return;
      if (isGameKey(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // защита от редких скачков movementX при захвате в некоторых браузерах
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.target;
      for (const l of this.lockListeners) l(this.locked);
    });
    document.addEventListener('pointerlockerror', () => {
      for (const l of this.lockErrorListeners) l();
    });
  }

  onLockChange(l: PointerLockListener): void {
    this.lockListeners.push(l);
  }

  onLockError(l: () => void): void {
    this.lockErrorListeners.push(l);
  }

  /** Запрос захвата. Должен вызываться из обработчика клика. */
  requestLock(): void {
    this.lockRequestedAt = performance.now();
    try {
      const res = this.target.requestPointerLock() as unknown;
      if (res && typeof (res as Promise<void>).catch === 'function') {
        (res as Promise<void>).catch(() => {
          for (const l of this.lockErrorListeners) l();
        });
      }
    } catch {
      for (const l of this.lockErrorListeners) l();
    }
  }

  /** Захват был запрошен недавно (чтобы не путать «ещё не успел» с ошибкой). */
  lockPending(): boolean {
    return !this.locked && performance.now() - this.lockRequestedAt < 1200;
  }

  releaseLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(code: string): boolean {
    return this.keys.has(code) || this.virtualKeys.has(code);
  }

  /** Нажатие в этом кадре (однократное). */
  consume(code: string): boolean {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  pressVirtual(code: string): void {
    this.pressed.add(code);
  }

  endFrame(): void {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  clear(): void {
    this.keys.clear();
    this.pressed.clear();
    this.virtualKeys.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}

function isGameKey(code: string): boolean {
  return (
    code === 'KeyW' ||
    code === 'KeyA' ||
    code === 'KeyS' ||
    code === 'KeyD' ||
    code === 'KeyQ' ||
    code === 'KeyR' ||
    code === 'KeyE' ||
    code === 'Space' ||
    code.startsWith('Arrow')
  );
}
