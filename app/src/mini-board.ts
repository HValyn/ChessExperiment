// A small board for training screens: shows a position and reports a legal move the user makes.
// Rules are chess.js; promotion is always to a queen (fine for training prompts).
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { Chess, type Move } from 'chess.js';

export class MiniBoard {
  readonly cg: Api;
  private fen = new Chess().fen();
  private onMove: ((m: Move) => void) | null = null;

  constructor(el: HTMLElement) {
    this.cg = Chessground(el, {
      movable: { free: false, showDests: true, events: { after: (o, d) => this.moved(o, d) } },
      highlight: { lastMove: true, check: true },
      animation: { duration: 200 },
      drawable: { enabled: false },
    });
  }

  /**
   * Show `fen`. If `onMove` is given, the side to move can move and onMove gets the legal move;
   * the board then waits for the caller to show the next position.
   */
  show(fen: string, opts: { orientation?: 'white' | 'black'; lastMove?: [string, string]; onMove?: (m: Move) => void; shapes?: DrawShape[] } = {}) {
    this.fen = fen;
    this.onMove = opts.onMove ?? null;
    const pos = new Chess(fen);
    const turn = pos.turn() === 'w' ? 'white' : 'black';
    const dests = new Map<Key, Key[]>();
    for (const m of pos.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    this.cg.set({
      fen,
      orientation: opts.orientation ?? this.cg.state.orientation,
      turnColor: turn,
      lastMove: opts.lastMove as Key[] | undefined,
      check: pos.inCheck() ? turn : false,
      movable: { color: this.onMove ? turn : undefined, dests },
      drawable: { autoShapes: opts.shapes ?? [] },
    });
  }

  /** Draw arrows/circles, e.g. the correct answer. */
  shapes(shapes: DrawShape[]) {
    this.cg.set({ drawable: { autoShapes: shapes } });
  }

  /** Stop accepting moves. */
  lock() {
    this.onMove = null;
    this.cg.set({ movable: { color: undefined } });
  }

  private moved(from: Key, to: Key) {
    const cb = this.onMove;
    if (!cb) return;
    let mv: Move;
    try {
      mv = new Chess(this.fen).move({ from, to, promotion: 'q' });
    } catch {
      return this.show(this.fen, { onMove: cb });
    }
    this.lock();
    cb(mv);
  }
}

/** An arrow from a UCI move or {from,to}. */
export const arrow = (from: string, to: string, brush = 'green'): DrawShape => ({ orig: from as Key, dest: to as Key, brush });
