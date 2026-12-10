// Hand-picked opening traps for the "trap bots". A trap bot follows a line while your moves
// match it, and falls back to Maia as soon as you leave it. Every line is checked by
// test/traps.test.ts: all moves legal, and every line marked `mate` really ends in mate.
// (Gambits with plan cards are in gambits.json; pipeline/gambit_stats.py scores them on Lichess data.)

export interface Trap {
  name: string;
  bot: 'white' | 'black'; // the side the bot plays
  moves: string; // SAN from the start position, the whole line including your "mistake"
  mate?: boolean;
  lesson: string; // shown when the line is completed
}

export const TRAPS: Trap[] = [
  // ----- bot plays White -----
  {
    name: "Scholar's mate",
    bot: 'white',
    moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#',
    mate: true,
    lesson: 'Qh5 + Bc4 both hit f7. Defend with ...g6 or ...Qe7 before developing the knight to f6.',
  },
  {
    name: "Scholar's mate (queen first)",
    bot: 'white',
    moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
    mate: true,
    lesson: 'Same idea. After Qh5, ...g6 or ...Qe7 stops it, then kick the queen with ...Nf6 later.',
  },
  {
    name: "Legal's mate",
    bot: 'white',
    moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#',
    mate: true,
    lesson: 'The pinned knight was not really pinned. Before grabbing a queen, check what the "pinned" piece threatens.',
  },
  {
    name: 'Damiano defence punished',
    bot: 'white',
    moves: 'e4 e5 Nf3 f6 Nxe5 fxe5 Qh5+ Ke7 Qxe5+ Kf7 Bc4+',
    lesson: '...f6 weakens the king and does not really defend e5. Defend e5 with ...Nc6 or ...d6 instead.',
  },
  {
    name: 'Fried Liver attack',
    bot: 'white',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3',
    lesson: 'After Ng5, recapturing with ...Nxd5 lets White sacrifice on f7. ...Na5 is the main safe reply.',
  },
  // ----- bot plays Black -----
  {
    name: 'Blackburne Shilling gambit',
    bot: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#',
    mate: true,
    lesson: 'Nxe5 looks like a free pawn but walks into ...Qg5. Against ...Nd4, castle or take the knight with Nxd4.',
  },
  {
    name: 'Stafford gambit',
    bot: 'black',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5 Nxe4 Bxd8 Bxf2+ Ke2 Bg4#',
    mate: true,
    lesson: 'Bg5 pins nothing: the knight jumps away with discovered threats. Against the Stafford, play Nc3 and keep the king safe.',
  },
  {
    name: 'Englund gambit trap',
    bot: 'black',
    moves: 'd4 e5 dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3 Bb4 Qd2 Bxc3 Qxc3 Qc1#',
    mate: true,
    lesson: 'Bf4 leaves b2 hanging. After ...Qe7, Qd5 or Nc3 keeps things safe.',
  },
  {
    name: 'Elephant trap',
    bot: 'black',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8',
    lesson: "Nxd5 looks like winning a pawn, but the d7 knight means Black's queen is not really hanging: ...Bb4+ wins a piece.",
  },
  {
    name: "Noah's Ark trap",
    bot: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4',
    lesson: 'Taking on d4 with the queen lets ...c5 and ...c4 trap the b3 bishop. Watch for pawn chains closing on a bishop.',
  },
  {
    name: 'Fishing Pole trap',
    bot: 'black',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4 Ne1 Qh4 f3 g3',
    lesson: 'Taking the knight on g4 opens the h-file for Black. ...Qh2# is coming. Ignore the knight (e.g. d3) instead.',
  },
];

/**
 * The trap bot's next move (SAN) if the game so far (SAN list from the start position)
 * follows one or more trap lines and it is the bot's turn in them; otherwise null.
 * Several matching lines -> one is picked at random.
 */
export function trapMove(played: string[], bot: 'white' | 'black', rand = Math.random): { san: string; trap: Trap } | null {
  const botToMove = (played.length % 2 === 0) === (bot === 'white');
  if (!botToMove) return null;
  const options = TRAPS.filter((t) => {
    if (t.bot !== bot) return false;
    const line = t.moves.split(' ');
    return line.length > played.length && played.every((m, i) => line[i] === m);
  });
  if (!options.length) return null;
  const trap = options[Math.floor(rand() * options.length)];
  return { san: trap.moves.split(' ')[played.length], trap };
}

/** A trap whose full line equals the game so far (to show its lesson), or null. */
export function completedTrap(played: string[]): Trap | null {
  const s = played.join(' ');
  return TRAPS.find((t) => t.moves === s) ?? null;
}
