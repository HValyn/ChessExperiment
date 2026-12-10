// Review panel under the board: opening name, "Review game" (Stockfish on every position),
// move labels, accuracy, eval graph, clock graph, and saving your mistakes as drill puzzles.
import { Chess } from 'chess.js';
import type { BoardScreen } from './board';
import type { Engine } from './engine';
import { db } from './db';
import { loadOpenings, openingFor } from './openings';
import { analyseGame, clockSeries, gameKey, puzzlesFrom, reviewMoves, summarise, winFor, type MoveReview, type PlyEval } from './review';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SVGNS = 'http://www.w3.org/2000/svg';


interface Done {
  key: string;
  plies: number;
  evals: PlyEval[];
  reviews: MoveReview[];
}

export class ReviewView {
  private done: Done | null = null;
  private running = false;
  private cancel = false;

  constructor(
    private board: BoardScreen,
    private getProfile: () => string | null,
    private onPuzzlesAdded: () => void,
  ) {
    $('btn-review').onclick = () => this.run();
    $('btn-review-stop').onclick = () => (this.cancel = true);
    board.onChange(() => this.refresh());
  }

  /** Called on every board change: keep the opening name and charts in sync. */
  private async refresh() {
    const game = this.board.getGame();
    const moves = game.history({ verbose: true });
    if (this.done && (this.done.key !== (this.board.context.url ?? gameKey(game)) || this.done.plies !== moves.length)) {
      this.done = null; // the game changed: the old review no longer applies
      $('review-summary').textContent = '';
      $('eval-chart').replaceChildren();
    }
    if (this.done) this.drawEval();
    this.drawClocks(game);
    const fens = moves.length ? [moves[0].before, ...moves.map((m) => m.after)] : [game.fen()];
    const o = openingFor(fens, await loadOpenings().catch(() => ({})));
    $('opening').textContent = o ? `${o.eco} ${o.name}` : '';
    $<HTMLButtonElement>('btn-review').disabled = this.running || moves.length === 0;
  }

  /** Analyse the whole game, label moves, save the summary and any new puzzles. */
  async run() {
    if (this.running || !this.board.getGame().history().length) return;
    this.running = true;
    this.cancel = false;
    $<HTMLButtonElement>('btn-review').disabled = true;
    $('btn-review-stop').hidden = false;
    this.board.releaseEngine();
    const res = await reviewGame(this.board.getGame().pgn(), { ...this.board.context, profile: this.getProfile() }, this.board.engineInstance(), {
      onProgress: (d, t) => ($('review-progress').textContent = `Analysing ${d}/${t}…`),
      cancelled: () => this.cancel,
    });
    this.running = false;
    $('btn-review-stop').hidden = true;
    $<HTMLButtonElement>('btn-review').disabled = false;
    if (!res) {
      $('review-progress').textContent = 'Review stopped. (Analysed positions are cached, so the next run is faster.)';
      return;
    }
    this.done = { key: res.key, plies: res.reviews.length, evals: res.evals, reviews: res.reviews };
    this.board.setLabels(new Map(res.reviews.filter((r) => r.label).map((r) => [r.ply, r.label!])));
    $('review-progress').textContent = res.message;
    if (res.newPuzzles) this.onPuzzlesAdded();
    this.renderSummary();
    this.drawEval();
  }

  private renderSummary() {
    if (!this.done) return;
    const parts = (['white', 'black'] as const).map((c) => {
      const s = summarise(this.done!.reviews, c);
      const who = this.board.context.color ? (c === this.board.context.color ? 'You' : 'Opponent') : c === 'white' ? 'White' : 'Black';
      return `${who}: ${s.accuracy?.toFixed(0) ?? '–'}% accuracy · ${s.counts.inaccuracy} ?! · ${s.counts.mistake} ? · ${s.counts.blunder} ??`;
    });
    $('review-summary').textContent = parts.join('\n');
  }

  // ---------- charts ----------

