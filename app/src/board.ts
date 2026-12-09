// The board screen: chessground for display/input, chess.js for rules,
// plus move list, navigation, analysis and play-vs-Stockfish.
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import { Chess, type Move, type Square } from 'chess.js';
import { ANALYSIS_DEPTH, Engine, LEVELS, whiteWinPercent, type EngineInfo } from './engine';
import { detectInput } from './pgn';

type Mode = 'free' | 'analysis' | 'play';
type Color = 'white' | 'black';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class BoardScreen {
  private cg: Api;
  private engine: Engine | null = null; // created on first use (loading WASM costs ~2 MB of RAM + time)
  private game = new Chess(); // the full main line; the board shows the position after `ply` moves
  private ply = 0;
  private mode: Mode = 'free';
  private playerColor: Color = 'white';
  private level = 1;
  private thinking = false;

  constructor() {
    this.cg = Chessground($('board'), {
      movable: { free: false, showDests: true, events: { after: (o, d) => this.onUserMove(o, d) } },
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

  // ---------- input ----------

  private async onUserMove(from: Key, to: Key) {
    const pos = new Chess(this.fenAt(this.ply));
    const piece = pos.get(from as Square);
    let promotion: string | undefined;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await askPromotion();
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
    this.truncate(this.ply);
    this.game.move(san);
    this.ply = this.moves().length;
    this.update();
    this.maybeEngineMove();
  }

  private async maybeEngineMove() {
    if (this.mode !== 'play' || this.thinking) return;
    const pos = this.shown();
    if (pos.isGameOver() || this.ply !== this.moves().length) return;
    if (colorName(pos.turn()) === this.playerColor) return;

    const lvl = LEVELS[this.level];
    const fen = pos.fen();
    this.thinking = true;
    this.setStatus('Stockfish is thinking…');
    let uci: string | null = null;
    if (Math.random() < lvl.randomMoveChance) {
      await new Promise((r) => setTimeout(r, 400));
      const legal = pos.moves({ verbose: true });
      const m = legal[Math.floor(Math.random() * legal.length)];
      uci = m.from + m.to + (m.promotion ?? '');
    } else {
      const res = await this.getEngine().search(fen, `depth ${lvl.depth} movetime ${lvl.movetimeMs}`, lvl.skill);
      uci = res?.bestMove ?? null;
    }
    this.thinking = false;
    // Ignore the answer if the user undid / loaded something / changed mode meanwhile.
    if (!uci || uci === '(none)' || this.mode !== 'play' || this.shown().fen() !== fen) {
      this.update();
      return;
    }
    this.playMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }

  private getEngine(): Engine {
    this.engine ??= new Engine();
    return this.engine;
  }

  // ---------- public actions (also used by other screens) ----------

  /** Load a PGN or FEN. Throws with a readable message if it is invalid. */
  load(text: string, orientation?: Color) {
    const g = new Chess();
    if (detectInput(text) === 'fen') {
      g.load(text.trim()); // throws on an invalid FEN; also sets the SetUp/FEN headers
    } else {
      g.loadPgn(text.trim()); // throws on invalid PGN
    }
    this.engine?.stop();
    this.thinking = false;
    this.game = g;
    this.ply = 0;
    if (orientation) this.cg.set({ orientation });
    this.update();
  }

  /** New game from the start position. */
  reset() {
    this.engine?.stop();
    this.thinking = false;
    this.game = new Chess();
    this.ply = 0;
    if (this.mode === 'play') this.cg.set({ orientation: this.playerColor });
    this.update();
    this.maybeEngineMove();
  }

  exportPgn(): string {
    return this.game.pgn();
  }

  // ---------- controls ----------

  private bindControls() {
    const nav = (ply: number) => {
      this.ply = Math.max(0, Math.min(ply, this.moves().length));
      this.update();
    };
    $('btn-first').onclick = () => nav(0);
    $('btn-prev').onclick = () => nav(this.ply - 1);
    $('btn-next').onclick = () => nav(this.ply + 1);
    $('btn-last').onclick = () => nav(Infinity);
    $('btn-flip').onclick = () => this.cg.toggleOrientation();
    $('btn-undo').onclick = () => this.undo();
    $('btn-new').onclick = () => this.reset();
    document.addEventListener('keydown', (e) => {
      if (!$('view-board').classList.contains('active')) return;
      if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') nav(this.ply - 1);
      if (e.key === 'ArrowRight') nav(this.ply + 1);
      if (e.key === 'Home') nav(0);
      if (e.key === 'End') nav(Infinity);
    });

    const modeSel = $<HTMLSelectElement>('mode');
    const levelSel = $<HTMLSelectElement>('level');
    const colorSel = $<HTMLSelectElement>('player-color');
    LEVELS.forEach((l, i) => levelSel.add(new Option(l.name, String(i), false, i === this.level)));
    modeSel.onchange = () => {
      this.mode = modeSel.value as Mode;
      this.engine?.stop();
      this.thinking = false;
      if (this.mode === 'play') this.cg.set({ orientation: this.playerColor });
      this.update();
      this.maybeEngineMove();
    };
    levelSel.onchange = () => (this.level = Number(levelSel.value));
    colorSel.onchange = () => {
      this.playerColor = colorSel.value as Color;
      if (this.mode === 'play') {
        this.cg.set({ orientation: this.playerColor });
        this.update();
        this.maybeEngineMove();
      }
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
    if (this.thinking) {
      this.engine?.stop();
      this.thinking = false;
    }
    let target = this.ply - 1;
    // vs Stockfish: take back to the last position where it was your move.
    if (this.mode === 'play') {
      while (target > 0 && colorName(new Chess(this.fenAt(target)).turn()) !== this.playerColor) target--;
    }
    if (target < 0) return;
    this.truncate(target);
    this.ply = target;
    this.update();
    this.maybeEngineMove(); // e.g. you are Black and took back everything
  }

  // ---------- rendering ----------

  private update() {
    const moves = this.moves();
    const pos = this.shown();
    const last = this.ply > 0 ? moves[this.ply - 1] : undefined;
    const turn = colorName(pos.turn());

    let movable: Color | undefined = turn;
    if (pos.isGameOver()) movable = undefined;
    if (this.mode === 'play' && (turn !== this.playerColor || this.thinking)) movable = undefined;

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
    this.setStatus(statusText(pos));
    $('level-row').hidden = this.mode !== 'play';
    $('eval').hidden = this.mode !== 'analysis';
    $('engine-line').hidden = this.mode !== 'analysis';
    if (this.mode === 'analysis') this.analyse(pos);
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
    // Convert the principal variation to SAN for display.
    const tmp = new Chess(fen);
    const sans: string[] = [];
    for (const uci of info.pv.slice(0, 10)) {
      try {
        sans.push(tmp.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
      } catch {
        break;
      }
    }
    $('engine-line').textContent = info.depth ? `${score}  (depth ${info.depth})  ${sans.join(' ')}` : score;
  }

  private renderMoveList(moves: Move[]) {
    const el = $('moves');
    el.innerHTML = '';
    moves.forEach((m, i) => {
      if (m.color === 'w' || i === 0) {
        const num = document.createElement('span');
        num.className = 'num';
        num.textContent = `${m.before.split(' ')[5]}.`;
        el.append(num);
        if (m.color === 'b') el.append(document.createElement('span')); // empty White cell
      }
      const span = document.createElement('span');
      span.className = 'mv' + (i + 1 === this.ply ? ' current' : '');
      span.textContent = m.san;
      span.onclick = () => {
        this.ply = i + 1;
        this.update();
      };
      el.append(span);
    });
    el.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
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
