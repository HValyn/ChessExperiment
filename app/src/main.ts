// Entry point: wires the three screens together and registers the service worker.
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { BoardScreen } from './board';
import { GamesView } from './games-view';
import { ProfilesView } from './profiles-view';

const board = new BoardScreen();
const profiles = new ProfilesView(() => games.refresh());
const games = new GamesView(
  () => profiles.active,
  (g) => {
    board.load(g.pgn, g.color);
    show('board');
  },
);

function show(view: 'board' | 'games' | 'profiles') {
  for (const el of document.querySelectorAll('.view')) el.classList.toggle('active', el.id === `view-${view}`);
  for (const el of document.querySelectorAll<HTMLButtonElement>('nav button')) {
    el.classList.toggle('active', el.dataset.view === view);
  }
  if (view === 'games') games.refresh();
  if (view === 'profiles') profiles.refresh();
}

for (const b of document.querySelectorAll<HTMLButtonElement>('nav button')) {
  b.onclick = () => show(b.dataset.view as 'board' | 'games' | 'profiles');
}

profiles.refresh();
show('board');

// Service worker: precaches the app + engine so everything works offline after one load.
registerSW({
  immediate: true,
  onOfflineReady() {
    document.getElementById('offline-badge')!.hidden = false;
  },
});
