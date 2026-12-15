// The numbers the engine plays by. Everything that decides what a round pays is here and nowhere else.
//
// Units: prizes are in base bets (1 = what the spin cost). Weights are relative: only their ratios matter.
// Values marked TUNE are starting points taken from frontend/config.js and docs/gdd.md, to be set by the
// simulation; the rest is the design document's.

/** How Soak Time's free spins deal (Overflow changes some: below). */
const BONUS_WEIGHTS = {
  papers: 10, lighter: 10, leaf: 10, filter: 10,
  watering_can: 6, grinder: 6, jar: 5, golden_bud: 4, purple_bud: 4,
  smoke: 1.724, seedling: 0.27, fertilizer: 1,
};
/** What a soap bottle of Soak Time adds to the multiplier: mostly little, now and then a lot. */
const BONUS_BUBBLES = { 1: 34, 2: 28, 3: 16, 5: 10, 10: 6, 25: 3.5, 50: 2, 100: 1 };
/**
 * The prize a pan of the free spins shows. The same values as in the base game, the big ones likelier: in a
 * bonus the pan is multiplied like any other prize, and it is the way to the maximum win.
 */
const BONUS_PANS = { 10: 30, 15: 20, 20: 15, 25: 10, 30: 7, 40: 5, 50: 5, 75: 3, 100: 3, 200: 2 };

