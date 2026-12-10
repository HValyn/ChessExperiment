import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { completedTrap, trapMove, TRAPS } from '../src/traps';

describe('trap lines', () => {
  it.each(TRAPS.map((t) => [t.name, t] as const))('%s is legal (and mates when it says so)', (_, t) => {
    const g = new Chess();
    for (const m of t.moves.split(' ')) expect(() => g.move(m), `${t.name}: ${m}`).not.toThrow();
    expect(g.isCheckmate()).toBe(!!t.mate);
    // the bot must play the last move of the line (the punishment)
    const lastMover = g.history().length % 2 === 1 ? 'white' : 'black';
    expect(lastMover).toBe(t.bot);
  });
});

describe('trapMove', () => {
  it('opens with a trap line move when the bot is White', () => {
    const t = trapMove([], 'white', () => 0)!;
    expect(['e4', 'd4']).toContain(t.san);
  });
  it('follows the line while the opponent cooperates', () => {
    expect(trapMove(['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6'], 'white')?.san).toBe('Nxe5');
    expect(trapMove(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], 'black', () => 0)?.san).toBe('Nd4');
  });
  it('gives up when the opponent leaves every line, or when it is not the bot\'s turn', () => {
    expect(trapMove(['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'Nf6'], 'white')).toBeNull();
    expect(trapMove(['e4'], 'white')).toBeNull();
    expect(trapMove(['a4'], 'black')).toBeNull();
  });
  it('recognises a completed trap', () => {
    expect(completedTrap('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'.split(' '))?.name).toBe("Scholar's mate");
    expect(completedTrap(['e4'])).toBeNull();
  });
});
