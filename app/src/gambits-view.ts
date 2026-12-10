// Train → Gambits: pick a gambit, read its plan card, then spar from its position against a
// human-like Maia bot (on the Board screen). Shows how you score with it: in spars, in your
// synced Chess.com games, and (if pipeline/gambit_stats.py was run) in Lichess games at your level.
import { Chess } from 'chess.js';
import type { BoardScreen } from './board';
import { OPPONENTS } from './bots';
import { db, type SparRecord } from './db';
import { h, numbered } from './dom';
import type { Engine } from './engine';
import { GAMBITS, gambitsInGames, loadGambitStats, openingStats, scorePct, type Gambit, type Score } from './gambits';
import type { MiniBoard } from './mini-board';
import { loadOpenings } from './openings';
import { evalPosition, formatEval } from './review';

const fmt = (s: Score) => (s.games ? `${s.games} game${s.games > 1 ? 's' : ''}, ${scorePct(s).toFixed(0)}%` : 'none yet');

export class GambitsView {
  private selected: Gambit = GAMBITS[0];
  private opponentId = 'maia-1100-human';
  private mine: Map<string, { played: Score; faced: Score }> | null = null;
  private mineFor = '';
  private evalToken = 0;

  constructor(
    private root: HTMLElement,
    private mini: MiniBoard,
    private board: BoardScreen,
    private getProfile: () => string,
    private getEngine: () => Engine,
    private showBoard: () => void,
  ) {
    board.onGameEnd(async (e) => {
      if (!e.tag?.startsWith('gambit:')) return;
      const [, id, role] = e.tag.split(':');
      await db.spars.add({ profile: this.getProfile(), gambit: id, role: role as SparRecord['role'], result: e.result, at: Date.now(), pgn: e.pgn });
    });
  }

  async render() {
    const profile = this.getProfile();
    if (this.mineFor !== profile) {
      this.mine = null; // recomputed below for the new profile
      this.mineFor = profile;
    }
    const [spars, lichess] = await Promise.all([db.spars.where('profile').equals(profile).toArray(), loadGambitStats()]);
    if (!this.mine) {
      const games = await db.gamesFor(profile);
      this.mine = gambitsInGames(games);
    }

    const oppSel = h('select', { title: 'Sparring partner' });
    for (const o of OPPONENTS.filter((o) => o.kind === 'maia')) oppSel.add(new Option(`vs ${o.name}`, o.id, false, o.id === this.opponentId));
    oppSel.onchange = () => (this.opponentId = oppSel.value);

    const list = h('div', { className: 'gambit-list' });
    for (const side of ['white', 'black'] as const) {
      list.append(h('h3', {}, side === 'white' ? 'Gambits for White' : 'Gambits for Black'));
      for (const g of GAMBITS.filter((g) => g.side === side)) {
        const spar = sparScore(spars, g.id, 'played');
        const b = h('button', { className: 'gambit' + (g === this.selected ? ' active' : '') }, g.name, h('span', { className: 'meta' }, spar.games ? ` · spar ${scorePct(spar).toFixed(0)}%` : ''));
        b.onclick = () => {
          this.selected = g;
          this.render();
        };
        list.append(b);
      }
    }

    this.root.replaceChildren(
      h('p', { className: 'meta' }, 'Pick a gambit, read the plan, then spar from its position. Spars are normal games: review them afterwards to drill your mistakes.'),
      h('div', { className: 'row' }, oppSel),
      list,
      this.card(this.selected, spars, lichess),
      this.openingsSection(),
    );
    this.showPosition(this.selected);
  }

