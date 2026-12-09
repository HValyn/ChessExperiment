// Stockfish (single-threaded lite WASM build) running in a Web Worker, spoken to over UCI.
// Only one search runs at a time. Starting a new search stops the current one, and
// a search that was superseded before it started is skipped.

export interface EngineInfo {
  depth: number;
  /** Score from WHITE's point of view: centipawns, or mate in N (negative = Black mates). */
  cp?: number;
  mate?: number;
  pv: string[]; // UCI moves, e.g. ["e2e4", "e7e5"]
}

export interface SearchResult {
  bestMove: string; // UCI, or "(none)" when there is no legal move
  info?: EngineInfo; // last info line seen
}

/** Play-vs-Stockfish strength levels. Strengths are rough guesses, not calibrated. */
export interface Level {
  name: string;
  skill: number; // UCI "Skill Level" 0..20
  depth: number;
  movetimeMs: number;
  randomMoveChance: number; // the app plays a random legal move this often (Stockfish alone can't play below ~1000)
}

export const LEVELS: Level[] = [
  { name: '1 · Beginner', skill: 0, depth: 1, movetimeMs: 50, randomMoveChance: 0.3 },
  { name: '2 · Casual', skill: 0, depth: 2, movetimeMs: 100, randomMoveChance: 0.1 },
  { name: '3 · Club', skill: 4, depth: 5, movetimeMs: 300, randomMoveChance: 0 },
  { name: '4 · Strong club', skill: 10, depth: 10, movetimeMs: 600, randomMoveChance: 0 },
  { name: '5 · Full strength', skill: 20, depth: 16, movetimeMs: 1500, randomMoveChance: 0 },
];

/** Analysis depth cap: lower on phones to save battery and keep the UI responsive. */
export const ANALYSIS_DEPTH = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 14 : 18;

/** Parse one UCI "info" line. Returns null for lines without a main-line score. */
export function parseInfo(line: string, whiteToMove: boolean): EngineInfo | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  if (/ (lowerbound|upperbound)/.test(line)) return null;
  const multipv = line.match(/ multipv (\d+)/);
  if (multipv && multipv[1] !== '1') return null;
  const depth = Number(line.match(/ depth (\d+)/)?.[1] ?? 0);
  const sign = whiteToMove ? 1 : -1; // UCI scores are from the side to move
  const cp = line.match(/ score cp (-?\d+)/);
  const mate = line.match(/ score mate (-?\d+)/);
  const pv = line.split(' pv ')[1].trim().split(/\s+/);
  return {
    depth,
    cp: cp ? sign * Number(cp[1]) : undefined,
    mate: mate ? sign * Number(mate[1]) : undefined,
    pv,
  };
}

/** Lichess-style win percentage for White (0..100) from an eval. */
export function whiteWinPercent(info: Pick<EngineInfo, 'cp' | 'mate'>): number {
  if (info.mate !== undefined) return info.mate > 0 ? 100 : info.mate < 0 ? 0 : 50;
  const cp = info.cp ?? 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export class Engine {
  private worker: Worker;
  private onLine: ((line: string) => void) | null = null;
  private running = false;
  private queue: Promise<unknown> = Promise.resolve();
  private latest = 0; // id of the most recently requested search
  private ready: Promise<void>;

  constructor() {
    this.worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);
    this.worker.onmessage = (e: MessageEvent<string>) => this.onLine?.(e.data);
    this.ready = this.handshake();
  }

  private post(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(token: string, cmd: string): Promise<void> {
    return new Promise((resolve) => {
      this.onLine = (line) => {
        if (line.startsWith(token)) {
          this.onLine = null;
          resolve();
        }
      };
      this.post(cmd);
    });
  }

  private async handshake() {
    await this.waitFor('uciok', 'uci');
    this.post('setoption name Hash value 32');
    await this.waitFor('readyok', 'isready');
  }

  /**
   * Search a position. `go` is the UCI go arguments, e.g. "depth 18".
   * Resolves null if a newer search was requested before this one got to run.
   */
  search(
    fen: string,
    go: string,
    skill = 20,
    onInfo?: (info: EngineInfo) => void,
  ): Promise<SearchResult | null> {
    const id = ++this.latest;
    if (this.running) this.post('stop'); // current search will answer "bestmove" quickly
    const whiteToMove = fen.split(' ')[1] !== 'b';

    const run = async (): Promise<SearchResult | null> => {
      await this.ready;
      if (id !== this.latest) return null; // superseded while waiting
      this.post(`setoption name Skill Level value ${skill}`);
      await this.waitFor('readyok', 'isready');
      if (id !== this.latest) return null;
      return new Promise((resolve) => {
        let last: EngineInfo | undefined;
        this.running = true;
        this.onLine = (line) => {
          const info = parseInfo(line, whiteToMove);
          if (info) {
            last = info;
            if (id === this.latest) onInfo?.(info);
          } else if (line.startsWith('bestmove')) {
            this.running = false;
            this.onLine = null;
            resolve({ bestMove: line.split(' ')[1], info: last });
          }
        };
        this.post(`position fen ${fen}`);
        this.post(`go ${go}`);
      });
    };
    const p = this.queue.then(run);
    this.queue = p.catch(() => {});
    return p;
  }

  /** Stop whatever is running and drop anything queued. */
  stop() {
    this.latest++;
    if (this.running) this.post('stop');
  }
}
