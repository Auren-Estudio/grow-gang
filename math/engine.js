// One round, from the first deal to the last free spin of its bonus, as a book: the events the front end
// replays and what the round pays. Every random draw comes from the `rng` passed in, so the same seed always
// plays the same round.
//
// The board is columns of rows, row 0 at the top. A cell is { s } (the symbol), plus `v` for a bubble's
// value, and `prize` and `layers` for a pan. In the events a plain symbol is written as its name alone.
//
// A round's events, in order:
//   reveal                 the board as it lands (a free spin's too, its held bubbles included)
//   feature                the random feature, if any (base game only)
//   cascade, refill        each cascade step that pays, and what falls into the gaps after it. A pan washed
//                          clean is in `cleaned`: { cell, prize }, and in a bonus `pay` too, its prize
//                          multiplied by the step's `times`
//   bubbles                the base game's bubbles bursting, if the spin paid
//   scatter                the bottles' prize and the bonus they start, with 4 or more
//   bonus                  the bonus starts: its name, free spins and the multiplier it starts at
//   freespin … collect     each free spin: its board and cascades as above (each step's `times`), then
//                          the bubbles left going into the multiplier (Soak Time)
//   freespin … fuse        Overflow: the bubbles stay on the board, and at the end of the free spin the
//                          ones touching join in pairs (`pairs`: { stays, goes, value })
//   retrigger              more free spins
//   bonusEnd               what the bonus paid
//
// A round bought (the buy modes) has no base game: it starts at `bonus`.
//   end                    what the round paid

import { RULES } from './rules.js';

// ---------------------------------------------------------------------------------------------------------
// Random draws.

/** A small, fast generator (sfc32) seeded with four 32-bit words: returns floats in [0, 1). */
export function makeRng(seed) {
  let [a, b, c, d] = seed.map((x) => x >>> 0);
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const r = (t + d) | 0;
    c = (c + r) | 0;
    return (r >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next();
  return next;
}

/** A table of { name: weight } ready for drawing. */
function table(weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  return { entries, total: entries.reduce((sum, [, w]) => sum + w, 0) };
}

function draw(rng, { entries, total }) {
  let at = rng() * total;
  for (const [name, w] of entries) {
    at -= w;
    if (at < 0) return name;
  }
  return entries[entries.length - 1][0];
}

/** A whole number from a to b, both included. */
const between = (rng, [a, b]) => a + Math.floor(rng() * (b - a + 1));

/** `n` different items of a list, each equally likely (a partial Fisher–Yates shuffle). */
function some(rng, list, n) {
  const items = [...list];
  const count = Math.min(n, items.length);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng() * (items.length - i));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, count);
}

const beside = ([a, b], [c, d]) => Math.abs(a - c) + Math.abs(b - d) === 1;

// ---------------------------------------------------------------------------------------------------------
// The engine for a set of rules (the game's own by default; the tuning tries others).

