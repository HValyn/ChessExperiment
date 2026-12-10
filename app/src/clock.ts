// Chess clock with per-side base time and increment (so "panic" modes can give you less
// time than the bot). Pure logic: the current time is passed in, so it is easy to test.

export interface SideTime {
  baseMs: number;
  incMs: number;
}

export interface TimeMode {
  id: string;
  name: string;
  you?: SideTime; // undefined = no clock
  bot?: SideTime;
}

const t = (min: number, incSec = 0): SideTime => ({ baseMs: min * 60_000, incMs: incSec * 1000 });

export const TIME_MODES: TimeMode[] = [
  { id: 'none', name: 'No clock' },
  { id: '10+0', name: 'Rapid 10+0', you: t(10), bot: t(10) },
  { id: '5+0', name: 'Blitz 5+0', you: t(5), bot: t(5) },
  { id: '3+2', name: 'Blitz 3+2', you: t(3, 2), bot: t(3, 2) },
  { id: '3+0', name: 'Blitz 3+0', you: t(3), bot: t(3) },
  { id: 'panic-1v3', name: 'Panic: you 1:00 vs bot 3:00', you: t(1), bot: t(3) },
  { id: 'panic-inc', name: 'Panic: you 0:15 +3s/move', you: t(0.25, 3), bot: t(3, 2) },
  { id: 'panic-30', name: 'Panic: you 0:30 +1 vs bot 3:00', you: t(0.5, 1), bot: t(3) },
];

export class GameClock {
  private left: Record<'white' | 'black', number>;
  private running: 'white' | 'black' | null = null;
  private since = 0; // when the running side's clock started

  constructor(
    private times: Record<'white' | 'black', SideTime>,
  ) {
    this.left = { white: times.white.baseMs, black: times.black.baseMs };
  }

  /** Milliseconds left for a side at time `now` (never below 0). */
  remaining(side: 'white' | 'black', now: number): number {
    const used = this.running === side ? now - this.since : 0;
    return Math.max(0, this.left[side] - used);
  }

  /** Start (or restart) the clock of the side to move. */
  start(side: 'white' | 'black', now: number) {
    this.running = side;
    this.since = now;
  }

  /** The side to move made a move: stop its clock, add its increment, start the other one. */
  press(now: number): void {
    if (!this.running) return;
    const side = this.running;
    this.left[side] = this.remaining(side, now) + this.times[side].incMs;
    this.start(side === 'white' ? 'black' : 'white', now);
  }

  stop(now: number) {
    if (this.running) this.left[this.running] = this.remaining(this.running, now);
    this.running = null;
  }

  /** The side whose flag fell, if any. */
  flagged(now: number): 'white' | 'black' | null {
    if (this.running && this.remaining(this.running, now) === 0) return this.running;
    return null;
  }

  get active() {
    return this.running;
  }
}

/** "4:59", "0:09.3" (tenths under 10 s), "1:02:00" over an hour. */
export function formatClock(ms: number): string {
  const s = ms / 1000;
  if (s < 10) return `0:0${s.toFixed(1)}`;
  const total = Math.floor(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** PGN clock comment value, e.g. "0:02:58.4". */
export function pgnClock(ms: number): string {
  const s = ms / 1000;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(1).padStart(4, '0');
  return `${h}:${String(m).padStart(2, '0')}:${sec}`;
}

/**
 * How long a bot "thinks": roughly human-paced, faster when short of time,
 * and never more than ~1/25 of its remaining time.
 */
export function botThinkMs(remainingMs: number | null, rand = Math.random): number {
  const human = 600 + rand() * 2400; // 0.6–3 s
  if (remainingMs === null) return Math.min(human, 1200); // no clock: don't make you wait
  return Math.max(150, Math.min(human, remainingMs / 25));
}
