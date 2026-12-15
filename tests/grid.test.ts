/**
 * The scene's grid against the maths: real rounds of every mode, played by the engine, are replayed through
 * src/game/grid.ts, and every event must find on the board what it names. If the scene's copy of the board ever
 * drifted from the engine's, the player would see wins on the wrong symbols.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error the maths is plain JavaScript, shared with `npm run math`
import { makeRng, playRound } from '../math/engine.js';
import { DROP, Grid, LAMP, PLANT, WILD, nameOf, type Cell, type Drop, type Plant, type Pos } from '../src/game/grid';
import math from '../src/game/math.json';

type Event = { type: string; [key: string]: any };

function replay(events: Event[]) {
  const grid = new Grid();
  let won = 0;
  let bonusWon = 0;
  let inBonus = false;
  let held = false;
  for (const e of events) {
    switch (e.type) {
      case 'reveal':
        // In Hotbox the drops of one free spin are still there in the next (not those of the spin that started it).
        if (held) for (const [c, r] of grid.find(DROP)) expect(e.board[c][r]).toEqual(grid.cells[c][r]);
        grid.deal(e.board);
        held = grid.sticky;
        break;
      case 'feature':
        if (e.name === 'shatter') e.cells.forEach((p: Pos) => (expect(nameOf(grid.get(p))).toSatisfy((n: string) => n in math.pays), grid.set(p, WILD)));
        else if (e.name === 'jet') e.cells.forEach((p: Pos, i: number) => (expect(p[0]).toBe(e.col), grid.set(p, { s: DROP, v: e.values[i] })));
        else {
          e.cells.forEach((p: Pos, i: number) => (expect((grid.get(p) as Plant).prize).toBe(e.prizes[i]), grid.set(p, null)));
          won += Math.round(e.pay * 100);
        }
        break;
      case 'cascade': {
        for (const win of e.wins) {
          expect(win.cells.length).toBe(win.count);
          for (const p of win.cells) expect([win.symbol, WILD]).toContain(nameOf(grid.get(p)));
          // Every cell of the board holding the symbol is in the win: nothing that pays is left behind.
          expect(grid.find(win.symbol).length + grid.find(WILD).length).toBe(win.count);
          won += Math.round(win.pay * 100);
        }
        for (const p of e.scrapes) {
          const plant = grid.get(p) as Plant;
          expect(nameOf(plant)).toBe(PLANT);
          grid.set(p, { ...plant, layers: plant.layers - 1 });
        }
        for (const { cell, prize, pay } of e.cleaned) {
          const plant = grid.get(cell) as Plant;
          expect(plant).toMatchObject({ s: PLANT, prize, layers: 0 });
          won += Math.round((pay ?? prize) * 100);
        }
        if (inBonus && grid.sticky) expect(e.times).toBe(grid.dropSum() || 1);
        for (const win of e.wins) for (const p of win.cells) grid.set(p, null);
        for (const { cell } of e.cleaned) grid.set(cell, null);
        if (grid.sticky) for (const p of grid.find(DROP)) grid.set(p, { ...(grid.get(p) as Drop), v: (grid.get(p) as Drop).v + math.bonuses.hotbox.grow });
        break;
      }
      case 'refill':
        grid.refill(e.cols as Cell[][]);
        expect(grid.cells.flat().every((cell) => cell !== null)).toBe(true);
        break;
      case 'bubbles':
        expect(e.cells).toEqual(grid.find(DROP));
        expect(e.times).toBe(grid.dropSum());
        expect(Math.round(e.before * 100)).toBe(won);
        won = Math.round(e.after * 100);
        for (const p of e.cells) grid.set(p, null);
        break;
      case 'scatter':
        expect(e.count).toBe(grid.find(LAMP).length);
        won += Math.round(e.pay * 100);
        break;
      case 'bonus':
        inBonus = true;
        grid.sticky = !!math.bonuses[e.name as keyof typeof math.bonuses].sticky;
        bonusWon = won;
        break;
      case 'collect':
        expect(e.cells).toEqual(grid.find(DROP));
        expect(e.add).toBe(grid.dropSum());
        for (const p of e.cells) grid.set(p, null);
        break;
      case 'fuse':
        for (const { stays, goes, value } of e.pairs) {
          expect(nameOf(grid.get(stays))).toBe(DROP);
          expect((grid.get(stays) as Drop).v + (grid.get(goes) as Drop).v).toBe(value);
          grid.set(stays, { s: DROP, v: value });
          grid.set(goes, null);
        }
        break;
      case 'retrigger':
        expect(e.count).toBe(grid.find(LAMP).length);
        break;
      case 'bonusEnd':
        expect(Math.round(e.win * 100)).toBe(Math.min(won - bonusWon, math.maxWin * 100 - bonusWon));
        grid.sticky = false;
        inBonus = false;
        held = false;
        break;
      case 'end':
        expect(Math.round(e.win * 100)).toBe(Math.min(won, math.maxWin * 100));
        break;
    }
  }
}

describe('the scene\'s grid follows the maths', () => {
  for (const mode of math.modes.map((m) => m.name)) {
    it(`every event of ${mode} rounds finds what it names on the board`, () => {
      const rounds = mode === 'grow_room' || mode === 'hotbox' ? 150 : 3000;
      for (let i = 0; i < rounds; i++) replay(playRound(makeRng([i + 1, 2026, 12, 14]), mode).events);
    });
  }
});
