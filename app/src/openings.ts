// Opening names from the Lichess chess-openings dataset (CC0), prebuilt into
// public/openings.json by scripts/build-openings.mjs as {position: [ECO, name]}.
export type OpeningBook = Record<string, [string, string]>;

let book: Promise<OpeningBook> | null = null;
export function loadOpenings(): Promise<OpeningBook> {
  book ??= fetch(`${import.meta.env.BASE_URL}openings.json`).then((r) => r.json());
  return book;
}

/** The deepest named position reached in the game (FENs oldest first), e.g. "C50 Italian Game". */
export function openingFor(fens: string[], b: OpeningBook): { eco: string; name: string; ply: number } | null {
  let found: { eco: string; name: string; ply: number } | null = null;
  fens.forEach((fen, ply) => {
    const hit = b[fen.split(' ').slice(0, 4).join(' ')];
    if (hit) found = { eco: hit[0], name: hit[1], ply };
  });
  return found;
}
