// Position editor, with "photo tracing": load a photo or screenshot of a board, mark its two
// corners, and the cropped picture is laid over the editor board so you can place the pieces
// on top of it. (Automatic piece recognition would need an image model; tracing works offline
// on any photo, including real boards.)
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Color, Key, Role } from 'chessground/types';
import { validateFen } from 'chess.js';
import { $, h } from './dom';

type Tool = { color: Color; role: Role } | 'move' | 'erase';

const ROLES: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

export class Editor {
  private cg: Api | null = null;
  private tool: Tool = 'move';
  private corners: [number, number][] = [];
  private image: HTMLImageElement | null = null;

  constructor(private useFen: (fen: string) => void) {
    this.buildPalette();
    $('ed-start').onclick = () => this.setPlacement(START);
    $('ed-clear').onclick = () => this.setPlacement('8/8/8/8/8/8/8/8');
    $('ed-flip').onclick = () => this.cg?.toggleOrientation();
    $<HTMLSelectElement>('ed-turn').onchange = () => this.updateFen();
    for (const id of ['ed-K', 'ed-Q', 'ed-k', 'ed-q']) $(id).onchange = () => this.updateFen();
    $('ed-use').onclick = () => {
      const fen = this.fen();
      const v = validateFen(fen);
      if (!v.ok) {
        $('ed-msg').textContent = `Not a legal position: ${v.error}`;
        return;
      }
      this.useFen(fen);
    };
    $<HTMLInputElement>('ed-photo').onchange = (e) => this.loadPhoto((e.target as HTMLInputElement).files?.[0]);
    $<HTMLInputElement>('ed-opacity').oninput = (e) => ($('ed-overlay').style.opacity = (e.target as HTMLInputElement).value);
    $('ed-photo-hide').onclick = () => {
      $('ed-overlay').hidden = !$('ed-overlay').hidden;
    };
    $<HTMLCanvasElement>('ed-canvas').onclick = (e) => this.cornerClick(e);
  }

  /** Called when the screen is shown, with the position to start from. */
  open(fen: string) {
    this.cg ??= Chessground($('editor-board'), {
      movable: { free: true, color: 'both', showDests: false },
      draggable: { deleteOnDropOff: true },
      highlight: { lastMove: false, check: false },
      animation: { enabled: false },
      events: { select: (k) => this.onSquare(k), change: () => this.updateFen() },
    });
    this.cg.redrawAll();
    const [placement, turn, castling] = fen.split(' ');
    this.cg.set({ fen: placement });
    $<HTMLSelectElement>('ed-turn').value = turn === 'b' ? 'b' : 'w';
    for (const c of ['K', 'Q', 'k', 'q']) $<HTMLInputElement>(`ed-${c}`).checked = (castling ?? '').includes(c);
    this.updateFen();
  }

  private buildPalette() {
    const pal = $('ed-palette');
    const mk = (tool: Tool, content: Node | string, title: string) => {
      const b = h('button', { title, className: 'tool' }, content);
      b.onclick = () => {
        this.tool = tool;
        for (const x of pal.querySelectorAll('button')) x.classList.toggle('active', x === b);
        // Placing/erasing works by tapping squares, so turn piece dragging off meanwhile.
        this.cg?.set({ movable: { color: tool === 'move' ? 'both' : undefined }, draggable: { enabled: tool === 'move' } });
      };
      return b;
    };
    const moveBtn = mk('move', '✋', 'Move pieces (drag off the board to delete)');
    moveBtn.classList.add('active');
    pal.append(moveBtn, mk('erase', '🧽', 'Erase: tap a piece'));
    for (const color of ['white', 'black'] as Color[]) {
      for (const role of ROLES) {
        const piece = document.createElement('piece');
        piece.className = `${color} ${role}`;
        pal.append(mk({ color, role }, piece, `Place ${color} ${role}`));
      }
    }
  }

  private onSquare(key: Key) {
    if (!this.cg || this.tool === 'move') return;
    this.cg.setPieces(new Map([[key, this.tool === 'erase' ? undefined : { ...this.tool }]]));
    this.cg.selectSquare(null);
    this.updateFen();
  }

  private setPlacement(p: string) {
    this.cg?.set({ fen: p });
    for (const c of ['K', 'Q', 'k', 'q']) $<HTMLInputElement>(`ed-${c}`).checked = p === START;
    $<HTMLSelectElement>('ed-turn').value = 'w';
    this.updateFen();
  }

  fen(): string {
    const placement = this.cg?.getFen() ?? '8/8/8/8/8/8/8/8';
    const castling = ['K', 'Q', 'k', 'q'].filter((c) => $<HTMLInputElement>(`ed-${c}`).checked && castlingPossible(placement, c)).join('') || '-';
    return `${placement} ${$<HTMLSelectElement>('ed-turn').value} ${castling} - 0 1`;
  }

  private updateFen() {
    const fen = this.fen();
    $<HTMLInputElement>('ed-fen').value = fen;
    const v = validateFen(fen);
    $('ed-msg').textContent = v.ok ? '' : v.error ?? '';
  }

  // ---------- photo tracing ----------

  private loadPhoto(file: File | undefined) {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      this.image = img;
      this.corners = [];
      const canvas = $<HTMLCanvasElement>('ed-canvas');
      const scale = Math.min(1, 900 / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.hidden = false;
      $('ed-photo-help').textContent = 'Tap the TOP-LEFT corner of the board in the photo (as it will be shown: White at the bottom).';
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  }

  private cornerClick(e: MouseEvent) {
    if (!this.image) return;
    const canvas = e.target as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * canvas.width;
    const y = ((e.clientY - r.top) / r.height) * canvas.height;
    this.corners.push([x, y]);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#81b64c';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 2 * Math.PI);
    ctx.fill();
    if (this.corners.length === 1) {
      $('ed-photo-help').textContent = 'Now tap the BOTTOM-RIGHT corner.';
      return;
    }
    const [[x1, y1], [x2, y2]] = this.corners;
    const w = Math.abs(x2 - x1);
    const hgt = Math.abs(y2 - y1);
    if (w < 20 || hgt < 20) {
      this.corners = [];
      $('ed-photo-help').textContent = 'Too small. Tap the top-left corner again.';
      return;
    }
    // Crop from the full-resolution image into a square picture the size of the board.
    const k = this.image.width / canvas.width;
    const out = document.createElement('canvas');
    out.width = out.height = 640;
    out.getContext('2d')!.drawImage(this.image, Math.min(x1, x2) * k, Math.min(y1, y2) * k, w * k, hgt * k, 0, 0, 640, 640);
    const overlay = $<HTMLImageElement>('ed-overlay');
    overlay.src = out.toDataURL('image/jpeg', 0.85);
    overlay.hidden = false;
    canvas.hidden = true;
    this.cg?.set({ orientation: 'white' });
    $('ed-photo-help').textContent = 'The photo is now under the pieces. Place pieces on top of it, then press "Use this position". Use the slider to fade it.';
    $('ed-photo-tools').hidden = false;
  }
}

/** Castling right `c` only makes sense if that king and rook are on their start squares. */
function castlingPossible(placement: string, c: string): boolean {
  const rows = placement.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(+d)));
  const rank1 = rows[7] ?? '';
  const rank8 = rows[0] ?? '';
  if (c === 'K') return rank1[4] === 'K' && rank1[7] === 'R';
  if (c === 'Q') return rank1[4] === 'K' && rank1[0] === 'R';
  if (c === 'k') return rank8[4] === 'k' && rank8[7] === 'r';
  return rank8[4] === 'k' && rank8[0] === 'r';
}
