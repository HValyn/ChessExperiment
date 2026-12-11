// The board screen: chessground for display/input, chess.js for rules,
// plus move list, navigation, analysis and play-vs-bot (with clocks).
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import { Chess, type Move, type Square } from 'chess.js';
import { ANALYSIS_DEPTH, Engine, whiteWinPercent, type EngineInfo } from './engine';
import { detectInput } from './pgn';
import { OPPONENTS, chooseBotMove, type Opponent } from './bots';
import { GameClock, TIME_MODES, botThinkMs, formatClock, pgnClock, type TimeMode } from './clock';
import { completedTrap } from './traps';
import { pvToSan } from './san';

type Mode = 'free' | 'analysis' | 'play';
type Color = 'white' | 'black';
export interface GameEnd {
  result: 'win' | 'loss' | 'draw'; // from your point of view
  tag?: string;
  color: Color;
  pgn: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

export class BoardScreen {
  private cg: Api;
  private engine: Engine | null = null; // created on first use (loading WASM costs ~2 MB of RAM + time)
  private game = new Chess(); // the full main line; the board shows the position after `ply` moves
  private ply = 0;
  private mode: Mode = 'free';
  private labels = new Map<number, string>(); // ply -> "inaccuracy" | "mistake" | "blunder" (from review)
  private changeListeners: (() => void)[] = [];
  /** Your side and where the game came from, if known (lets the review create drill puzzles). */
  context: { color?: Color; source?: string; url?: string } = {};
  /** Called when a game vs the bot ends (spar stats use this). */
  private endListeners: ((e: GameEnd) => void)[] = [];
  /** Set by playFrom (e.g. a gambit spar); cleared by New / load. */
  private playTag: { tag: string; source: string } | null = null;

  // play mode
  private playerColor: Color = 'white';
  private opponent: Opponent = OPPONENTS.find((o) => o.id === 'maia-1100-human')!;
  private timeMode: TimeMode = TIME_MODES[0];
  private clock: GameClock | null = null;
  private result: string | null = null; // set when a played game is over
  private thinking = false;
  private token = 0; // bumped whenever the game is reset/changed, so stale bot replies are dropped
  private ticker: number | undefined;

  constructor() {
    this.cg = Chessground($('board'), {
      movable: { free: false, showDests: true, events: { after: (o, d) => this.onUserMove(o, d) } },
      premovable: { enabled: true },
      highlight: { lastMove: true, check: true },
      animation: { duration: 150 },
    });
    this.bindControls();
    this.update();
  }

  // ---------- position helpers ----------

  private moves(): Move[] {
    return this.game.history({ verbose: true });
  }

  private startFen(): string {
    return this.game.getHeaders().FEN ?? new Chess().fen();
  }

  private fenAt(ply: number): string {
    return ply === 0 ? this.startFen() : this.moves()[ply - 1].after;
  }

  /** A chess.js instance for the shown position. At the end of the line we use the real game
   *  (it knows the move history, so threefold repetition is detected). */
  private shown(): Chess {
    return this.ply === this.moves().length ? this.game : new Chess(this.fenAt(this.ply));
  }

  /** Cut the main line back to `ply` moves (used before playing a new move from an earlier position). */
  private truncate(ply: number) {
    while (this.moves().length > ply) this.game.undo();
    this.ply = Math.min(this.ply, ply);
  }

  private isPlaying(): boolean {
    return this.mode === 'play' && this.result === null;
  }

  // ---------- input ----------

  private async onUserMove(from: Key, to: Key) {
    const pos = new Chess(this.fenAt(this.ply));
    const piece = pos.get(from as Square);
    let promotion: string | undefined;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      // In a timed game there is no time for a dialog: auto-queen.
      promotion = this.isPlaying() && this.clock ? 'q' : await askPromotion();
    }
    this.playMove({ from, to, promotion });
  }

