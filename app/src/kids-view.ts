// Kid mode: big friendly screens. No clock, no "you lost" screens: a wrong try just says
// "try again", and every finished level earns at least one star.
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { Chess } from 'chess.js';
import { $, h } from './dom';
import {
  LEVELS, WORLDS, checkRound, fewestMoves, findRound, kidMove, kidMoves, levelDone, mateRound, medal, parseLevel,
  pawnBot, pawnMoves, pawnPlay, pawnStart, pawnWinner, type PawnBoard, type Role, type StarLevel, type StarState,
} from './kids';

const PROGRESS_KEY = 'kids-progress'; // localStorage: { [levelId or game]: best medal / rounds won }
const LETTER: Record<Role, string> = { rook: 'r', bishop: 'b', queen: 'q', king: 'k', knight: 'n', pawn: 'p' };
const NAME: Record<Role, string> = { rook: 'ROOK', bishop: 'BISHOP', queen: 'QUEEN', king: 'KING', knight: 'KNIGHT', pawn: 'PAWN' };
const STAR_SVG = '<polygon points="50,12 61,38 89,40 67,58 74,86 50,71 26,86 33,58 11,40 39,38" fill="#ffd43b" stroke="#c78b00" stroke-width="3"/>';
const ROCK_SVG = '<path d="M18,78 L26,44 L46,26 L72,32 L84,58 L76,80 Z" fill="#8d8479" stroke="#55504a" stroke-width="3"/>';
const CHEERS = ['Great job!', 'Super!', 'Well done!', 'Amazing!', 'You did it!', 'Fantastic!'];
const ROUNDS = 5;

export class KidsView {
  private cg: Api | null = null;
  private token = 0;

  /** Called when the tab is shown. */
  refresh() {
    this.home();
  }

  // ---------- screens ----------

  private home() {
    this.token++;
    const p = progress();
    const tiles = WORLDS.map((w) => {
      const levels = LEVELS.filter((l) => l.world === w.role);
      const got = levels.reduce((n, l) => n + (p[l.id] ?? 0), 0);
      return tile(`${w.emoji} ${w.name}`, `${'⭐'.repeat(Math.min(got, 9)) || 'new!'}`, () => this.world(w.role));
    });
    const games = [
      tile('🔍 Find the piece', p.find ? `${p.find} 🏆` : 'new!', () => this.findGame()),
      tile('⚡ Give check', p.check ? `${p.check} 🏆` : 'new!', () => this.movesGame('check')),
      tile('🎯 Checkmate in one', p.mate ? `${p.mate} 🏆` : 'new!', () => this.movesGame('mate')),
      tile('🏁 Pawn race', p.race ? `${p.race} 🏆` : 'new!', () => this.pawnRace()),
    ];
    $('kids-home').replaceChildren(h('h2', {}, 'Learn the pieces'), h('div', { className: 'tiles' }, ...tiles), h('h2', {}, 'Games'), h('div', { className: 'tiles' }, ...games));
    $('kids-home').hidden = false;
    $('kids-play').hidden = true;
  }

  private world(role: Role) {
    this.token++;
    const p = progress();
    const levels = LEVELS.filter((l) => l.world === role);
    const w = WORLDS.find((x) => x.role === role)!;
    $('kids-home').replaceChildren(
      h('h2', {}, `${w.emoji} ${w.name}`),
      h('div', { className: 'tiles' }, ...levels.map((l, i) => tile(`Level ${i + 1}`, '⭐'.repeat(p[l.id] ?? 0) || '☆', () => this.starLevel(l)))),
      backBtn(() => this.home()),
    );
  }

  /** Shows the board area; returns the message element. */
  private stage(title: string, tip: string): { msg: HTMLElement; buttons: HTMLElement } {
    $('kids-home').hidden = true;
    $('kids-play').hidden = false;
    this.cg ??= Chessground($('kids-board'), {
      coordinates: false,
      highlight: { lastMove: true, check: true },
      animation: { duration: 250 },
      drawable: { enabled: false },
      movable: { free: false, showDests: true },
    });
    this.cg.redrawAll();
    const msg = h('p', { className: 'kids-msg' }, tip);
    const buttons = h('div', { className: 'row' }, backBtn(() => this.home()));
    $('kids-side').replaceChildren(h('h2', {}, title), msg, buttons);
    return { msg, buttons };
  }

  // ---------- star worlds ----------

