// Entry point: wires the screens together and registers the service worker.
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { BoardScreen } from './board';
import { db } from './db';
import { DrillView } from './drill-view';
import { GamesView, gameSource } from './games-view';
import { ProfilesView } from './profiles-view';
import { ReviewView } from './review-view';

type View = 'board' | 'games' | 'drill' | 'profiles';

const board = new BoardScreen();
const profiles = new ProfilesView(() => games.refresh());
const games = new GamesView(
  () => profiles.active,
  (g) => {
    board.load(g.pgn, g.color, { color: g.color, source: gameSource(g), url: g.url });
    show('board');
  },
  board,
);
new ReviewView(board, () => profiles.active, () => {});
const drill = new DrillView(
  () => profiles.active ?? 'guest',
  () => {
    board.releaseEngine();
    return board.engineInstance();
  },
  async (p) => {
    const g = await db.games.get([p.profile, p.url]);
    if (!g) {
      alert('That game was played here, not imported, so it is not stored.');
      return;
    }
    board.load(g.pgn, g.color, { color: g.color, source: gameSource(g), url: g.url });
    board.goTo(p.ply - 1);
    show('board');
  },
);

function show(view: View) {
  for (const el of document.querySelectorAll('.view')) el.classList.toggle('active', el.id === `view-${view}`);
  for (const el of document.querySelectorAll<HTMLButtonElement>('nav button')) {
    el.classList.toggle('active', el.dataset.view === view);
  }
  if (view === 'games') games.refresh();
  if (view === 'drill') drill.refresh();
  if (view === 'profiles') profiles.refresh();
}

for (const b of document.querySelectorAll<HTMLButtonElement>('nav button')) {
  b.onclick = () => show(b.dataset.view as View);
}

profiles.refresh();
show('board');

// Service worker: precaches the app, engine, Maia models and openings so everything works offline.
registerSW({
  immediate: true,
  onOfflineReady() {
    document.getElementById('offline-badge')!.hidden = false;
  },
});
