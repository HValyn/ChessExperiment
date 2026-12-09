// "My games": stored games of the active profile, filterable, tap to open on the board.
import { db } from './db';
import { formatTimeControl, type GameRecord } from './pgn';

const PAGE = 100;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class GamesView {
  private all: GameRecord[] = [];
  private shownCount = PAGE;

  constructor(
    private getProfile: () => string | null,
    private openGame: (g: GameRecord) => void,
  ) {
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
    this.render(true);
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
      li.onclick = () => this.openGame(g);
      ul.append(li);
    }
    $('btn-more').hidden = list.length <= this.shownCount;
  }
}

function summarise(list: GameRecord[]): string {
  if (!list.length) return '';
  const w = list.filter((g) => g.result === 'win').length;
  const d = list.filter((g) => g.result === 'draw').length;
  const l = list.length - w - d;
  return ` · +${w} =${d} −${l} (${Math.round((100 * (w + d / 2)) / list.length)}%)`;
}