  /** White's win% after each move. Area from the bottom = White's share. */
  private drawEval() {
    const fig = $('eval-chart');
    if (!this.done) return fig.replaceChildren();
    const { evals, reviews } = this.done;
    const W = 600, H = 120, pad = 4;
    const n = evals.length - 1;
    const x = (ply: number) => pad + (ply / Math.max(1, n)) * (W - 2 * pad);
    const y = (pct: number) => pad + (1 - pct / 100) * (H - 2 * pad);
    const pts = evals.map((e, i) => [x(i), y(winFor(e, true))] as const);
    const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
    const area = `${line}L${x(n)},${H - pad}L${x(0)},${H - pad}Z`;

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': "White's winning chances by move" });
    svg.append(
      el('path', { d: area, class: 'eval-area' }),
      el('line', { x1: x(0), x2: x(n), y1: y(50), y2: y(50), class: 'midline' }),
      el('path', { d: line, class: 'eval-line' }),
    );
    for (const r of reviews) {
      if (!r.label) continue;
      svg.append(el('circle', { cx: x(r.ply), cy: pts[r.ply][1], r: 4.5, class: `mark ${r.label}` }));
    }
    svg.append(el('line', { x1: x(this.board.getPly()), x2: x(this.board.getPly()), y1: 0, y2: H, class: 'cursor' }));
    fig.replaceChildren(caption("White's winning chances by move (click to jump)"), svg);
    this.attachHover(svg, fig, W, n, x, (ply) => {
      const e = evals[ply];
      const pct = winFor(e, true).toFixed(0);
      const r = reviews[ply - 1];
      const marks = { inaccuracy: '?!', mistake: '?', blunder: '??' };
      const mv = r ? `${Math.ceil(ply / 2)}${r.color === 'white' ? '.' : '…'} ${r.san}${r.label ? marks[r.label] : ''}` : 'Start';
      const score = e.mate !== undefined ? `mate ${e.mate > 0 ? 'for White' : 'for Black'}` : `${((e.cp ?? 0) / 100).toFixed(1)}`;
      return `${mv} — White ${pct}% (${score})`;
    });
  }

  /** Remaining time after each move, from the PGN's %clk comments. */
  private drawClocks(game: Chess) {
    const fig = $('clock-chart');
    const s = clockSeries(game);
    if (s.white.length < 2 && s.black.length < 2) return fig.replaceChildren();
    const W = 600, H = 120, pad = 4, right = 64;
    const n = game.history().length;
    const max = Math.max(...s.white.map((p) => p[1]), ...s.black.map((p) => p[1]), 1);
    const x = (ply: number) => pad + (ply / Math.max(1, n)) * (W - pad - right);
    const top = 16; // headroom so the top label/line are never clipped
    const y = (sec: number) => top + (1 - sec / max) * (H - top - pad);
    const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    const you = this.board.context.color;
    const name = (c: 'white' | 'black') => (you ? (c === you ? 'You' : 'Opponent') : c === 'white' ? 'White' : 'Black');
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Clock remaining after each move' });
    for (const [val, yy] of [[max, y(max) + 4], [0, H - pad]] as const) {
      const t = el('text', { x: pad + 2, y: yy, class: 'axis-label' });
      t.textContent = fmt(val);
      svg.append(t);
    }
    // End labels: keep them inside the plot and at least 13px apart.
    const ends: { c: 'white' | 'black'; x: number; y: number }[] = [];
    (['white', 'black'] as const).forEach((c, i) => {
      const pts = s[c];
      if (!pts.length) return;
      const d = pts.map(([ply, sec], k) => `${k ? 'L' : 'M'}${x(ply).toFixed(1)},${y(sec).toFixed(1)}`).join('');
      svg.append(el('path', { d, class: `clock-line s${i + 1}` }));
      const [lp, ls] = pts[pts.length - 1];
      ends.push({ c, x: x(lp) + 6, y: y(ls) + 4 });
    });
    if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 13) {
      const [hi, lo] = ends[0].y <= ends[1].y ? [ends[0], ends[1]] : [ends[1], ends[0]];
      const mid = (hi.y + lo.y) / 2;
      hi.y = mid - 6.5;
      lo.y = mid + 6.5;
    }
    for (const e of ends) {
      const label = el('text', { x: e.x, y: Math.max(12, Math.min(H - 4, e.y)), class: 'end-label' });
      label.textContent = name(e.c);
      svg.append(label);
    }
    svg.append(el('line', { x1: x(this.board.getPly()), x2: x(this.board.getPly()), y1: 0, y2: H, class: 'cursor' }));
    const at = (pts: [number, number][], ply: number) => [...pts].reverse().find((p) => p[0] <= ply)?.[1];
    const legend = document.createElement('div');
    legend.className = 'legend';
    legend.innerHTML = `<span><i class="sw s1"></i></span><span><i class="sw s2"></i></span>`;
    legend.querySelectorAll('span')[0].append(name('white'));
    legend.querySelectorAll('span')[1].append(name('black'));
    fig.replaceChildren(caption('Clock remaining after each move (from the game’s clock data)'), legend, svg);
    this.attachHover(svg, fig, W - right + pad, n, x, (ply) =>
      (['white', 'black'] as const)
        .map((c) => {
          const v = at(s[c], ply);
          return v === undefined ? '' : `${name(c)} ${fmt(v)}`;
        })
        .filter(Boolean)
        .join(' · ') + ` (after move ${Math.ceil(ply / 2)})`,
    );
  }

  /** Crosshair + tooltip; click jumps the board to that move. */
  private attachHover(svg: SVGSVGElement, fig: HTMLElement, plotW: number, n: number, x: (ply: number) => number, text: (ply: number) => string) {
    const hair = el('line', { y1: 0, y2: 1000, class: 'hair', visibility: 'hidden' });
    svg.append(hair);
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    const plyAt = (ev: PointerEvent) => {
      const box = svg.getBoundingClientRect();
      const vx = ((ev.clientX - box.left) / box.width) * Number(svg.viewBox.baseVal.width);
      return Math.max(0, Math.min(n, Math.round(((vx - 4) / (plotW - 8)) * n)));
    };
    svg.addEventListener('pointermove', (ev) => {
      const ply = plyAt(ev);
      hair.setAttribute('x1', String(x(ply)));
      hair.setAttribute('x2', String(x(ply)));
      hair.setAttribute('visibility', 'visible');
      tip.textContent = text(ply);
      tip.hidden = false;
      const box = fig.getBoundingClientRect();
      tip.style.left = `${Math.min(ev.clientX - box.left + 10, box.width - 220)}px`;
    });
    svg.addEventListener('pointerleave', () => {
      hair.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    });
    svg.addEventListener('click', (ev) => this.board.goTo(plyAt(ev)));
    fig.append(tip);
  }
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function caption(text: string) {
  const c = document.createElement('figcaption');
  c.textContent = text;
  return c;
}

