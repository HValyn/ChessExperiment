// Famous games for "Guess the move". Game scores are historical facts (no copyright);
// test/classics.test.ts checks every game is legal and ends as stated.
export interface Classic {
  id: string;
  title: string;
  white: string;
  black: string;
  event: string;
  result: '1-0' | '0-1' | '1/2-1/2';
  moves: string; // SAN, space separated
  intro: string; // one line of context shown before you start
}

export const CLASSICS: Classic[] = [
  {
    id: 'opera',
    title: 'The Opera Game',
    white: 'Paul Morphy',
    black: 'Duke Karl / Count Isouard',
    event: 'Paris 1858',
    result: '1-0',
    moves:
      'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#',
    intro: 'Played in a box at the opera. Morphy develops every piece, then sacrifices them to mate. A model of fast development.',
  },
  {
    id: 'reti-tartakower',
    title: 'Queen sacrifice in 11 moves',
    white: 'Richard Réti',
    black: 'Savielly Tartakower',
    event: 'Vienna 1910',
    result: '1-0',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4 Qd8+ Kxd8 Bg5+ Kc7 Bd8#',
    intro: 'A short Caro-Kann where Black grabs pawns and leaves the king in the centre. Watch the open d-file.',
  },
  {
    id: 'lasker-thomas',
    title: 'The king hunt',
    white: 'Edward Lasker',
    black: 'George Alan Thomas',
    event: 'London 1912',
    result: '1-0',
    moves:
      'd4 e6 Nf3 f5 Nc3 Nf6 Bg5 Be7 Bxf6 Bxf6 e4 fxe4 Nxe4 b6 Ne5 O-O Bd3 Bb7 Qh5 Qe7 Qxh7+ Kxh7 Nxf6+ Kh6 Neg4+ Kg5 h4+ Kf4 g3+ Kf3 Be2+ Kg2 Rh2+ Kg1 Kd2#',
    intro: "White sacrifices the queen on h7 and chases Black's king all the way to g1.",
  },
  {
    id: 'immortal',
    title: 'The Immortal Game',
    white: 'Adolf Anderssen',
    black: 'Lionel Kieseritzky',
    event: 'London 1851',
    result: '1-0',
    moves:
      'e4 e5 f4 exf4 Bc4 Qh4+ Kf1 b5 Bxb5 Nf6 Nf3 Qh6 d3 Nh5 Nh4 Qg5 Nf5 c6 g4 Nf6 Rg1 cxb5 h4 Qg6 h5 Qg5 Qf3 Ng8 Bxf4 Qf6 Nc3 Bc5 Nd5 Qxb2 Bd6 Bxg1 e5 Qxa1+ Ke2 Na6 Nxg7+ Kd8 Qf6+ Nxf6 Be7#',
    intro: 'A King\'s Gambit from the romantic era: White gives up both rooks, a bishop and the queen, and mates with three minor pieces.',
  },
  {
    id: 'evergreen',
    title: 'The Evergreen Game',
    white: 'Adolf Anderssen',
    black: 'Jean Dufresne',
    event: 'Berlin 1852',
    result: '1-0',
    moves:
      'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O d3 Qb3 Qf6 e5 Qg6 Re1 Nge7 Ba3 b5 Qxb5 Rb8 Qa4 Bb6 Nbd2 Bb7 Ne4 Qf5 Bxd3 Qh5 Nf6+ gxf6 exf6 Rg8 Rad1 Qxf3 Rxe7+ Nxe7 Qxd7+ Kxd7 Bf5+ Ke8 Bd7+ Kf8 Bxe7#',
    intro: 'An Evans Gambit (one of the gambits in Train). See how the lead in development turns into a mating attack.',
  },
  {
    id: 'paulsen-morphy',
    title: 'Morphy\'s queen sacrifice',
    white: 'Louis Paulsen',
    black: 'Paul Morphy',
    event: 'New York 1857',
    result: '0-1',
    moves:
      'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bc5 O-O O-O Nxe5 Re8 Nxc6 dxc6 Bc4 b5 Be2 Nxe4 Nxe4 Rxe4 Bf3 Re6 c3 Qd3 b4 Bb6 a4 bxa4 Qxa4 Bd7 Ra2 Rae8 Qa6 Qxf3 gxf3 Rg6+ Kh1 Bh3 Rd1 Bg2+ Kg1 Bxf3+ Kf1 Bg2+ Kg1 Bh3+ Kh1 Bxf2 Qf1 Bxf1 Rxf1 Re2 Ra1 Rh6 d4 Be3',
    intro: "You play Morphy (Black). Find the queen sacrifice on move 17 that opens White's king.",
  },
  {
    id: 'game-of-the-century',
    title: 'The Game of the Century',
    white: 'Donald Byrne',
    black: 'Bobby Fischer',
    event: 'New York 1956',
    result: '0-1',
    moves:
      'Nf3 Nf6 c4 g6 Nc3 Bg7 d4 O-O Bf4 d5 Qb3 dxc4 Qxc4 c6 e4 Nbd7 Rd1 Nb6 Qc5 Bg4 Bg5 Na4 Qa3 Nxc3 bxc3 Nxe4 Bxe7 Qb6 Bc4 Nxc3 Bc5 Rfe8+ Kf1 Be6 Bxb6 Bxc4+ Kg1 Ne2+ Kf1 Nxd4+ Kg1 Ne2+ Kf1 Nc3+ Kg1 axb6 Qb4 Ra4 Qxb6 Nxd1 h3 Rxa2 Kh2 Nxf2 Re1 Rxe1 Qd8+ Bf8 Nxe1 Bd5 Nf3 Ne4 Qb8 b5 h4 h5 Ne5 Kg7 Kg1 Bc5+ Kf1 Ng3+ Ke1 Bb4+ Kd1 Bb3+ Kc1 Ne2+ Kb1 Nc3+ Kc1 Rc2#',
    intro: '13-year-old Fischer (Black) gives up his queen for a crushing attack. You play Black.',
  },
  {
    id: 'levitsky-marshall',
    title: 'The gold coins game',
    white: 'Stepan Levitsky',
    black: 'Frank Marshall',
    event: 'Breslau 1912',
    result: '0-1',
    moves:
      'd4 e6 e4 d5 Nc3 c5 Nf3 Nc6 exd5 exd5 Be2 Nf6 O-O Be7 Bg5 O-O dxc5 Be6 Nd4 Bxc5 Nxe6 fxe6 Bg4 Qd6 Bh3 Rae8 Qd2 Bb4 Bxf6 Rxf6 Rad1 Qc5 Qe2 Bxc3 bxc3 Qxc3 Rxd5 Nd4 Qh5 Ref8 Re5 Rh6 Qg5 Rxh3 Rc5 Qg3',
    intro: 'Legend says the spectators threw gold coins on the board after Black\'s last move. You play Black.',
  },
  {
    id: 'short-timman',
    title: 'The king walk',
    white: 'Nigel Short',
    black: 'Jan Timman',
    event: 'Tilburg 1991',
    result: '1-0',
    moves:
      'e4 Nf6 e5 Nd5 d4 d6 Nf3 g6 Bc4 Nb6 Bb3 Bg7 Qe2 Nc6 O-O O-O h3 a5 a4 dxe5 dxe5 Nd4 Nxd4 Qxd4 Re1 e6 Nd2 Nd5 Nf3 Qc5 Qe4 Qb4 Bc4 Nb6 b3 Nxc4 bxc4 Re8 Rd1 Qc5 Qh4 b6 Be3 Qc6 Bh6 Bh8 Rd8 Bb7 Rad1 Bg7 R8d7 Rf8 Bxg7 Kxg7 R1d4 Rae8 Qf6+ Kg8 h4 h5 Kh2 Rc8 Kg3 Rce8 Kf4 Bc8 Kg5',
    intro: "Black is completely tied up, so White's king simply walks up the board to help mate on h6.",
  },
];
