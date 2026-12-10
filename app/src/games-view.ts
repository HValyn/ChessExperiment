// "My games": stored games of the active profile, filterable, tap to open on the board.
import { db, type ReviewRecord } from './db';
import type { BoardScreen } from './board';
import { reviewGame } from './review-view';
import { formatTimeControl, type GameRecord } from './pgn';

const PAGE = 100;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class GamesView {
  private all: GameRecord[] = [];
  private reviews = new Map<string, ReviewRecord>();
  private shownCount = PAGE;
  private stopBatch = false;

  constructor(
    private getProfile: () => string | null,
    private openGame: (g: GameRecord) => void,
    private board: BoardScreen,
  ) {
    $('btn-batch-review').onclick = () => this.batchReview(5);
    $('btn-batch-stop').onclick = () => (this.stopBatch = true);
    $('filter-tc').onchange = () => this.render(true);
    $('filter-result').onchange = () => this.render(true);
    $('btn-more').onclick = () => {
      this.shownCount += PAGE;
      this.render(false);
    };
  }

  /** Reload from IndexedDB (call when the screen is shown or after a sync). */
  async refresh() {
    const p = this.getProfile();
    this.all = p ? await db.gamesFor(p) : [];
    this.reviews = new Map((p ? await db.reviews.where('profile').equals(p).toArray() : []).map((r) => [r.url, r]));
    this.render(true);
  }

  /** Review the newest games that have not been reviewed yet, one after another. */
  private async batchReview(count: number) {
    const p = this.getProfile();
    if (!p) return;
    const todo = this.all.filter((g) => !this.reviews.has(g.url)).slice(0, count);
    if (!todo.length) {
      $('batch-progress').textContent = 'All games are already reviewed.';
      return;
    }
    this.stopBatch = false;
    $<HTMLButtonElement>('btn-batch-review').disabled = true;
    $('btn-batch-stop').hidden = false;
    this.board.releaseEngine();
    let puzzles = 0;
    for (const [i, g] of todo.entries()) {
      const res = await reviewGame(g.pgn, { profile: p, color: g.color, source: gameSource(g), url: g.url }, this.board.engineInstance(), {
        onProgress: (d, t) => ($('batch-progress').textContent = `Game ${i + 1}/${todo.length}: position ${d}/${t}…`),
        cancelled: () => this.stopBatch,
      });
      if (!res) break;
      puzzles += res.newPuzzles;
    }
    $<HTMLButtonElement>('btn-batch-review').disabled = false;
    $('btn-batch-stop').hidden = true;
    $('batch-progress').textContent = `${this.stopBatch ? 'Stopped' : 'Done'}. ${puzzles} new drill puzzle${puzzles === 1 ? '' : 's'}.`;
    await this.refresh();
  }

  private render(resetPaging: boolean) {
    if (resetPaging) this.shownCount = PAGE;
    const tc = $<HTMLSelectElement>('filter-tc').value;
    const res = $<HTMLSelectElement>('filter-result').value;
    const list = this.all.filter((g) => (tc === 'all' || g.timeClass === tc) && (res === 'all' || g.result === res));

    const p = this.getProfile();
    $('games-summary').textContent = !p
      ? 'No profile yet — add your Chess.com username on the Profiles tab.'
      : `${list.length} game(s)` + summarise(list);

    const ul = $('games-list');
    ul.innerHTML = '';
    for (const g of list.slice(0, this.shownCount)) {
      const li = document.createElement('li');
      li.className = `game ${g.result}`;
      const date = new Date(g.endTime).toLocaleDateString();
      li.innerHTML = `
        <span class="res">${g.result === 'win' ? 'W' : g.result === 'loss' ? 'L' : '½'}</span>
        <span class="col ${g.color}" title="You played ${g.color}"></span>
        <span class="opp"></span>
        <span class="meta">${formatTimeControl(g.timeControl)} · ${date} · ${g.resultCode}</span>`;
      // Usernames go in via textContent, never innerHTML.
      li.querySelector('.opp')!.textContent = `${g.myRating} vs ${g.opponent} (${g.opponentRating})`;
      const rv = this.reviews.get(g.url);
      if (rv) {
        const c = rv.counts;
        li.querySelector('.meta')!.append(
          ` · reviewed: ${rv.accuracy?.toFixed(0) ?? '–'}% accuracy, ${c.mistake} ?, ${c.blunder} ??` + (rv.opening ? ` · ${rv.opening}` : ''),
        );
      }
      li.onclick = () => this.openGame(g);
      ul.append(li);
    }
    $('btn-more').hidden = list.length <= this.shownCount;
  }
}

export function gameSource(g: GameRecord): string {
  return `vs ${g.opponent} · ${new Date(g.endTime).toLocaleDateString()}`;
}

function summarise(list: GameRecord[]): string {
  if (!list.length) return '';
  const w = list.filter((g) => g.result === 'win').length;
  const d = list.filter((g) => g.result === 'draw').length;
  const l = list.length - w - d;
  return ` · +${w} =${d} −${l} (${Math.round((100 * (w + d / 2)) / list.length)}%)`;
}
