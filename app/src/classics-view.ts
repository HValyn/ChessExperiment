// Train → Guess the move: replay a famous game from the winner's side and guess each move.
// Exact move: 2 points. A different move the engine rates about as good: 1 point.
// Then the real move is played and the game goes on.
import { Chess, type Move } from 'chess.js';
import { CLASSICS, type Classic } from './classics';
import { db } from './db';
import { h, numbered } from './dom';
import type { Engine } from './engine';
import { arrow, type MiniBoard } from './mini-board';
import { THRESHOLDS, evalPosition, winFor } from './review';

const BEST_KEY = 'classics-best'; // localStorage: { [gameId]: best percentage }

export class ClassicsView {
  private game: Classic | null = null;
  private moves: Move[] = [];
  private ply = 0;
  private side: 'white' | 'black' = 'white';
  private points = 0;
  private max = 0;
  private token = 0;

  constructor(
    private root: HTMLElement,
    private mini: MiniBoard,
    private getEngine: () => Engine,
  ) {}

  render() {
    if (this.game) {
      this.token++;
      this.renderGame();
      this.advance();
      return;
    }
    const best = bests();
    this.root.replaceChildren(
      h('p', { className: 'meta' }, 'Replay a famous game as the winner. Guess each move: 2 points for the move that was played, 1 for a move the engine likes about as much.'),
      h(
        'ul',
        { className: 'classic-list' },
        ...CLASSICS.map((c) => {
          const b = h('button', {}, `${c.title}`, h('span', { className: 'meta' }, ` · ${c.white} – ${c.black}, ${c.event}${best[c.id] !== undefined ? ` · best ${best[c.id]}%` : ''}`));
          b.onclick = () => this.start(c);
          return h('li', {}, b);
        }),
      ),
    );
    this.mini.show(new Chess().fen(), { orientation: 'white' });
  }

  /** Called when another trainer takes the board: stop auto-playing moves. */
  leave() {
    this.token++;
  }

  private start(c: Classic) {
    this.token++;
    this.game = c;
    const g = new Chess();
    for (const m of c.moves.split(' ')) g.move(m);
    this.moves = g.history({ verbose: true });
    this.side = c.result === '0-1' ? 'black' : 'white';
    this.ply = 0;
    this.points = 0;
    this.max = 0;
    this.renderGame();
    this.advance();
  }

  private els = {
    status: h('p', { className: 'feedback' }),
    score: h('p', { className: 'meta' }),
    line: h('p', { className: 'mono meta' }),
  };

  private renderGame() {
    const c = this.game!;
    const hint = h('button', {}, 'Hint (−1)');
    hint.onclick = () => {
      const m = this.moves[this.ply];
      if (!m) return;
      this.mini.shapes([{ orig: m.from as never, brush: 'yellow' }]);
      this.points = Math.max(0, this.points - 1);
      this.renderScore();
    };
    const quit = h('button', {}, 'Choose another game');
    quit.onclick = () => {
      this.token++;
      this.game = null;
      this.render();
    };
    this.root.replaceChildren(
      h('h3', {}, c.title),
      h('p', { className: 'meta' }, `${c.white} – ${c.black}, ${c.event}. You play ${this.side === 'white' ? c.white : c.black} (${this.side}).`),
      h('p', {}, c.intro),
      this.els.status,
      this.els.score,
      h('div', { className: 'row' }, hint, quit),
      this.els.line,
    );
    this.renderScore();
  }

  private renderScore() {
    this.els.score.textContent = `Score: ${this.points} / ${this.max}`;
    this.els.line.textContent = numbered(this.moves.slice(0, this.ply).map((m) => m.san));
  }

  /** Play the opponent's moves automatically until it is your turn (or the game is over). */
  private async advance() {
    const token = this.token;
    while (this.ply < this.moves.length && colorOf(this.moves[this.ply]) !== this.side) {
      const m = this.moves[this.ply];
      this.mini.show(m.after, { orientation: this.side, lastMove: [m.from, m.to] });
      this.ply++;
      this.renderScore();
      await new Promise((r) => setTimeout(r, 500));
      if (token !== this.token) return;
    }
    if (this.ply >= this.moves.length) return this.finish();
    const fen = this.ply ? this.moves[this.ply - 1].after : new Chess().fen();
    const last = this.ply ? this.moves[this.ply - 1] : undefined;
    this.els.status.textContent = `Your move (move ${Math.floor(this.ply / 2) + 1}).`;
    this.mini.show(fen, { orientation: this.side, lastMove: last ? [last.from, last.to] : undefined, onMove: (mv) => this.guess(mv, fen) });
  }

  private async guess(mv: Move, fen: string) {
    const token = this.token;
    const real = this.moves[this.ply];
    this.max += 2;
    if (mv.san === real.san) {
      this.points += 2;
      this.els.status.textContent = `✔ ${real.san}: exactly what was played.`;
    } else {
      this.els.status.textContent = `${mv.san}? Checking with the engine…`;
      const white = this.side === 'white';
      const engine = this.getEngine();
      const yours = await evalPosition(mv.after, engine, db, 12).catch(() => null);
      const theirs = yours && (await evalPosition(real.after, engine, db, 12).catch(() => null));
      if (token !== this.token) return;
      const ok = yours && theirs && winFor(yours, white) >= winFor(theirs, white) - THRESHOLDS.inaccuracy;
      if (ok) this.points += 1;
      this.els.status.textContent = ok ? `≈ ${mv.san} is good too (+1). The game went ${real.san}.` : `✘ ${mv.san}. The game went ${real.san}.`;
      this.mini.show(fen, { lastMove: undefined, shapes: [arrow(real.from, real.to)] });
      await new Promise((r) => setTimeout(r, 1200));
      if (token !== this.token) return;
    }
    this.mini.show(real.after, { lastMove: [real.from, real.to] });
    this.ply++;
    this.renderScore();
    await new Promise((r) => setTimeout(r, 400));
    if (token === this.token) this.advance();
  }

  private finish() {
    const pct = this.max ? Math.round((100 * this.points) / this.max) : 0;
    const best = bests();
    const id = this.game!.id;
    const record = best[id] === undefined || pct > best[id];
    if (record) localStorage.setItem(BEST_KEY, JSON.stringify({ ...best, [id]: pct }));
    this.els.status.textContent = `Game over (${this.game!.result}). You scored ${this.points} / ${this.max} = ${pct}%${record ? ' — your best so far!' : ''}`;
    this.renderScore();
  }
}

const colorOf = (m: Move) => (m.color === 'w' ? 'white' : 'black');

function bests(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
  } catch {
    return {};
  }
}