  private starLevel(level: StarLevel) {
    const token = ++this.token;
    const w = WORLDS.find((x) => x.role === level.world)!;
    const idx = LEVELS.filter((l) => l.world === level.world).indexOf(level);
    const { msg, buttons } = this.stage(`${w.emoji} ${w.name} · level ${idx + 1}`, level.tip);
    let st = parseLevel(level);
    const best = fewestMoves(st);
    let moves = 0;

    const draw = () => {
      const placement = placementOf(st);
      const dests = new Map<Key, Key[]>([[st.piece as Key, kidMoves(st) as Key[]]]);
      this.cg!.set({
        fen: placement,
        orientation: 'white',
        turnColor: 'white',
        check: false,
        lastMove: undefined,
        movable: { color: levelDone(st) ? undefined : 'white', dests, events: { after: (_o, d) => move(d) } },
        drawable: { autoShapes: shapes(st) },
        events: { select: undefined },
      });
    };
    const move = (to: Key) => {
      if (token !== this.token) return;
      const wasPawn = st.role === 'pawn';
      st = kidMove(st, to);
      moves++;
      if (wasPawn && st.role === 'queen') msg.textContent = '👑 Your pawn became a QUEEN!';
      draw();
      if (levelDone(st)) {
        const m = medal(moves, best);
        saveBest(level.id, m);
        celebrate(msg, `${'⭐'.repeat(m)} ${pickCheer()}`, moves <= best ? 'The fastest way!' : `You used ${moves} moves. Can you do it in ${best}?`);
        const again = h('button', { className: 'big' }, '↻ Again');
        again.onclick = () => this.starLevel(level);
        const list = LEVELS.filter((l) => l.world === level.world);
        const next = list[list.indexOf(level) + 1];
        const nextBtn = h('button', { className: 'big primary' }, next ? 'Next level ▶' : 'More pieces ▶');
        nextBtn.onclick = () => (next ? this.starLevel(next) : this.home());
        buttons.prepend(again, nextBtn);
        chime();
      }
    };
    draw();
  }

  // ---------- find the piece ----------

  private findGame(round = 1) {
    const token = ++this.token;
    const { msg } = this.stage('🔍 Find the piece', '');
    const r = findRound();
    msg.textContent = `Round ${round} of ${ROUNDS}: tap a ${NAME[r.role]}!`;
    const fen = [...r.pieces].reduce((acc, [s, p]) => acc.set(s, p.color === 'white' ? LETTER[p.role].toUpperCase() : LETTER[p.role]), new Map<string, string>());
    this.cg!.set({
      fen: placementFromMap(fen),
      orientation: 'white',
      lastMove: undefined,
      check: false,
      movable: { color: undefined, dests: new Map() },
      drawable: { autoShapes: [] },
      events: {
        select: (k) => {
          if (token !== this.token) return;
          const p = r.pieces.get(k);
          if (!p) return;
          if (p.role === r.role) {
            this.cg!.set({ drawable: { autoShapes: [{ orig: k, brush: 'green' }] } });
            chime();
            if (round >= ROUNDS) return this.trophy('find', msg, () => this.findGame());
            celebrate(msg, pickCheer(), 'Here comes the next one…');
            setTimeout(() => token === this.token && this.findGame(round + 1), 1200);
          } else {
            msg.textContent = `That one is a ${NAME[p.role]}. Find a ${NAME[r.role]}!`;
          }
        },
      },
    });
  }

  // ---------- give check / mate in one ----------