  private playMove(m: { from: string; to: string; promotion?: string }) {
    const pos = new Chess(this.fenAt(this.ply));
    let san: string;
    try {
      san = pos.move(m).san;
    } catch {
      this.update(); // illegal: snap the piece back
      return;
    }
    if (this.ply < this.moves().length) this.labels.clear(); // the reviewed line changed
    this.truncate(this.ply);
    const mover = colorName(this.game.turn());
    this.game.move(san);
    this.ply = this.moves().length;
    if (this.isPlaying()) this.afterPlayedMove(mover);
    this.update();
    if (this.isPlaying()) this.maybeBotMove();
  }

  // ---------- play mode ----------

  /** (Re)start a game vs the selected opponent from the current position. */
  private startPlay() {
    this.token++;
    this.engine?.stop();
    this.thinking = false;
    this.truncate(this.ply);
    this.result = null;
    $('play-note').textContent = '';
    const tm = this.timeMode;
    this.clock =
      tm.you && tm.bot
        ? new GameClock({ white: this.playerColor === 'white' ? tm.you : tm.bot, black: this.playerColor === 'black' ? tm.you : tm.bot })
        : null;
    const h = (k: string, v: string) => this.game.setHeader(k, v);
    h('Event', this.playTag ? this.playTag.source : 'Training game');
    h('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
    h(this.playerColor === 'white' ? 'White' : 'Black', 'You');
    h(this.playerColor === 'white' ? 'Black' : 'White', this.opponent.name);
    if (tm.you) h('TimeControl', tm.id);
    h('Result', '*');
    const vs = `vs ${this.opponent.name.split(' (')[0]} · ${new Date().toLocaleDateString()}`;
    this.context = { color: this.playerColor, source: this.playTag ? `${this.playTag.source} ${vs}` : vs };
    this.clock?.start(colorName(this.game.turn()), performance.now());
    this.cg.set({ orientation: this.playerColor });
    this.startTicker();
    this.update();
    this.maybeBotMove();
  }

  /** Clock + PGN bookkeeping after a move in a played game, then game-over checks. */
  private afterPlayedMove(mover: Color) {
    const now = performance.now();
    if (this.clock) {
      this.clock.press(now);
      this.game.setComment(`[%clk ${pgnClock(this.clock.remaining(mover, now))}]`);
    }
    const trap = completedTrap(this.game.history());
    if (trap) $('play-note').textContent = `🪤 ${trap.name}: ${trap.lesson}`;
    const g = this.game;
    if (g.isGameOver()) {
      const res = g.isCheckmate() ? (g.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
      this.endGame(res, statusText(g));
    }
  }

  private endGame(result: string, why: string) {
    this.clock?.stop(performance.now());
    this.result = result;
    this.game.setHeader('Result', result);
    this.token++;
    this.thinking = false;
    this.engine?.stop();
    const youWon = (result === '1-0' && this.playerColor === 'white') || (result === '0-1' && this.playerColor === 'black');
    const verdict = result === '1/2-1/2' ? 'Draw' : youWon ? 'You win' : 'You lose';
    const note = $('play-note').textContent;
    $('play-note').textContent = `${verdict}: ${why}. Press New for another game, or Review to analyse it.${note ? '  ' + note : ''}`;
    this.renderClocks();
    const score = result === '1/2-1/2' ? 'draw' : youWon ? 'win' : 'loss';
    for (const fn of this.endListeners) fn({ result: score, tag: this.playTag?.tag, color: this.playerColor, pgn: this.game.pgn() });
  }

  private startTicker() {
    clearInterval(this.ticker);
    if (!this.clock) {
      this.renderClocks();
      return;
    }
    this.ticker = window.setInterval(() => {
      if (!this.clock || this.result) return clearInterval(this.ticker);
      const flag = this.clock.flagged(performance.now());
      if (flag) {
        const winner = other(flag);
        const draw = !canMate(this.game, winner);
        const res = draw ? '1/2-1/2' : winner === 'white' ? '1-0' : '0-1';
        this.endGame(res, draw ? `${flag === this.playerColor ? 'you' : 'the bot'} ran out of time, but the other side cannot mate` : `${flag === this.playerColor ? 'you' : 'the bot'} ran out of time`);
        this.update();
      }
      this.renderClocks();
    }, 100);
  }

  private renderClocks() {
    const show = this.mode === 'play' && !!this.clock;
    $('clocks').hidden = !show;
    if (!show || !this.clock) return;
    const now = performance.now();
    const bot = other(this.playerColor);
    for (const [id, side] of [['clock-you', this.playerColor], ['clock-bot', bot]] as const) {
      const ms = this.clock.remaining(side, now);
      const el = $(id);
      el.textContent = `${side === this.playerColor ? 'You' : 'Bot'}  ${formatClock(ms)}`;
      el.classList.toggle('running', this.clock.active === side);
      el.classList.toggle('low', ms < 20_000);
    }
  }

  private async maybeBotMove() {
    if (!this.isPlaying() || this.thinking) return;
    const pos = this.shown();
    if (pos.isGameOver() || this.ply !== this.moves().length) return;
    if (colorName(pos.turn()) === this.playerColor) return;

    const token = this.token;
    const started = performance.now();
    this.thinking = true;
    this.setStatus(`${this.opponent.name.split(' (')[0]} is thinking…`);
    let move;
    try {
      move = await chooseBotMove(this.opponent, this.game, () => this.getEngine());
    } catch (e) {
      this.thinking = false;
      this.setStatus(`Bot failed: ${(e as Error).message}`);
      return;
    }
    // Human-like pacing: wait until the bot's "think time" has passed.
    const botLeft = this.clock ? this.clock.remaining(other(this.playerColor), performance.now()) : null;
    const wait = botThinkMs(botLeft) - (performance.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.thinking = false;
    if (token !== this.token || !move) return; // game changed meanwhile
    this.playMove({ from: move.uci.slice(0, 2), to: move.uci.slice(2, 4), promotion: move.uci[4] });
    this.cg.playPremove();
  }

  private getEngine(): Engine {
    this.engine ??= new Engine();
    return this.engine;
  }

  // ---------- public API (used by other screens) ----------

  /** Load a PGN or FEN. Throws with a readable message if it is invalid. */
  load(text: string, orientation?: Color, context: { color?: Color; source?: string; url?: string } = {}) {
    const g = new Chess();
    if (detectInput(text) === 'fen') {
      g.load(text.trim()); // throws on an invalid FEN; also sets the SetUp/FEN headers
    } else {
      g.loadPgn(text.trim()); // throws on invalid PGN
    }
    this.token++;
    this.engine?.stop();
    this.thinking = false;
    this.game = g;
    this.ply = 0;
    this.labels.clear();
    this.context = context;
    this.playTag = null;
    if (orientation) this.cg.set({ orientation });
    if (this.mode === 'play') this.setMode('free');
    this.update();
  }

  /** New game from the start position. */
  reset() {
    this.playTag = null;
    this.game = new Chess();
    this.ply = 0;
    this.labels.clear();
    this.context = {};
    if (this.mode === 'play') this.startPlay();
    else {
      this.token++;
      this.update();
    }
  }

  /**
   * Start a game vs a bot from the position after `sanMoves` (e.g. a gambit line).
   * `tag` comes back in onGameEnd so the caller can keep statistics.
   */
  playFrom(sanMoves: string[], color: Color, opts: { opponentId?: string; tag: string; source: string }) {
    const g = new Chess();
    for (const m of sanMoves) g.move(m);
    this.game = g;
    this.ply = sanMoves.length;
    this.labels.clear();
    this.playTag = { tag: opts.tag, source: opts.source };
    this.playerColor = color;
    $<HTMLSelectElement>('player-color').value = color;
    const opp = OPPONENTS.find((o) => o.id === opts.opponentId);
    if (opp) {
      this.opponent = opp;
      $<HTMLSelectElement>('opponent').value = opp.id;
    }
    this.setMode('play');
  }

  onGameEnd(fn: (e: GameEnd) => void) {
    this.endListeners.push(fn);
  }

  orientation(): Color {
    return this.cg.state.orientation;
  }

  exportPgn(): string {
    return this.game.pgn();
  }

  /** The current game (main line). Treat as read-only. */
  getGame(): Chess {
    return this.game;
  }

  getPly(): number {
    return this.ply;
  }

  goTo(ply: number) {
    this.ply = Math.max(0, Math.min(ply, this.moves().length));
    this.update();
  }

  /** Move-quality labels from the review, shown as ?! ? ?? in the move list. */
  setLabels(labels: Map<number, string>) {
    this.labels = labels;
    this.update();
  }

  onChange(fn: () => void) {
    this.changeListeners.push(fn);
  }

  /** Shared engine (the review uses it too, so only one Stockfish worker exists). */
  engineInstance(): Engine {
    return this.getEngine();
  }

  /** Stop board analysis so another user of the engine (review, drills) can have it. */
  releaseEngine() {
    if (this.mode === 'analysis') this.setMode('free');
    this.engine?.stop();
  }

  setMode(mode: Mode) {
    this.mode = mode;
    $<HTMLSelectElement>('mode').value = mode;
    this.engine?.stop();
    this.thinking = false;
    this.token++;
    clearInterval(this.ticker);
    if (mode === 'play') this.startPlay();
    else {
      this.clock = null;
      this.update();
    }
  }

  // ---------- controls ----------

  private bindControls() {
    $('btn-first').onclick = () => this.goTo(0);
    $('btn-prev').onclick = () => this.goTo(this.ply - 1);
    $('btn-next').onclick = () => this.goTo(this.ply + 1);
    $('btn-last').onclick = () => this.goTo(Infinity);
    $('btn-flip').onclick = () => this.cg.toggleOrientation();
    $('btn-undo').onclick = () => this.undo();
    $('btn-new').onclick = () => this.reset();
    $('btn-resign').onclick = () => {
      if (this.isPlaying()) this.endGame(this.playerColor === 'white' ? '0-1' : '1-0', 'you resigned');
      this.update();
    };
    document.addEventListener('keydown', (e) => {
      if (!$('view-board').classList.contains('active')) return;
      if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') this.goTo(this.ply - 1);
      if (e.key === 'ArrowRight') this.goTo(this.ply + 1);
      if (e.key === 'Home') this.goTo(0);
      if (e.key === 'End') this.goTo(Infinity);
    });

    const modeSel = $<HTMLSelectElement>('mode');
    const oppSel = $<HTMLSelectElement>('opponent');
    const timeSel = $<HTMLSelectElement>('time-mode');
    const colorSel = $<HTMLSelectElement>('player-color');
    const groups: Record<Opponent['kind'], HTMLOptGroupElement> = {
      maia: Object.assign(document.createElement('optgroup'), { label: 'Human-like (Maia)' }),
      trap: Object.assign(document.createElement('optgroup'), { label: 'Trap bot' }),
      stockfish: Object.assign(document.createElement('optgroup'), { label: 'Stockfish' }),
    };
    for (const o of OPPONENTS) groups[o.kind].append(new Option(o.name, o.id, false, o.id === this.opponent.id));
    oppSel.append(...Object.values(groups));
    for (const t of TIME_MODES) timeSel.add(new Option(t.name, t.id));

    modeSel.onchange = () => this.setMode(modeSel.value as Mode);
    // Changing a setting mid-game restarts play from the current position with the new setting.
    oppSel.onchange = () => {
      this.opponent = OPPONENTS.find((o) => o.id === oppSel.value)!;
      if (this.mode === 'play') this.startPlay();
    };
    timeSel.onchange = () => {
      this.timeMode = TIME_MODES.find((t) => t.id === timeSel.value)!;
      if (this.mode === 'play') this.startPlay();
    };
    colorSel.onchange = () => {
      this.playerColor = colorSel.value as Color;
      if (this.mode === 'play') this.startPlay();
    };

    $('btn-load').onclick = () => {
      const text = $<HTMLTextAreaElement>('import-text').value;
      try {
        this.load(text);
        $('import-msg').textContent = 'Loaded.';
      } catch (e) {
        $('import-msg').textContent = `Could not load: ${(e as Error).message}`;
      }
    };
    $('btn-copy-pgn').onclick = async () => {
      try {
        await navigator.clipboard.writeText(this.exportPgn());
        $('import-msg').textContent = 'PGN copied to clipboard.';
      } catch {
        $<HTMLTextAreaElement>('import-text').value = this.exportPgn();
        $('import-msg').textContent = 'Clipboard not available — PGN put in the box above.';
      }
    };
    $('btn-download-pgn').onclick = () => {
      const blob = new Blob([this.exportPgn() + '\n'], { type: 'application/x-chess-pgn' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `game-${new Date().toISOString().slice(0, 10)}.pgn`;
      a.click();
      URL.revokeObjectURL(a.href);
    };
  }

  private undo() {
    if (this.mode === 'play' && this.clock && this.result === null) {
      this.setStatus('Undo is off in timed games (that is the point!). Resign or press New.');
      return;
    }
    this.token++;
    this.engine?.stop();
    this.thinking = false;
    let target = this.ply - 1;
    // vs a bot: take back to the last position where it was your move.
    if (this.mode === 'play') {
      while (target > 0 && colorName(new Chess(this.fenAt(target)).turn()) !== this.playerColor) target--;
    }
    if (target < 0) return;
    this.truncate(target);
    this.ply = target;
    this.labels.clear();
    if (this.mode === 'play') {
      this.result = null;
      this.game.setHeader('Result', '*');
      $('play-note').textContent = '';
    }
    this.update();
    this.maybeBotMove(); // e.g. you are Black and took back everything
  }

  // ---------- rendering ----------

  private update() {
    const moves = this.moves();
    const pos = this.shown();
    const last = this.ply > 0 ? moves[this.ply - 1] : undefined;
    const turn = colorName(pos.turn());

    let movable: Color | undefined = turn;
    if (pos.isGameOver()) movable = undefined;
    if (this.mode === 'play') {
      // Your pieces stay movable during the bot's turn: that is a premove.
      movable = this.isPlaying() && this.ply === moves.length ? this.playerColor : undefined;
    }

    const dests = new Map<Key, Key[]>();
    for (const m of pos.moves({ verbose: true })) {
      const list = dests.get(m.from) ?? [];
      list.push(m.to);
      dests.set(m.from, list);
    }
    this.cg.set({
      fen: pos.fen(),
      turnColor: turn,
      lastMove: last ? [last.from, last.to] : undefined,
      check: pos.inCheck() ? turn : false,
      movable: { color: movable, dests },
    });

    this.renderMoveList(moves);
    this.renderHeader();
    if (!this.thinking) this.setStatus(statusText(pos));
    const play = this.mode === 'play';
    $('play-row').hidden = !play;
    $('btn-resign').hidden = !play || !this.isPlaying();
    $('play-note').hidden = !play || !$('play-note').textContent;
    $('eval').hidden = this.mode !== 'analysis';
    $('engine-line').hidden = this.mode !== 'analysis';
    this.renderClocks();
    if (this.mode === 'analysis') this.analyse(pos);
    for (const fn of this.changeListeners) fn();
  }

  private analyse(pos: Chess) {
    const fen = pos.fen();
    if (pos.isGameOver()) {
      this.engine?.stop();
      const whiteWon = pos.isCheckmate() && pos.turn() === 'b';
      const blackWon = pos.isCheckmate() && pos.turn() === 'w';
      $('eval-fill').style.height = whiteWon ? '100%' : blackWon ? '0%' : '50%';
      $('engine-line').textContent = whiteWon ? '1-0' : blackWon ? '0-1' : '½-½';
      return;
    }
    $('engine-line').textContent = 'Starting engine…';
    this.getEngine().search(fen, `depth ${ANALYSIS_DEPTH}`, 20, (info) => this.showEval(info, fen));
  }

  private showEval(info: EngineInfo, fen: string) {
    const pct = whiteWinPercent(info);
    $('eval-fill').style.height = `${pct}%`;
    let score: string;
    if (info.mate !== undefined) score = `#${info.mate}`;
    else score = ((info.cp ?? 0) / 100).toFixed(2).replace(/^(?!-)/, '+');
    $('engine-line').textContent = info.depth ? `${score}  (depth ${info.depth})  ${pvToSan(fen, info.pv).join(' ')}` : score;
  }

  private renderMoveList(moves: Move[]) {
    const el = $('moves');
    el.innerHTML = '';
    const marks: Record<string, string> = { inaccuracy: '?!', mistake: '?', blunder: '??' };
    moves.forEach((m, i) => {
      if (m.color === 'w' || i === 0) {
        const num = document.createElement('span');
        num.className = 'num';
        num.textContent = `${m.before.split(' ')[5]}.`;
        el.append(num);
        if (m.color === 'b') el.append(document.createElement('span')); // empty White cell
      }
      const label = this.labels.get(i + 1);
      const span = document.createElement('span');
      span.className = 'mv' + (i + 1 === this.ply ? ' current' : '') + (label ? ` ${label}` : '');
      span.textContent = m.san + (label ? marks[label] : '');
      span.onclick = () => this.goTo(i + 1);
      el.append(span);
    });
    // Keep the current move visible by scrolling only the move list itself.
    // scrollIntoView would also scroll the page, which on phones pushes the board up after every move.
    const cur = el.querySelector<HTMLElement>('.current');
    if (cur) {
      const top = cur.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + cur.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + cur.offsetHeight - el.clientHeight;
    }
  }

  private renderHeader() {
    const h = this.game.getHeaders();
    const players =
      h.White && h.White !== '?'
        ? `${h.White}${h.WhiteElo ? ` (${h.WhiteElo})` : ''} – ${h.Black}${h.BlackElo ? ` (${h.BlackElo})` : ''}`
        : '';
    const extra = [h.Date && h.Date !== '????.??.??' ? h.Date : '', h.TimeControl ? `TC ${h.TimeControl}` : '', h.Result && h.Result !== '*' ? h.Result : '']
      .filter(Boolean)
      .join(' · ');
    $('game-header').textContent = [players, extra].filter(Boolean).join('  ·  ');
  }

  private setStatus(text: string) {
    $('status').textContent = text;
  }
}

function colorName(c: 'w' | 'b'): Color {
  return c === 'w' ? 'white' : 'black';
}

/** Can `side` still possibly mate? (Used when the other side's flag falls.) */
function canMate(g: Chess, side: Color): boolean {
  const c = side === 'white' ? 'w' : 'b';
  const pieces = g.board().flat().filter((p) => p && p.color === c && p.type !== 'k');
  if (pieces.some((p) => p!.type === 'p' || p!.type === 'q' || p!.type === 'r')) return true;
  return pieces.length >= 2; // two minor pieces can (in theory) mate; one cannot
}

function statusText(pos: Chess): string {
  const side = pos.turn() === 'w' ? 'White' : 'Black';
  if (pos.isCheckmate()) return `Checkmate — ${side === 'White' ? 'Black' : 'White'} wins`;
  if (pos.isStalemate()) return 'Stalemate — draw';
  if (pos.isInsufficientMaterial()) return 'Draw — insufficient material';
  if (pos.isThreefoldRepetition()) return 'Draw — threefold repetition';
  if (pos.isDrawByFiftyMoves()) return 'Draw — 50-move rule';
  return `${side} to move${pos.inCheck() ? ' (check)' : ''}`;
}

/** Small modal asking which piece to promote to. Defaults to queen if dismissed. */
function askPromotion(): Promise<string> {
  const dlg = $<HTMLDialogElement>('promo');
  return new Promise((resolve) => {
    dlg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = () => {
        dlg.close();
        resolve(b.value);
      };
    });
    dlg.oncancel = () => resolve('q');
    dlg.showModal();
  });
}
