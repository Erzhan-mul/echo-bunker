/**
 * Таймеры в игровом времени: на паузе замирают, при перезапуске очищаются.
 * Вместо setTimeout — чтобы ничего «старого» не сработало в новой попытке.
 */
export class Scheduler {
  private tasks: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 1;
  private now = 0;

  after(delay: number, fn: () => void): number {
    const id = this.nextId++;
    this.tasks.push({ at: this.now + delay, fn, id });
    return id;
  }

  cancel(id: number): void {
    this.tasks = this.tasks.filter((t) => t.id !== id);
  }

  update(now: number): void {
    this.now = now;
    // задачи могут добавлять новые — обрабатываем снимок
    const due = this.tasks.filter((t) => t.at <= now).sort((a, b) => a.at - b.at || a.id - b.id);
    if (!due.length) return;
    this.tasks = this.tasks.filter((t) => t.at > now);
    for (const t of due) t.fn();
  }

  clear(): void {
    this.tasks = [];
    this.now = 0;
  }

  get pending(): number {
    return this.tasks.length;
  }
}
