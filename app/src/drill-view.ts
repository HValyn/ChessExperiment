// "Drill": your own mistakes as puzzles, scheduled with spaced repetition.
// You get the position before your mistake and must find a better move. The engine's best
// move is right; any other move is also accepted if Stockfish says it keeps your winning
// chances within 5% of the best one.
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import { db, type Puzzle } from './db';
import type { Engine } from './engine';
import { winFor, THRESHOLDS } from './review';
import { schedule } from './srs';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class DrillView {
  private cg: Api | null = null;
  private current: Puzzle | null = null;
  private answered = false;

  constructor(
    private getProfile: () => string,
    private getEngine: () => Engine,
    private openGame: (p: Puzzle) => void,
  ) {
    $('drill-show').onclick = () => this.finish(false, 'Answer shown.');
    $('drill-next').onclick = () => this.next();
    $('drill-open').onclick = () => this.current && this.openGame(this.current);
  }

  /** Called when the tab is shown. */
  async refresh() {
    this.cg ??= Chessground($('drill-board'), {
      movable: { free: false, showDests: true, events: { after: (o, d) => this.onMove(o, d) } },
      highlight: { lastMove: true, check: true },
      drawable: { enabled: false },
    });
    if (!this.current || this.answered) await this.next();
    else await this.renderSummary();
  }

  private async dueList(): Promise<Puzzle[]> {
    const p = this.getProfile();
    return db.puzzles.where('[profile+due]').between([p, Dexie.minKey], [p, Date.now()], true, true).toArray();
  }

  private async renderSummary() {
    const p = this.getProfile();
    const total = await db.puzzles.where('profile').equals(p).count();
    const due = (await this.dueList()).length;
    $('drill-summary').textContent = total
      ? `${due} due now · ${total} in your queue`
      : 'No puzzles yet. Review a game (Board → Review game, or My games → Review newest) and your mistakes will appear here.';
  }

  async next() {
    await this.renderSummary();
    const due = await this.dueList();
    this.current = due[0] ?? null;
    this.answered = false;
    $('drill-feedback').textContent = '';
    $('drill-show').hidden = !this.current;
    $('drill-next').hidden = true;
    $('drill-open').hidden = !this.current;
    if (!this.current) {
      const upcoming = await db.puzzles.where('[profile+due]').between([this.getProfile(), Date.now()], [this.getProfile(), Dexie.maxKey]).first();
      $('drill-prompt').textContent = upcoming
        ? `All done for now. Next puzzle is due ${new Date(upcoming.due).toLocaleString()}.`
        : '';
      this.cg?.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', movable: { color: undefined }, lastMove: undefined });
      return;
    }
    const pz = this.current;
    const pos = new Chess(pz.fen);
    const side = pos.turn() === 'w' ? 'white' : 'black';
    const dests = new Map<Key, Key[]>();
    for (const m of pos.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    this.cg?.set({
      fen: pz.fen,
      orientation: side,
      turnColor: side,
      lastMove: undefined,
      check: pos.inCheck() ? side : false,
      movable: { color: side, dests },
      drawable: { autoShapes: [] },
    });
    $('drill-prompt').textContent =
      `${side === 'white' ? 'White' : 'Black'} to move. In your game (${pz.source}) you played ${pz.played} here — a ${pz.label}. Find a better move.`;
  }

  private async onMove(from: Key, to: Key) {
    const pz = this.current;
    if (!pz || this.answered) return;
    const pos = new Chess(pz.fen);
    let mv;
    try {
      mv = pos.move({ from, to, promotion: 'q' });
    } catch {
      return;
    }
    this.cg?.set({ movable: { color: undefined } });
    const uci = mv.from + mv.to + (mv.promotion ?? '');
    if (uci === pz.best || (mv.promotion && pz.best.startsWith(uci.slice(0, 4)))) return this.finish(true, `✔ ${mv.san} — that's the best move.`);
    if (mv.san === pz.played) return this.finish(false, `✘ ${mv.san} is the move you played in the game.`);
    if (pos.isCheckmate()) return this.finish(true, `✔ ${mv.san} is checkmate!`);

    $('drill-feedback').textContent = 'Checking your move with Stockfish…';
    const res = await this.getEngine().search(pos.fen(), 'depth 12', 20);
    if (!res?.info) return this.finish(false, 'Could not check that move (engine busy). Here is the answer.');
    const youWhite = mv.color === 'w';
    const after = winFor(res.info, youWhite);
    if (after >= pz.winBefore - THRESHOLDS.inaccuracy) return this.finish(true, `✔ ${mv.san} works too (keeps ${after.toFixed(0)}% winning chances).`);
    return this.finish(false, `✘ ${mv.san} drops your winning chances to ${after.toFixed(0)}% (best keeps about ${pz.winBefore}%).`);
  }

  private async finish(correct: boolean, msg: string) {
    const pz = this.current;
    if (!pz || this.answered) return;
    this.answered = true;
    const updated = schedule(pz, correct, Date.now());
    await db.puzzles.put(updated);
    const from = pz.best.slice(0, 2) as Key;
    const to = pz.best.slice(2, 4) as Key;
    this.cg?.set({ movable: { color: undefined }, drawable: { autoShapes: [{ orig: from, dest: to, brush: 'green' }] } });
    const when = correct ? `Next review: ${new Date(updated.due).toLocaleDateString()}.` : 'You will see it again soon.';
    $('drill-feedback').textContent = `${msg}  Best: ${pz.bestLine.join(' ')}.  ${when}`;
    $('drill-show').hidden = true;
    $('drill-next').hidden = false;
    this.renderSummary();
  }
}
