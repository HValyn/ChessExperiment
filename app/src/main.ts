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
import { TrainView } from './train-view';
import { KidsView } from './kids-view';
import { Editor } from './editor';

type View = 'board' | 'games' | 'drill' | 'train' | 'kids' | 'editor' | 'profiles';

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

const engineForTraining = () => {
  board.releaseEngine();
  return board.engineInstance();
};
const train = new TrainView(board, () => profiles.active ?? 'guest', engineForTraining, () => show('board'));
const kids = new KidsView();
const editor = new Editor((fen) => {
  board.load(fen);
  show('board');
});
document.getElementById('ed-cancel')!.onclick = () => show('board');
document.getElementById('btn-editor')!.onclick = () => {
  editor.open(board.getGame().history({ verbose: true })[board.getPly() - 1]?.after ?? board.getGame().getHeaders().FEN ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  show('editor');
};
document.getElementById('btn-rep-add')!.onclick = async () => {
  const line = board.getGame().history().slice(0, board.getPly());
  const msg = document.getElementById('rep-msg')!;
  if (board.getGame().getHeaders().FEN) {
    msg.textContent = 'Only lines from the normal start position can go in the repertoire.';
    return;
  }
  msg.textContent = await train.repertoire.addLine(line, board.orientation());
};

function show(view: View) {
  if (view !== 'train') train.classics?.leave();
  for (const el of document.querySelectorAll('.view')) el.classList.toggle('active', el.id === `view-${view}`);
  for (const el of document.querySelectorAll<HTMLButtonElement>('nav button')) {
    el.classList.toggle('active', el.dataset.view === view);
  }
  if (view === 'games') games.refresh();
  if (view === 'drill') drill.refresh();
  if (view === 'profiles') profiles.refresh();
  if (view === 'train') train.refresh();
  if (view === 'kids') kids.refresh();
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
