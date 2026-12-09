// Sample data in the shape the Chess.com public API returns (trimmed to the fields we use).
import type { ChessComGame } from '../src/pgn';

export const SAMPLE_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.11.03"]
[Round "-"]
[White "TestUser"]
[Black "Opponent1"]
[Result "1-0"]
[WhiteElo "812"]
[BlackElo "790"]
[TimeControl "600"]
[Termination "TestUser won by checkmate"]
[Link "https://www.chess.com/game/live/111"]

1. e4 {[%clk 0:09:58.1]} 1... e5 {[%clk 0:09:57.3]} 2. Bc4 {[%clk 0:09:50]} 2... Nc6 {[%clk 0:09:41.9]} 3. Qh5 {[%clk 0:09:45.2]} 3... Nf6 {[%clk 0:09:30]} 4. Qxf7# {[%clk 0:09:40.7]} 1-0
`;

export function game(over: Partial<ChessComGame> & { id: number; month?: string }): ChessComGame {
  const { id, month = '2026/11', ...rest } = over;
  const [y, m] = month.split('/').map(Number);
  return {
    url: `https://www.chess.com/game/live/${id}`,
    pgn: SAMPLE_PGN,
    time_control: '600',
    time_class: 'rapid',
    end_time: Date.UTC(y, m - 1, 10) / 1000,
    rated: true,
    rules: 'chess',
    white: { username: 'TestUser', rating: 812, result: 'win' },
    black: { username: 'Opponent1', rating: 790, result: 'checkmated' },
    ...rest,
  };
}