export function makeEngine(R = RULES) {
  const PAYING = Object.keys(R.pays);
  const PAN = R.pan.symbol;
  const BUBBLE = R.bubble.symbol;
  const BOTTLE = R.scatter.symbol;
  const WILD = R.wild;
  const [COLS, ROWS] = R.grid;

  const PAN_PRIZES = table(R.pan.prizes);
  const BUBBLE_VALUES = table(R.bubble.values);
  const JET_VALUES = table(R.features.jet.values ?? R.bubble.values);
  const HOT_PICK = table(Object.fromEntries(PAYING.map((name) => [name, R.weights[name] ?? 0])));

  const isPlain = (cell) => cell && PAYING.includes(cell.s);
  /** Money in hundredths of a bet, so that sums of prizes stay exact. */
  const cents = (x) => Math.round(x * 100);
  const CAP = cents(R.maxWin);

  /** How a cell is written in the events. */
  function pub(cell) {
    if (!cell) return null;
    if (cell.s === BUBBLE) return { s: cell.s, v: cell.v };
    if (cell.s === PAN) return { s: cell.s, prize: cell.prize, layers: cell.layers };
    return cell.s;
  }
  const snapshot = (board) => board.map((col) => col.map(pub));

  function cellsOf(board, test) {
    const found = [];
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (board[c][r] && test(board[c][r])) found.push([c, r]);
    return found;
  }

  /** The kinds that pay on this board, in the order they are paid (first seen, column by column). */
  function paying(board) {
    const counts = {};
    const firstSeen = {};
    let wilds = 0;
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < ROWS; r++) {
        const cell = board[c][r];
        if (cell && cell.s === WILD) wilds++;
        if (!isPlain(cell)) continue;
        counts[cell.s] = (counts[cell.s] ?? 0) + 1;
        firstSeen[cell.s] ??= c * ROWS + r;
      }
    return Object.keys(counts)
      .filter((name) => counts[name] + wilds >= R.minWin)
      .sort((a, b) => firstSeen[a] - firstSeen[b]);
  }

  /**
   * A spin in play: how it deals (the weights, the bubbles' values, who is hot) and whether its bubbles stick
   * (a free spin of a bonus).
   */
  function makeSpin(rng, { weights, bubbles, pans = null, hot = null, times = 0, sticky = false, grow = 0 }) {
    const values = table(bubbles);
    // A bonus may deal its pans with prizes of its own (`pans`).
    const prizes = pans ? table(pans) : PAN_PRIZES;
    // `times`: in a bonus, the multiplier the bubbles have built up so far (0 in the base game). `sticky`: the
    // bubbles stay where they land (Overflow), and that is the multiplier.
    const spin = { rng, bonus: times > 0 || sticky, times, sticky, grow };
    /** The deal table, with `boost` (the hot symbol) likelier. */
    spin.deal = (boost) => table(Object.fromEntries(Object.entries(weights).map(([name, weight]) => [name, name === boost ? weight * R.hot.boost : weight])));
    spin.table = spin.deal(hot);
    spin.cell = (s) => {
      if (s === BUBBLE) return { s, v: Number(draw(rng, values)) };
      if (s === PAN) return { s, prize: Number(draw(rng, prizes)), layers: R.pan.layers };
      return { s };
    };
    spin.draw = () => spin.cell(draw(rng, spin.table));
    return spin;
  }

  /** What stays put while the rest falls: pans, and in Overflow the bubbles. */
  const fixed = (cell, sticky) => cell && (cell.s === PAN || (sticky && cell.s === BUBBLE));

  /**
   * Everything above an empty cell falls; what is fixed holds its place and what is above it falls past it. New
   * symbols fill the top, dealt from the lowest empty row up. Returns what was dealt, per column, in that order.
   */
  function collapse(spin, board) {
    const dealt = [];
    for (let c = 0; c < COLS; c++) {
      const col = board[c];
      const free = [];
      for (let r = ROWS - 1; r >= 0; r--) if (!fixed(col[r], spin.sticky)) free.push(r);
      const kept = free.map((r) => col[r]).filter(Boolean);
      const fresh = [];
      free.forEach((r, i) => {
        if (i < kept.length) col[r] = kept[i];
        else {
          col[r] = spin.draw();
          fresh.push(pub(col[r]));
        }
      });
      dealt.push(fresh);
    }
    return dealt;
  }

  /**
   * Pays, scrapes, washes and refills until nothing pays. In a bonus every combination is multiplied by the
   * bonus multiplier: what the bubbles have built up so far plus the bubbles on the board. Returns what it
   * paid in cents: { lines, pans }.
   */
  function cascades(spin, board, events, stats) {
    const paid = { lines: 0, pans: 0 };
    for (;;) {
      const kinds = paying(board);
      if (!kinds.length) break;
      stats.cascades++;
      const wilds = cellsOf(board, (cell) => cell.s === WILD);
      const held = spin.bonus ? cellsOf(board, (cell) => cell.s === BUBBLE) : [];
      const times = spin.bonus ? spin.times + held.reduce((sum, [c, r]) => sum + board[c][r].v, 0) || 1 : 1;
      const pans = () => cellsOf(board, (cell) => cell.s === PAN);

      const wins = [];
      const scraped = new Set();
      const scrapes = [];
      const gone = new Set();
      for (const kind of kinds) {
        const cells = [...cellsOf(board, (cell) => cell.s === kind), ...wilds];
        const count = cells.length;
        let tier = -1;
        R.payFrom.forEach((from, i) => count >= from && (tier = i));
        const pay = cents(R.pays[kind][tier]) * times;
        paid.lines += pay;
        wins.push({ symbol: kind, count, cells, pay: pay / 100 });
        for (const [c, r] of cells) gone.add(c * ROWS + r);
        // Each pan touching this combination loses a layer, once per cascade step.
        for (const [pc, pr] of pans()) {
          const key = pc * ROWS + pr;
          if (scraped.has(key)) continue;
          if (cells.some((cell) => beside(cell, [pc, pr]))) {
            scraped.add(key);
            board[pc][pr].layers--;
            scrapes.push([pc, pr]);
          }
        }
      }

      // The pans scraped clean pay and go.
      const cleaned = [];
      for (const [c, r] of pans()) {
        const pan = board[c][r];
        if (pan.layers > 0) continue;
        // In a bonus the pan's prize is multiplied like any other (docs/gdd.md, 8 and 9).
        const pay = cents(pan.prize) * times;
        paid.pans += pay;
        cleaned.push(spin.bonus ? { cell: [c, r], prize: pan.prize, pay: pay / 100 } : { cell: [c, r], prize: pan.prize });
        board[c][r] = null;
      }

      // Overflow: the bubbles held grow by 1 after every step that pays.
      if (spin.sticky) for (const [c, r] of held) board[c][r].v += spin.grow;

      // What paid leaves (wilds once).
      for (const key of gone) board[Math.floor(key / ROWS)][key % ROWS] = null;

      const step = { type: 'cascade', wins, scrapes, cleaned };
      if (spin.bonus) step.times = times;
      events.push(step);
      events.push({ type: 'refill', cols: collapse(spin, board) });
    }
    return paid;
  }

  // -------------------------------------------------------------------------------------------------------
  // The base game's spin.

  function baseSpin(rng, events, stats, mode) {
    // The feature is rolled first: the tap only comes on in a spin that pays (below).
    const { shatter, jet, gloves } = R.features;
    const roll = rng();
    let feature = null;
    if (roll < shatter.chance) feature = 'shatter';
    else if (roll < shatter.chance + jet.chance) feature = 'jet';
    else if (roll < shatter.chance + jet.chance + gloves.chance) feature = 'gloves';

    const hot = rng() < R.hot.chance ? draw(rng, HOT_PICK) : null;
    const weights = { ...R.weights, [BOTTLE]: R.weights[BOTTLE] * (mode.bottles ?? 1) };
    const spin = makeSpin(rng, { weights, bubbles: R.bubble.values, hot });
    let board;
    let jetted = null;
    for (let tries = 0; ; tries++) {
      board = [];
      for (let c = 0; c < COLS; c++) {
        board.push([]);
        for (let r = 0; r < ROWS; r++) board[c].push(spin.draw());
      }
      if (feature !== 'jet') break;
      // "Grifo a tope": a jet down one column turns some of its paying symbols into bubbles. It only comes in
      // a spin whose board pays once the bubbles are in, so that they always have something to multiply: the
      // board is dealt again until it does.
      const reveal = snapshot(board);
      const col = between(rng, [0, COLS - 1]);
      const cells = some(rng, cellsOf(board, isPlain).filter(([c]) => c === col), between(rng, jet.bubbles));
      const values = cells.map(([c, r]) => (board[c][r] = { s: BUBBLE, v: Number(draw(rng, JET_VALUES)) }).v);
      jetted = { reveal, event: { type: 'feature', name: 'jet', col, cells, values } };
      if (paying(board).length || tries >= 1000) break;
    }
    events.push({ type: 'reveal', hot, board: jetted ? jetted.reveal : snapshot(board) });
    spin.table = spin.deal(null);

    const pans = () => cellsOf(board, (cell) => cell.s === PAN);
    if (feature === 'gloves' && !pans().length) feature = null;
    stats.feature = feature;

    let won = 0;
    if (feature === 'shatter') {
      const cells = some(rng, cellsOf(board, isPlain), between(rng, shatter.wilds));
      for (const [c, r] of cells) board[c][r] = { s: WILD };
      events.push({ type: 'feature', name: 'shatter', cells });
    } else if (feature === 'jet') {
      events.push(jetted.event);
    } else if (feature === 'gloves') {
      const cells = pans();
      const prizes = cells.map(([c, r]) => board[c][r].prize);
      for (const [c, r] of cells) board[c][r] = null;
      const pay = cents(prizes.reduce((a, b) => a + b, 0));
      won += pay;
      stats.pans += pay;
      events.push({ type: 'feature', name: 'gloves', cells, prizes, pay: pay / 100 });
      events.push({ type: 'refill', cols: collapse(spin, board) });
    }

    const paid = cascades(spin, board, events, stats);
    won += paid.lines + paid.pans;
    stats.lines += paid.lines;
    stats.pans += paid.pans;

    // The bubbles burst if the spin paid: together they multiply it by the sum of their values.
    let total = won;
    const bubbles = cellsOf(board, (cell) => cell.s === BUBBLE);
    if (won > 0 && bubbles.length) {
      const times = bubbles.reduce((sum, [c, r]) => sum + board[c][r].v, 0);
      total = won * times;
      stats.bubbles += total - won;
      events.push({ type: 'bubbles', cells: bubbles, times, before: won / 100, after: total / 100 });
    }

    // The bottles left on the board when it is over.
    const bottles = cellsOf(board, (cell) => cell.s === BOTTLE).length;
    stats.bottles = bottles;
    const count = Math.min(bottles, 6);
    // Which bonus they start: by how many there are, or the mode's only one.
    const at = Object.keys(R.scatter.starts).map(Number).filter((n) => n <= bottles);
    const bonus = at.length ? (mode.only ?? R.scatter.starts[Math.max(...at)]) : null;
    const scatterPay = cents(R.scatter.pays[count] ?? 0);
    if (scatterPay || bonus) {
      total += scatterPay;
      stats.scatter += scatterPay;
      events.push({ type: 'scatter', count: bottles, pay: scatterPay / 100, bonus });
    }
    return { total, bonus };
  }

  // -------------------------------------------------------------------------------------------------------
  // The bonuses, Soak Time (En Remojo) and Overflow (Desbordamiento): free spins where the bubbles stick.

  /**
   * Soak Time: the bonus multiplier starts at 1 and every bubble that lands adds its value to it for good: the
   * bubbles of a free spin count in its own prizes and, when it is over, go into the multiplier and leave the
   * board, so that their cells come free.
   *
   * Overflow (`sticky`): the bubbles stay where they land for the whole bonus, and the multiplier of every
   * prize is the sum of the bubbles on the board. Each grows by `grow` after every cascade step that pays, and
   * at the end of a free spin the ones touching join, a pair at a time, until no two touch: the first pair
   * found (columns left to right, rows top to bottom), the bigger staying (the first on a tie), worth the two
   * together. Joining by the sum keeps the multiplier and frees a cell. The first free spin lands with `seed`
   * bubbles already on the board.
   */
  function freeSpins(name, rng, events, stats, room) {
    const B = R.bonuses[name];
    let left = B.spins;
    let played = 0;
    let won = 0;
    let times = B.sticky ? 0 : 1;
    let held = null;
    events.push({ type: 'bonus', name, spins: left, times });
    stats.bonus = name;
    while (left > 0 && won < room) {
      left--;
      played++;
      events.push({ type: 'freespin', played, left, times });
      const spin = makeSpin(rng, { weights: B.weights, bubbles: B.bubbles, pans: B.pans, times, sticky: !!B.sticky, grow: B.grow ?? 0 });
      const board = [];
      for (let c = 0; c < COLS; c++) {
        board.push([]);
        for (let r = 0; r < ROWS; r++) board[c].push(held?.[c][r]?.s === BUBBLE ? held[c][r] : spin.draw());
      }
      if (B.sticky && played === 1 && B.seed) {
        const free = cellsOf(board, (cell) => cell.s !== BUBBLE && cell.s !== BOTTLE);
        for (const [c, r] of some(rng, free, Number(draw(rng, table(B.seed))))) board[c][r] = spin.cell(BUBBLE);
      }
      events.push({ type: 'reveal', hot: null, board: snapshot(board) });

      const paid = cascades(spin, board, events, stats);
      won += paid.lines + paid.pans;
      stats.bonusLines += paid.lines;
      stats.bonusPans += paid.pans;

      if (B.sticky) {
        const pairs = [];
        for (;;) {
          const bubbles = cellsOf(board, (cell) => cell.s === BUBBLE);
          let pair = null;
          for (let i = 0; i < bubbles.length && !pair; i++)
            for (let j = i + 1; j < bubbles.length && !pair; j++) if (beside(bubbles[i], bubbles[j])) pair = [bubbles[i], bubbles[j]];
          if (!pair) break;
          const [a, b] = pair.map(([c, r]) => board[c][r]);
          const [stays, goes] = a.v >= b.v ? pair : [pair[1], pair[0]];
          const value = a.v + b.v;
          board[stays[0]][stays[1]].v = value;
          board[goes[0]][goes[1]] = null;
          pairs.push({ stays, goes, value });
        }
        if (pairs.length) events.push({ type: 'fuse', pairs });
        held = board;
        stats.bonusTimes = cellsOf(board, (cell) => cell.s === BUBBLE).reduce((sum, [c, r]) => sum + board[c][r].v, 0);
      } else {
        // The bubbles left on the board go into the multiplier.
        const bubbles = cellsOf(board, (cell) => cell.s === BUBBLE);
        if (bubbles.length) {
          const add = bubbles.reduce((sum, [c, r]) => sum + board[c][r].v, 0);
          times += add;
          events.push({ type: 'collect', cells: bubbles, add, times });
        }
        stats.bonusTimes = times;
      }

      // Bottles again: more free spins.
      const bottles = cellsOf(board, (cell) => cell.s === BOTTLE).length;
      if (bottles >= B.retrigger.count) {
        left += B.retrigger.spins;
        stats.retriggers++;
        events.push({ type: 'retrigger', count: bottles, spins: B.retrigger.spins, left });
      }
    }
    stats.bonusSpins += played;
    events.push({ type: 'bonusEnd', name, spins: played, times: stats.bonusTimes, win: Math.min(won, room) / 100 });
    return won;
  }

  /**
   * Plays one round in a bet mode (RULES.modes; the base game by default). Returns { events,
   * payoutMultiplier } (the book; the payout in hundredths of the base bet, whatever the mode costs) and
   * `stats`, what the simulation adds up (in cents).
   *
   * `bonusRng`: the draws of the bonus, when they are to come from a stream of their own (the books pair a
   * spin that starts a bonus with a bonus played apart: books.js). By default the round's own. With `null`
   * the bonus is not played: the round ends where it would start (library.js files the spin alone).
   */
  function playRound(rng, modeName = 'base', bonusRng = rng) {
    const mode = R.modes[modeName];
    if (!mode) throw new Error(`No bet mode ${modeName}`);
    const events = [];
    const stats = {
      lines: 0, pans: 0, bubbles: 0, scatter: 0, feature: null, cascades: 0, bottles: 0, capped: false,
      // `trigger`: the bonus the bottles started (or the one bought); `bonus`: the one played.
      trigger: null, bonus: null, bonusWin: 0, bonusLines: 0, bonusPans: 0, bonusSpins: 0, retriggers: 0,
    };
    let total = 0;
    let bonus = mode.buy ?? null;
    if (!mode.buy) ({ total, bonus } = baseSpin(rng, events, stats, mode));
    stats.trigger = bonus;
    if (bonus && bonusRng && total < CAP) {
      const won = freeSpins(bonus, bonusRng, events, stats, CAP - total);
      stats.bonusWin = won;
      total += won;
    }
    if (total > CAP) {
      total = CAP;
      stats.capped = true;
    }
    events.push({ type: 'end', win: total / 100 });
    return { events, payoutMultiplier: total, stats };
  }

  return playRound;
}

/** The game's own engine. */
export const playRound = makeEngine();