export interface ReviewContext {
  profile: string | null;
  url?: string; // stored game's key (Chess.com URL); defaults to gameKey() of the PGN
  color?: 'white' | 'black'; // your side, if known: only then are puzzles created
  source?: string;
}

/**
 * Review one game (PGN): analyse, label, save the review summary and new puzzles.
 * Returns null if cancelled. Used by the board's Review button and by My games' batch review.
 */
export async function reviewGame(
  pgn: string,
  ctx: ReviewContext,
  engine: Engine,
  opts: { onProgress?: (done: number, total: number) => void; cancelled?: () => boolean } = {},
) {
  const game = new Chess();
  game.loadPgn(pgn);
  const moves = game.history({ verbose: true });
  const evals = await analyseGame(game, engine, db, opts);
  if (!evals) return null;
  const reviews = reviewMoves(moves, evals);
  const key = ctx.url ?? gameKey(game);
  if (!ctx.color) {
    return { key, evals, reviews, newPuzzles: 0, message: 'Reviewed. (Open the game from My games, or play it here, to turn your mistakes into drill puzzles.)' };
  }
  const profile = ctx.profile ?? 'guest';
  const mine = summarise(reviews, ctx.color);
  const fens = [moves[0].before, ...moves.map((m) => m.after)];
  const opening = openingFor(fens, await loadOpenings().catch(() => ({})));
  await db.reviews.put({
    profile,
    url: key,
    reviewedAt: Date.now(),
    accuracy: mine.accuracy,
    opening: opening ? `${opening.eco} ${opening.name}` : undefined,
    counts: mine.counts,
  });
  const candidates = puzzlesFrom(reviews, evals, moves, { profile, url: key, color: ctx.color, source: ctx.source ?? 'a reviewed game', now: Date.now() });
  // Don't reset the progress of puzzles that already exist from an earlier review.
  const existing = new Set((await db.puzzles.bulkGet(candidates.map((p) => p.id))).filter(Boolean).map((p) => p!.id));
  const fresh = candidates.filter((p) => !existing.has(p.id));
  await db.puzzles.bulkPut(fresh);
  return { key, evals, reviews, newPuzzles: fresh.length, message: `Reviewed. ${fresh.length} new drill puzzle${fresh.length === 1 ? '' : 's'} from your mistakes.` };
}
