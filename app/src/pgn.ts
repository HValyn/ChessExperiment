// Pure helpers: no DOM, no IndexedDB, no network. Everything here is unit-tested.

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';
export type Outcome = 'win' | 'loss' | 'draw';

/** One game as stored in IndexedDB, seen from the profile owner's side. */
export interface GameRecord {
  url: string; // Chess.com game URL (unique per profile)
  profile: string; // lower-case Chess.com username that owns this record
  endTime: number; // ms since epoch
  timeClass: TimeClass;
  timeControl: string; // Chess.com format: "600", "180+2", "1/86400"
  rated: boolean;
  color: 'white' | 'black';
  result: Outcome;
  resultCode: string; // my Chess.com result code: "win", "timeout", "resigned", "agreed"...
  myRating: number;
  opponent: string;
  opponentRating: number;
  pgn: string; // full PGN, including {[%clk h:mm:ss]} comments
}

/** The subset of a Chess.com "games/{YYYY}/{MM}" entry we use. */
export interface ChessComGame {
  url: string;
  pgn?: string;
  time_control: string;
  time_class: string;
  end_time: number; // seconds
  rated: boolean;
  rules: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

const DRAW_CODES = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

/** Chess.com result code (for one player) -> win/loss/draw. */
export function outcomeFromCode(code: string): Outcome {
  if (code === 'win') return 'win';
  if (DRAW_CODES.has(code)) return 'draw';
  return 'loss'; // checkmated, resigned, timeout, abandoned, lose, ...
}

/**
 * Turn a Chess.com API game into our record, from `username`'s point of view.
 * Returns null for games we can't use (variants like Chess960, missing PGN,
 * or games the user didn't play in).
 */
export function toGameRecord(g: ChessComGame, username: string): GameRecord | null {
  if (g.rules !== 'chess' || !g.pgn) return null;
  const me = username.toLowerCase();
  let color: 'white' | 'black';
  if (g.white.username.toLowerCase() === me) color = 'white';
  else if (g.black.username.toLowerCase() === me) color = 'black';
  else return null;
  const mine = g[color];
  const theirs = color === 'white' ? g.black : g.white;
  return {
    url: g.url,
    profile: me,
    endTime: g.end_time * 1000,
    timeClass: g.time_class as TimeClass,
    timeControl: g.time_control,
    rated: g.rated,
    color,
    result: outcomeFromCode(mine.result),
    resultCode: mine.result,
    myRating: mine.rating,
    opponent: theirs.username,
    opponentRating: theirs.rating,
    pgn: g.pgn,
  };
}

/** ".../games/2026/03" -> "2026/03" */
export function monthFromArchiveUrl(url: string): string {
  const m = url.match(/(\d{4})\/(\d{2})\/?$/);
  if (!m) throw new Error(`Unexpected archive URL: ${url}`);
  return `${m[1]}/${m[2]}`;
}

/** Start of the month AFTER "YYYY/MM", in ms (UTC). */
export function monthEndMs(month: string): number {
  const [y, m] = month.split('/').map(Number);
  return Date.UTC(y, m, 1); // JS months are 0-based, so this is the 1st of the next month
}

/** "180+2" -> "3+2", "600" -> "10 min", "1/86400" -> "1 day" */
export function formatTimeControl(tc: string): string {
  if (tc.includes('/')) {
    const days = Number(tc.split('/')[1]) / 86400;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  const [base, inc] = tc.split('+').map(Number);
  const mins = base / 60;
  const baseStr = Number.isInteger(mins) ? String(mins) : `${base}s`;
  if (inc) return `${baseStr}+${inc}`;
  return Number.isInteger(mins) ? `${mins} min` : baseStr;
}

/** Decide whether pasted text is a FEN or a PGN. */
export function detectInput(text: string): 'fen' | 'pgn' {
  const t = text.trim();
  // A FEN is a single line: 8 ranks separated by "/" then the side to move.
  if (/^([1-8pnbrqkPNBRQK]+\/){7}[1-8pnbrqkPNBRQK]+\s+[wb](\s|$)/.test(t)) return 'fen';
  return 'pgn';
}

/** All [%clk h:mm:ss(.s)] values in a PGN, in seconds, in move order. */
export function extractClocks(pgn: string): number[] {
  const out: number[] = [];
  for (const m of pgn.matchAll(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g)) {
    out.push(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  return out;
}
