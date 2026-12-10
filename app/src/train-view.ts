// The Train tab: one board shared by three trainers (gambits, repertoire, guess the move).
import type { BoardScreen } from './board';
import { ClassicsView } from './classics-view';
import { $ } from './dom';
import type { Engine } from './engine';
import { GambitsView } from './gambits-view';
import { MiniBoard } from './mini-board';
import { RepertoireView } from './repertoire-view';

type Pane = 'gambits' | 'repertoire' | 'classics';

export class TrainView {
  private mini: MiniBoard | null = null;
  private pane: Pane = 'gambits';
  gambits!: GambitsView;
  repertoire!: RepertoireView;
  classics!: ClassicsView;

  constructor(
    private board: BoardScreen,
    private getProfile: () => string,
    private getEngine: () => Engine,
    private showBoard: () => void,
  ) {
    for (const b of document.querySelectorAll<HTMLButtonElement>('#train-tabs button')) {
      b.onclick = () => {
        this.pane = b.dataset.pane as Pane;
        this.refresh();
      };
    }
    // The repertoire is needed before the tab is ever opened (Board → "Add line").
    this.repertoire = new RepertoireView($('train-repertoire'), this.board_(), getProfile);
  }

  /** The board is created lazily-but-once; chessground needs its element in the page. */
  private board_(): MiniBoard {
    this.mini ??= new MiniBoard($('train-board'));
    return this.mini;
  }

  refresh() {
    const mini = this.board_();
    this.gambits ??= new GambitsView($('train-gambits'), mini, this.board, this.getProfile, this.getEngine, this.showBoard);
    this.classics ??= new ClassicsView($('train-classics'), mini, this.getEngine);
    for (const b of document.querySelectorAll<HTMLButtonElement>('#train-tabs button')) b.classList.toggle('active', b.dataset.pane === this.pane);
    for (const p of ['gambits', 'repertoire', 'classics'] as Pane[]) $(`train-${p}`).hidden = p !== this.pane;
    mini.cg.redrawAll(); // the board may have been hidden when created
    if (this.pane !== 'classics') this.classics.leave();
    if (this.pane === 'gambits') this.gambits.render();
    if (this.pane === 'repertoire') this.repertoire.render();
    if (this.pane === 'classics') this.classics.render();
  }
}