  private card(g: Gambit, spars: SparRecord[], lichess: Awaited<ReturnType<typeof loadGambitStats>>): HTMLElement {
    const moves = g.moves.split(' ');
    const mine = this.mine?.get(g.id);
    const ls = lichess?.gambits[g.id];
    const evalEl = h('span', { className: 'meta' }, 'engine: …');
    const play = h('button', { className: 'primary' }, `Spar: play it (${g.side})`);
    const defend = h('button', {}, 'Spar: defend against it');
    play.onclick = () => this.spar(g, 'played');
    defend.onclick = () => this.spar(g, 'faced');

    const card = h(
      'article',
      { className: 'card' },
      h('h3', {}, g.name),
      h('p', { className: 'mono' }, numbered(moves), ' ', evalEl),
      h('p', {}, g.idea),
      h('h4', {}, 'Plan'),
      h('ul', {}, ...g.plan.map((p) => h('li', {}, p))),
      h('h4', {}, 'If you face it'),
      h('p', {}, g.defend),
      h('h4', {}, 'Typical mistakes'),
      h('ul', {}, ...g.mistakes.map((p) => h('li', {}, p))),
      h('h4', {}, 'How it goes for you'),
      h(
        'ul',
        { className: 'meta' },
        h('li', {}, `Spars playing it: ${fmt(sparScore(spars, g.id, 'played'))}; defending: ${fmt(sparScore(spars, g.id, 'faced'))}`),
        h('li', {}, `Your Chess.com games: played it ${fmt(mine?.played ?? emptyScore())}; faced it ${fmt(mine?.faced ?? emptyScore())}`),
        ls
          ? h('li', {}, `Lichess ${lichess!.band[0]}–${lichess!.band[1]} (${lichess!.speeds.join('/')}): ${ls.games} games, gambit side scores ${ls.games ? ((100 * (ls.wins + ls.draws / 2)) / ls.games).toFixed(0) : 0}%`)
          : h('li', {}, 'Lichess numbers: not available (run pipeline/gambit_stats.py to add them).'),
      ),
      h('div', { className: 'row' }, play, defend),
    );
    this.fillEval(g, evalEl);
    return card;
  }

  private async fillEval(g: Gambit, el: HTMLElement) {
    const token = ++this.evalToken;
    const pos = new Chess();
    for (const m of g.moves.split(' ')) pos.move(m);
    const e = await evalPosition(pos.fen(), this.getEngine(), db, 16).catch(() => null);
    if (token === this.evalToken) el.textContent = e ? `engine: ${formatEval(e)} (depth ${'depth' in e ? e.depth : '-'})` : '';
  }

  private showPosition(g: Gambit) {
    const pos = new Chess();
    for (const m of g.moves.split(' ')) pos.move(m);
    const last = pos.history({ verbose: true }).at(-1)!;
    this.mini.show(pos.fen(), { orientation: g.side, lastMove: [last.from, last.to] });
  }

  private spar(g: Gambit, role: 'played' | 'faced') {
    const you = role === 'played' ? g.side : g.side === 'white' ? 'black' : 'white';
    this.board.playFrom(g.moves.split(' '), you, {
      opponentId: this.opponentId,
      tag: `gambit:${g.id}:${role}`,
      source: `Spar: ${g.name}${role === 'faced' ? ' (defending)' : ''}`,
    });
    this.showBoard();
  }

  /** "Your openings": how you score per opening family in your synced games. */
  private openingsSection(): HTMLElement {
    const out = h('div');
    const btn = h('button', {}, 'Show my openings (from synced games)');
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Working…';
      const [games, book] = await Promise.all([db.gamesFor(this.getProfile()), loadOpenings()]);
      const rows = openingStats(games, book);
      btn.remove();
      if (!rows.length) {
        out.append(h('p', { className: 'meta' }, 'No synced games for this profile yet.'));
        return;
      }
      for (const color of ['white', 'black'] as const) {
        const mine = rows.filter((r) => r.color === color).slice(0, 12);
        out.append(
          h('h4', {}, `As ${color}: most played`),
          h(
            'table',
            { className: 'stats' },
            h('tr', {}, h('th', {}, 'Opening'), h('th', {}, 'Games'), h('th', {}, 'Score')),
            ...mine.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, String(r.score.games)), h('td', {}, `${scorePct(r.score).toFixed(0)}%`))),
          ),
        );
      }
    };
    out.append(h('h3', {}, 'Your openings'), btn);
    return out;
  }
}

const emptyScore = (): Score => ({ games: 0, wins: 0, draws: 0, losses: 0 });

function sparScore(spars: SparRecord[], id: string, role: 'played' | 'faced'): Score {
  const s = emptyScore();
  for (const r of spars) {
    if (r.gambit !== id || r.role !== role) continue;
    s.games++;
    if (r.result === 'win') s.wins++;
    else if (r.result === 'loss') s.losses++;
    else s.draws++;
  }
  return s;
}
