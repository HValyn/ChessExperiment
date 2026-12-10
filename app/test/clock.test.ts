import { describe, expect, it } from 'vitest';
import { GameClock, botThinkMs, formatClock, pgnClock } from '../src/clock';

const side = (min: number, inc = 0) => ({ baseMs: min * 60_000, incMs: inc * 1000 });

describe('GameClock', () => {
  it('runs only the side to move and adds increment on press', () => {
    const c = new GameClock({ white: side(3, 2), black: side(3, 2) });
    c.start('white', 0);
    expect(c.remaining('white', 10_000)).toBe(170_000);
    expect(c.remaining('black', 10_000)).toBe(180_000);
    c.press(10_000); // white moved after 10 s, gets +2 s
    expect(c.remaining('white', 25_000)).toBe(172_000);
    expect(c.remaining('black', 25_000)).toBe(165_000);
    expect(c.active).toBe('black');
  });

  it('supports different times per side (panic modes) and flags at zero', () => {
    const c = new GameClock({ white: side(0.5), black: side(3) });
    c.start('white', 0);
    expect(c.flagged(29_999)).toBeNull();
    expect(c.flagged(30_000)).toBe('white');
    expect(c.remaining('white', 99_999)).toBe(0);
  });

  it('stop freezes the time', () => {
    const c = new GameClock({ white: side(1), black: side(1) });
    c.start('white', 0);
    c.stop(5_000);
    expect(c.remaining('white', 50_000)).toBe(55_000);
    expect(c.flagged(999_999)).toBeNull();
  });
});

describe('formatting', () => {
  it('formats clocks', () => {
    expect(formatClock(299_000)).toBe('4:59');
    expect(formatClock(9_340)).toBe('0:09.3');
    expect(formatClock(3_720_000)).toBe('1:02:00');
    expect(pgnClock(178_400)).toBe('0:02:58.4');
    expect(pgnClock(5_000)).toBe('0:00:05.0');
  });
});

describe('botThinkMs', () => {
  it('is human-paced but never burns more than 1/25 of the remaining time', () => {
    expect(botThinkMs(null, () => 1)).toBe(1200);
    expect(botThinkMs(180_000, () => 1)).toBe(3000);
    expect(botThinkMs(10_000, () => 1)).toBe(400);
    expect(botThinkMs(1_000, () => 1)).toBe(150);
  });
});