export const RULES = {
  grid: [6, 5],
  /** Pays anywhere: this many of a kind, wilds included. */
  minWin: 8,

  /**
   * How often each symbol is dealt, in the first deal and in every refill. Wilds are not here: they only come
   * from the falling plate (docs/gdd.md, 7). TUNE.
   */
  weights: {
    papers: 10, lighter: 10, leaf: 10, filter: 10,
    watering_can: 6, grinder: 6, jar: 5, golden_bud: 4, purple_bud: 4,
    smoke: 0.085, seedling: 0.27, fertilizer: 1.1838,
  },
  /** Sometimes a spin has a favourite paying symbol: it is this much likelier in that spin's first deal only. TUNE. */
  hot: { chance: 0.12, boost: 2 },

  /** A combination of `payFrom[i]` symbols or more pays the i-th figure of its symbol, in bets. */
  payFrom: [8, 10, 12],
  pays: {
    golden_bud: [10, 25, 50], purple_bud: [2.5, 10, 25],
    jar: [2, 5, 15], grinder: [1.5, 2, 12], watering_can: [1, 1.5, 10],
    papers: [0.8, 1.2, 8], lighter: [0.5, 1, 5], leaf: [0.4, 0.9, 4], filter: [0.25, 0.75, 2],
  },
  /** No round pays more than this many bets. */
  maxWin: 25000,
  /**
   * How rarely a round of each mode pays the maximum: 1 in this many. No round reaches it by plain chance
   * among the books drawn, so books.js plays `maxWinBooks` rounds that do and weighs them to these odds (Stake
   * wants the advertised maximum in the books). 1 in 20 million spins is ~0.13 % of the base game's RTP. TUNE.
   */
  maxWinOdds: { base: 20_000_000, ante: 10_000_000, super_ante: 5_000_000, grow_room: 50_000, hotbox: 10_000 },
  maxWinBooks: 20,

  /**
   * The greasy pan: it stays put through the cascades, every winning combination touching it scrapes one layer
   * off (one per cascade step), and clean it pays the prize it showed from the moment it landed. Whatever is
   * left of it goes at the end of the spin: Engine games are stateless, nothing passes to the next spin.
   * Two layers, not the design document's three: with nothing carried over, a pan of three was almost never
   * finished (1 in ~700 spins against 1 in ~180), so it has fewer layers and smaller prizes. Prize odds TUNE.
   */
  pan: { symbol: 'seedling', layers: 2, prizes: { 10: 36, 15: 26, 20: 16, 25: 9, 30: 6, 40: 4, 50: 2.5, 75: 1, 100: 0.5, 200: 0.15 } },

  /** Bubbles: what each is worth and how likely, drawn when it lands. TUNE odds. */
  bubble: { symbol: 'smoke', values: { 2: 40, 3: 25, 4: 12, 5: 8, 6: 5, 8: 4, 10: 3, 12: 1.5, 15: 1, 20: 0.6, 25: 0.3, 50: 0.08, 100: 0.02 } },

  /**
   * The random features, rolled once a spin after the first deal: the chance of each (gloves only counts when
   * a pan is on the board). TUNE.
   */
  features: {
    /** "Se me ha caído": a plate breaks into wilds on that many paying symbols. */
    shatter: { chance: 1 / 60, wilds: [3, 4] },
    /** "Grifo a tope": a jet down one column turns that many of its paying symbols into bubbles; only in a spin that pays. Its bubbles are small: they always multiply something. */
    jet: { chance: 1 / 120, bubbles: [2, 3], values: { 2: 60, 3: 30, 4: 10 } },
    /** "Guantes puestos": every pan on the board comes clean at once and pays. Rolled every spin, so it comes far less often than this. */
    gloves: { chance: 0.0034 },
  },
  wild: 'wild',


  /**
   * The bottle: scatter. With 4 or more on the board when the spin is over it pays (`pays`, by how many) and
   * starts a bonus: `starts` gives which, by how many (the most it names counts for more). No draw (since
   * 7 Dec 2026). TUNE.
   */
  scatter: {
    symbol: 'fertilizer',
    pays: { 4: 3, 5: 5, 6: 100 },
    starts: { 4: 'grow_room', 5: 'hotbox' },
  },

  /**
   * The two bonuses (docs/gdd.md 8, since 7 Dec 2026), one rule each: free spins with a multiplier that only
   * goes up. It starts at 1 and every bubble that lands adds its value to it, for that spin's prizes and every
   * one after; then the bubble leaves the board (Soak Time). Overflow keeps its bubbles on the board (below).
   * `retrigger.count` bottles give `retrigger.spins` more. No random features, nobody hot. TUNE.
   */
  bonuses: {
    grow_room: {
      spins: 10,
      retrigger: { count: 3, spins: 5 },
      weights: BONUS_WEIGHTS,
      bubbles: BONUS_BUBBLES,
      pans: BONUS_PANS,
    },
    /**
     * Overflow (since 7 Dec 2026, by the second rule): the bubbles stick where they land, grow by `grow` after
     * every cascade step that pays and, at the end of each free spin, the ones touching join, worth their sum.
     * Every prize is multiplied by the sum of the bubbles on the board. It starts with `seed` bubbles already
     * on it. `seed`, `weights` and `bubbles` TUNE.
     */
    hotbox: {
      spins: 10,
      retrigger: { count: 3, spins: 5 },
      sticky: true,
      grow: 1,
      seed: { 2: 60, 3: 40 },
      weights: { ...BONUS_WEIGHTS, papers: 16.23, lighter: 16.23, leaf: 16.23, filter: 16.23, smoke: 0.9, seedling: 0.5 },
      bubbles: { 2: 40, 3: 26, 5: 15, 10: 9, 25: 5, 50: 3, 100: 2, 250: 1 },
      pans: BONUS_PANS,
    },
  },

  /**
   * The bet modes, each a mode of Stake Engine with its own books (docs/gdd.md 10). `cost` in bets; `bottles`
   * multiplies the bottle's weight in the base game's deal; `only` is the one bonus any 4 bottles or more
   * start; `buy` skips the base game and plays that bonus. Costs and `bottles` TUNE.
   */
  modes: {
    base: { cost: 1 },
    ante: { cost: 1.5, bottles: 1.2744 },
    super_ante: { cost: 2, only: 'hotbox', bottles: 1.1292 },
    grow_room: { cost: 100, buy: 'grow_room' },
    hotbox: { cost: 300, buy: 'hotbox' },
  },
};

/** The symbols that make prizes by themselves. */
export const PAYING = Object.keys(RULES.pays);