  private movesGame(kind: 'check' | 'mate', round = 1) {
    const token = ++this.token;
    const title = kind === 'check' ? '⚡ Give check' : '🎯 Checkmate in one';
    const { msg } = this.stage(title, '');
    const r = kind === 'check' ? checkRound() : mateRound();
    const ask = kind === 'check' ? 'Attack the black king! Make a move that gives CHECK.' : 'Trap the black king so it cannot escape: CHECKMATE in one move!';
    msg.textContent = `Round ${round} of ${ROUNDS}. ${ask}`;
    const pos = new Chess(r.fen);
    const dests = new Map<Key, Key[]>();
    for (const m of pos.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    const show = () =>
      this.cg!.set({
        fen: r.fen,
        orientation: 'white',
        turnColor: 'white',
        lastMove: undefined,
        check: false,
        movable: { color: 'white', dests, events: { after: (o, d) => moved(o, d) } },
        drawable: { autoShapes: [] },
        events: { select: undefined },
      });
    const moved = (from: Key, to: Key) => {
      if (token !== this.token) return;
      const after = new Chess(r.fen);
      after.move({ from, to, promotion: 'q' });
      this.cg!.set({ check: after.inCheck() ? 'black' : false, movable: { color: undefined } });
      if (r.answers.includes(from + to)) {
        chime();
        if (round >= ROUNDS) return this.trophy(kind, msg, () => this.movesGame(kind));
        celebrate(msg, kind === 'check' ? 'Check! ' + pickCheer() : 'Checkmate! ' + pickCheer(), 'Next one…');
        setTimeout(() => token === this.token && this.movesGame(kind, round + 1), 1400);
      } else {
        msg.textContent = after.inCheck() ? 'Check, but the king can still get away. Try again!' : 'Nice move, but that is not check. Try again!';
        setTimeout(() => token === this.token && show(), 1300);
      }
    };
    show();
  }

  // ---------- pawn race ----------

  private pawnRace() {
    const token = ++this.token;
    const { msg, buttons } = this.stage('🏁 Pawn race', 'Only pawns! Get one pawn to the other side first. Pawns capture diagonally.');
    let board: PawnBoard = pawnStart();
    let last: [Key, Key] | undefined;

    const draw = (yourTurn: boolean) => {
      const dests = new Map<Key, Key[]>();
      if (yourTurn) for (const [f, t] of pawnMoves(board, 'white')) dests.set(f as Key, [...(dests.get(f as Key) ?? []), t as Key]);
      const placement = new Map([...board].map(([s, c]) => [s, c === 'white' ? 'P' : 'p']));
      this.cg!.set({
        fen: placementFromMap(placement),
        orientation: 'white',
        turnColor: yourTurn ? 'white' : 'black',
        lastMove: last,
        check: false,
        movable: { color: yourTurn ? 'white' : undefined, dests, events: { after: (f, t) => yours(f, t) } },
        drawable: { autoShapes: [] },
        events: { select: undefined },
      });
    };
    const over = (winner: 'white' | 'black') => {
      const again = h('button', { className: 'big primary' }, '↻ Play again');
      again.onclick = () => this.pawnRace();
      buttons.prepend(again);
      if (winner === 'white') {
        const p = progress();
        saveProgress({ ...p, race: (p.race ?? 0) + 1 });
        celebrate(msg, `🏆 ${pickCheer()}`, 'Your pawn made it across!');
        chime();
      } else {
        msg.textContent = 'The bot got there first this time. Want to race again? 🐢';
      }
    };
    const yours = (from: Key, to: Key) => {
      if (token !== this.token) return;
      board = pawnPlay(board, [from, to]);
      last = [from, to];
      let w = pawnWinner(board, 'black');
      draw(false);
      if (w) return over(w);
      setTimeout(() => {
        if (token !== this.token) return;
        const m = pawnBot(board, 'black');
        if (m) {
          board = pawnPlay(board, m);
          last = m as [Key, Key];
        }
        w = pawnWinner(board, 'white');
        draw(!w);
        if (w) over(w);
      }, 700);
    };
    draw(true);
  }

  private trophy(game: 'find' | 'check' | 'mate', msg: HTMLElement, again: () => void) {
    const p = progress();
    saveProgress({ ...p, [game]: (p[game] ?? 0) + 1 });
    celebrate(msg, `🏆 ${pickCheer()}`, `You finished all ${ROUNDS} rounds!`);
    const b = h('button', { className: 'big primary' }, '↻ Play again');
    b.onclick = again;
    msg.after(h('div', { className: 'row' }, b));
  }
}

// ---------- helpers ----------

function tile(title: string, sub: string, onclick: () => void): HTMLElement {
  const b = h('button', { className: 'tile' }, h('span', { className: 'tile-title' }, title), h('span', { className: 'tile-sub' }, sub));
  b.onclick = onclick;
  return b;
}

function backBtn(fn: () => void): HTMLElement {
  const b = h('button', { className: 'big' }, '🏠 Home');
  b.onclick = fn;
  return b;
}

function celebrate(msg: HTMLElement, big: string, small: string) {
  msg.replaceChildren(h('span', { className: 'cheer' }, big), h('br'), small);
}

const pickCheer = () => CHEERS[Math.floor(Math.random() * CHEERS.length)];

function shapes(st: StarState): DrawShape[] {
  return [
    ...[...st.stars].map((s) => ({ orig: s as Key, customSvg: { html: STAR_SVG } })),
    ...[...st.rocks].map((s) => ({ orig: s as Key, customSvg: { html: ROCK_SVG } })),
  ];
}

function placementOf(st: StarState): string {
  const m = new Map<string, string>([[st.piece, LETTER[st.role].toUpperCase()]]);
  for (const [s, r] of st.enemies) m.set(s, LETTER[r]);
  return placementFromMap(m);
}

/** FEN piece placement from square -> letter. */
function placementFromMap(m: Map<string, string>): string {
  const rows: string[] = [];
  for (let r = 8; r >= 1; r--) {
    let row = '';
    let empty = 0;
    for (const f of 'abcdefgh') {
      const p = m.get(f + r);
      if (p) {
        row += (empty || '') + p;
        empty = 0;
      } else empty++;
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

type Progress = Record<string, number>;
function progress(): Progress {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function saveProgress(p: Progress) {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
}
function saveBest(id: string, m: number) {
  const p = progress();
  if ((p[id] ?? 0) < m) saveProgress({ ...p, [id]: m });
}

/** A short happy jingle (Web Audio, works offline). Silently does nothing if audio is blocked. */
function chime() {
  try {
    const ctx = new AudioContext();
    [523.25, 659.25, 783.99].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = 'triangle';
      const t = ctx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    /* no audio */
  }
}
