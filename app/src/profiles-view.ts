// "Profiles": one local profile per Chess.com username. Add, sync, switch, delete.
import { db } from './db';
import { ratingsFromStats, syncProfile } from './chesscom';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const KEY = 'activeProfile';

export class ProfilesView {
  private syncing = false;

  constructor(private onChange: () => void) {
    $<HTMLFormElement>('add-profile').onsubmit = (e) => {
      e.preventDefault();
      const input = $<HTMLInputElement>('new-username');
      const name = input.value.trim();
      if (name) this.sync(name).then((ok) => ok && (input.value = ''));
    };
  }

  get active(): string | null {
    return localStorage.getItem(KEY);
  }

  setActive(username: string) {
    localStorage.setItem(KEY, username);
    this.onChange();
    this.refresh();
  }

  private log(msg: string) {
    $('sync-log').textContent = msg;
  }

  /** Sync a user; on success make it the active profile. Returns true on success. */
  async sync(username: string): Promise<boolean> {
    if (this.syncing) return false;
    this.syncing = true;
    document.body.classList.add('syncing');
    try {
      await syncProfile(db, username, { onProgress: (m) => this.log(m) });
      this.setActive(username.trim().toLowerCase());
      return true;
    } catch (e) {
      this.log(`Sync failed: ${(e as Error).message}`);
      return false;
    } finally {
      this.syncing = false;
      document.body.classList.remove('syncing');
      this.refresh();
    }
  }

  async refresh() {
    const profiles = await db.profiles.toArray();
    // If the stored active profile was deleted, fall back to the first one.
    if (profiles.length && !profiles.some((p) => p.username === this.active)) {
      localStorage.setItem(KEY, profiles[0].username);
      this.onChange();
    }
    const ul = $('profiles-list');
    ul.innerHTML = '';
    for (const p of profiles) {
      const stats = await db.stats.get(p.username);
      const count = await db.games.where('profile').equals(p.username).count();
      const r = stats ? ratingsFromStats(stats.raw) : {};
      const ratings = (['rapid', 'blitz', 'bullet', 'daily'] as const)
        .filter((tc) => r[tc])
        .map((tc) => `${tc} ${r[tc]}`)
        .join(' · ');
      const li = document.createElement('li');
      li.className = 'profile' + (p.username === this.active ? ' active' : '');
      li.innerHTML = `<div><b class="name"></b> <span class="meta"></span></div>
        <div class="meta"></div>
        <div class="row"><button data-a="use">Use</button><button data-a="sync">Sync</button><button data-a="del">Delete</button></div>`;
      li.querySelector('.name')!.textContent = p.displayName;
      li.querySelectorAll('.meta')[0].textContent = ratings || '(no ratings yet)';
      li.querySelectorAll('.meta')[1].textContent =
        `${count} games · last sync ${p.lastSyncAt ? new Date(p.lastSyncAt).toLocaleString() : 'never'}`;
      li.querySelector<HTMLButtonElement>('[data-a=use]')!.onclick = () => this.setActive(p.username);
      li.querySelector<HTMLButtonElement>('[data-a=sync]')!.onclick = () => this.sync(p.username);
      li.querySelector<HTMLButtonElement>('[data-a=del]')!.onclick = async () => {
        if (!confirm(`Delete profile "${p.displayName}" and its ${count} stored games from this device?`)) return;
        await db.deleteProfile(p.username);
        if (this.active === p.username) localStorage.removeItem(KEY);
        this.onChange();
        this.refresh();
      };
      ul.append(li);
    }
    $('active-profile').textContent = this.active ?? 'no profile';
  }
}
