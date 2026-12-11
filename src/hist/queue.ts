/**
 * Event queue: a binary min-heap ordered by (day, sequence). The sequence number makes the order of
 * events on the same day the order they were scheduled, so the history is deterministic.
 */
export class EventQueue<T> {
  private readonly days: number[] = [];
  private readonly seqs: number[] = [];
  private readonly items: T[] = [];
  private seq = 0;

  get size(): number {
    return this.items.length;
  }

  push(day: number, item: T): void {
    this.days.push(day);
    this.seqs.push(this.seq++);
    this.items.push(item);
    this.up(this.items.length - 1);
  }

  /** Day of the next event, or Infinity. */
  peekDay(): number {
    return this.items.length ? this.days[0]! : Infinity;
  }

  /** Remove and return the next event if it is due on or before `day`. */
  popDue(day: number): T | undefined {
    if (!this.items.length || this.days[0]! > day) return undefined;
    const top = this.items[0]!;
    const last = this.items.length - 1;
    this.swap(0, last);
    this.days.pop();
    this.seqs.pop();
    this.items.pop();
    if (this.items.length) this.down(0);
    return top;
  }

  private less(a: number, b: number): boolean {
    return this.days[a]! < this.days[b]! || (this.days[a] === this.days[b] && this.seqs[a]! < this.seqs[b]!);
  }

  private swap(a: number, b: number): void {
    [this.days[a], this.days[b]] = [this.days[b]!, this.days[a]!];
    [this.seqs[a], this.seqs[b]] = [this.seqs[b]!, this.seqs[a]!];
    [this.items[a], this.items[b]] = [this.items[b]!, this.items[a]!];
  }

  private up(k: number): void {
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (!this.less(k, p)) break;
      this.swap(k, p);
      k = p;
    }
  }

  private down(k: number): void {
    const n = this.items.length;
    for (;;) {
      const l = 2 * k + 1;
      const r = l + 1;
      let m = k;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === k) break;
      this.swap(k, m);
      k = m;
    }
  }
}
