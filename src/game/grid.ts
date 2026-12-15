/**
 * The board as the round's events leave it, with nothing drawn: the same grid the maths engine keeps
 * (math/engine.js), moved by its events. The scene (board.ts) draws what this says; the tests play real rounds
 * of the engine through it and check that every event finds on it what it names.
 */
import math from './math.json';

export type Pos = [col: number, row: number];
export type Plant = { s: string; prize: number; layers: number };
export type Drop = { s: string; v: number };
/** A cell as the events write it: a plain symbol by its name, a drop with its value, a plant with its prize and layers. */
export type Cell = string | Drop | Plant;

export const [COLS, ROWS] = math.grid;
export const PLANT = math.pan.symbol;
export const DROP = math.bubble.symbol;
export const LAMP = math.scatter.symbol;
export const WILD = math.wild;

export const nameOf = (cell: Cell | null) => (cell === null ? null : typeof cell === 'string' ? cell : cell.s);

/** Where a cell ends up after a refill: `from` its old row, or `fresh` (its place among the column's new symbols). */
export type Move = { col: number; to: number } & ({ from: number } | { fresh: number; count: number });

export class Grid {
  cells: (Cell | null)[][] = Array.from({ length: COLS }, () => Array<Cell | null>(ROWS).fill(null));
  /** Hotbox: the drops stay where they land. */
  sticky = false;

  get(pos: Pos) {
    return this.cells[pos[0]][pos[1]];
  }

  set(pos: Pos, cell: Cell | null) {
    this.cells[pos[0]][pos[1]] = cell;
  }

  deal(board: Cell[][]) {
    this.cells = board.map((col) => [...col]);
  }

  /** What holds its place while the rest falls: plants, and in Hotbox the drops. */
  fixed(cell: Cell | null) {
    return cell !== null && (nameOf(cell) === PLANT || (this.sticky && nameOf(cell) === DROP));
  }

  find(name: string): Pos[] {
    const found: Pos[] = [];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (nameOf(this.cells[c][r]) === name) found.push([c, r]);
    return found;
  }

  dropSum() {
    return this.find(DROP).reduce((sum, pos) => sum + (this.get(pos) as Drop).v, 0);
  }

  /**
   * The engine's `collapse`: in every column, what is not fixed falls to the lowest free rows, in order, and the
   * new symbols fill the rest from the lowest up. Returns how every cell that moves or comes in gets there.
   */
  refill(cols: Cell[][]): Move[] {
    const moves: Move[] = [];
    for (let c = 0; c < COLS; c++) {
      const col = this.cells[c];
      const free: number[] = [];
      for (let r = ROWS - 1; r >= 0; r--) if (!this.fixed(col[r])) free.push(r);
      const kept = free.filter((r) => col[r] !== null);
      const keptCells = kept.map((r) => col[r]);
      const fresh = cols[c];
      if (fresh.length !== free.length - kept.length) throw new Error(`Column ${c}: ${fresh.length} new symbols for ${free.length - kept.length} gaps`);
      free.forEach((r, i) => {
        if (i < kept.length) {
          col[r] = keptCells[i];
          if (kept[i] !== r) moves.push({ col: c, to: r, from: kept[i] });
        } else {
          col[r] = fresh[i - kept.length];
          moves.push({ col: c, to: r, fresh: i - kept.length, count: fresh.length });
        }
      });
    }
    return moves;
  }
}
