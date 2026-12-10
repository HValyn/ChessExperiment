// Train → Repertoire: drill the opening moves you chose, with spaced repetition.
// Add lines from the Board ("Add line to my repertoire") or load the starter repertoire.
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import { db, type RepertoireMove } from './db';
import { h, numbered } from './dom';
import { arrow, type MiniBoard } from './mini-board';
import { STARTER, linesToRows } from './repertoire';
import { schedule } from './srs';

export class RepertoireView {
  private current: RepertoireMove | null = null;
  private showList = false;

  constructor(
    private root: HTMLElement,
    private mini: MiniBoard,
    private getProfile: () => string,
  ) {}

  /** Add a line (SAN from the start) for `color`. Returns a message for the user. */
  async addLine(line: string[], color: 'white' | 'black'): Promise<string> {
    if (!line.length) return 'Play some moves first.';
    const profile = this.getProfile();
    const existing = new Map((await db.repertoire.where('profile').equals(profile).toArray()).map((r) => [r.id, r]));
    const { rows, added, replaced } = linesToRows(line, color, profile, existing, Date.now());
    await db.repertoire.bulkPut(rows);
    if (!added && !replaced) return `Already in your ${color} repertoire.`;
    return `Added ${added} move${added === 1 ? '' : 's'} to your ${color} repertoire${replaced ? `, replaced ${replaced}` : ''}.`;
  }

  async render(msg = '') {
    this.current = null;
    const profile = this.getProfile();
    const all = await db.repertoire.where('profile').equals(profile).toArray();
    const due = await this.dueList();
    const count = (c: string) => all.filter((r) => r.color === c).length;

    const trainBtn = h('button', { className: 'primary', disabled: !due.length }, due.length ? `Train ${due.length} due` : 'Nothing due');
    trainBtn.onclick = () => this.next();
    const starterBtn = h('button', {}, 'Add starter repertoire');
    starterBtn.onclick = async () => {
      let n = 0;
      for (const s of STARTER) {
        const existing = new Map((await db.repertoire.where('profile').equals(profile).toArray()).map((r) => [r.id, r]));
        // Starter lines never overwrite your own choices.
        const { rows } = linesToRows(s.moves.split(' '), s.color, profile, existing, Date.now());
        const fresh = rows.filter((r) => !existing.has(r.id));
        await db.repertoire.bulkPut(fresh);
        n += fresh.length;
      }
      this.render(`Added ${n} moves from the starter repertoire (Italian/Alapin as White, ...e5 and ...d5 as Black).`);
    };
    const listBtn = h('button', {}, this.showList ? 'Hide my moves' : 'Show my moves');
    listBtn.onclick = () => {
      this.showList = !this.showList;
      this.render();
    };

    this.root.replaceChildren(
      h('p', { className: 'meta' }, `Your repertoire: ${count('white')} moves as White, ${count('black')} as Black. To add a line, play it on the Board (or open a game), then press "Add line to my repertoire". The board's orientation decides the colour.`),
      h('div', { className: 'row' }, trainBtn, starterBtn, listBtn),
      h('div', {}, msg ? h('p', { className: 'feedback' }, msg) : null, this.showList ? this.list(all) : null),
    );
    this.mini.show(new Chess().fen(), { orientation: 'white' });
  }

  private list(all: RepertoireMove[]): HTMLElement {
    const ul = h('ul', { className: 'rep-list' });
    const sorted = [...all].sort((a, b) => a.color.localeCompare(b.color) || a.line.join(' ').localeCompare(b.line.join(' ')));
    for (const r of sorted) {
      const del = h('button', { className: 'small', title: 'Remove this move' }, '✕');
      del.onclick = async () => {
        await db.repertoire.delete(r.id);
        this.render();
      };
      const shown = numbered([...r.line, r.san]);
      ul.append(h('li', {}, h('span', { className: 'meta' }, r.color === 'white' ? '○ ' : '● '), h('span', { className: 'mono' }, shown), ' ', h('span', { className: 'meta' }, `box ${r.box}`), ' ', del));
    }
    return ul;
  }

  private dueList(): Promise<RepertoireMove[]> {
    const p = this.getProfile();
    return db.repertoire.where('[profile+due]').between([p, Dexie.minKey], [p, Date.now()], true, true).toArray();
  }

  private async next() {
    const due = await this.dueList();
    // Shorter lines first: learn the start of the tree before the branches.
    due.sort((a, b) => a.line.length - b.line.length || a.due - b.due);
    this.current = due[0] ?? null;
    if (!this.current) {
      this.render('All repertoire moves done for now.');
      return;
    }
    const card = this.current;
    const pos = new Chess();
    for (const m of card.line) pos.move(m);
    const last = pos.history({ verbose: true }).at(-1);
    const prompt = h('p', {}, card.line.length ? `After ${numbered(card.line)}: what do you play?` : `Your first move as White?`);
    const feedback = h('p', { className: 'feedback' });
    const nextBtn = h('button', { hidden: true }, 'Next');
    nextBtn.onclick = () => this.next();
    const stopBtn = h('button', {}, 'Stop');
    stopBtn.onclick = () => this.render();
    this.root.replaceChildren(h('p', { className: 'meta' }, `${due.length} due`), prompt, feedback, h('div', { className: 'row' }, nextBtn, stopBtn));

    this.mini.show(pos.fen(), {
      orientation: card.color,
      lastMove: last ? [last.from, last.to] : undefined,
      onMove: async (mv) => {
        const ok = mv.san === card.san;
        await db.repertoire.put(schedule(card, ok, Date.now()));
        const right = new Chess(pos.fen()).move(card.san);
        this.mini.show(right.after, { lastMove: [right.from, right.to], shapes: ok ? [] : [arrow(right.from, right.to)] });
        feedback.textContent = ok ? `✔ ${mv.san}` : `✘ ${mv.san}. Your repertoire move is ${card.san}. You will see it again soon.`;
        nextBtn.hidden = false;
      },
    });
  }
}
