// Writes the files Stake Engine takes for the maths of a game (stake-engine.com/docs/math/math-file-format):
//
//   index.json                 the modes: name, cost, and each mode's two files
//   books_<mode>.jsonl.zst     one round per line, { id, events, payoutMultiplier }, zstd-compressed
//   lookUpTable_<mode>_0.csv   one row per round, in the same order: id, weight, payoutMultiplier
//
//   node books.js [size] [out folder] [modes, comma separated]
//
// Defaults: size 1 (450,000 rounds for a mode with a base game, 200,000 for a bonus bought; 0.1 writes a
// tenth of that), ./publish, every mode in RULES.modes. Run library.js first: the books are dealt from it.
//
// HOW THE BOOKS ARE DEALT. Rounds drawn by plain chance would be nearly all small: a few hundred thousand of
// them hold a handful of big bonuses and none of the biggest, and what the mode returns would hang on that
// handful. So the books are dealt by kind of result instead. library.js has played each part of the game a
// great many times and filed every result by what it pays (its bands): the books take a fair number of rounds
// from every band, far more of the rare ones than chance would give, and each round weighs what its band is
// worth, shared among the rounds taken from it:
//
//   weight of a round = how often the game gives its band / the rounds of the band in the books
//
// So every result comes as often as the game deals it (the maximum win too: nothing is forced, every round is
// one the engine played by its rules), and the mode's RTP is the game's own, known to a few hundredths.
//
// A round with a bonus is two parts, drawn apart: the spin that starts it and the bonus. Each spin that starts
// a bonus (from the mode's spins) is paired with a bonus of the bonus's own bands; the round weighs how often
// such a spin comes, times its bonus's band, shared as above. The round is played once more with both seeds to
// write it, so what it pays is whatever the engine says (the maximum win caps the two together).
//
// THE RTP. The weights above give the game's own RTP, which the rules are tuned to be TARGET within a tenth of
// a point or so. The rounds that pay nothing then weigh a touch more or less, so that it is TARGET exactly.
//
// Payouts are in hundredths of the base bet, as Stake wants them (100 is 1x), whatever the mode costs: its
// RTP is what it pays over its cost.

import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { createZstdCompress } from 'node:zlib';
import { once } from 'node:events';
import { join } from 'node:path';
import { playRound } from './engine.js';
import { RULES } from './rules.js';
import { EDGES, bandOf, partRng, readPart } from './library.js';

/** The RTP every mode is weighed to: Stake takes 96.0 % to 96.7 %. */
export const TARGET = 0.9665;
/** How many rounds a mode's books hold at size 1: spins that start no bonus, rounds with a bonus, bonuses bought. */
const ROUNDS = { plain: 300_000, bonus: 150_000, buy: 200_000 };
/** No band has fewer rounds than this in the books, while the library has them. */
const FLOOR = 200;
/** What all the weights of a mode add up to (a uint64 holds it with room to spare). */
const WHOLE = 1e15;

/**
 * How many rounds each band gets out of `total`: by the square root of how often it comes, so that the common
 * bands have the most and the rare ones far more than their share. Never under FLOOR nor over what there is.
 */
function allot(odds, have, total) {
  const count = odds.map(() => 0);
  const open = new Set(odds.map((p, k) => (p > 0 && have[k] > 0 ? k : -1)).filter((k) => k >= 0));
  let left = total;
  for (let again = true; again && open.size; ) {
    again = false;
    const roots = [...open].reduce((sum, k) => sum + Math.sqrt(odds[k]), 0);
    for (const k of [...open]) {
      const want = Math.max(FLOOR, Math.round((left * Math.sqrt(odds[k])) / roots));
      if (want >= have[k]) {
        count[k] = have[k];
        left -= have[k];
        open.delete(k);
        again = true;
      } else count[k] = want;
    }
  }
  return count;
}

/** Deals the next `n` of a list, going round it: `cursor` is where the last deal stopped. */
function take(list, n, cursor) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[(cursor.at + i) % list.length]);
  cursor.at = (cursor.at + n) % list.length;
  return out;
}

/** Where the deal of each band of each bonus stopped, so that two modes do not get the same bonuses. */
const cursors = {};
const cursorOf = (name, k) => ((cursors[name] ??= [])[k] ??= { at: 0 });

function need(part) {
  const data = readPart(part);
  if (!data) throw new Error(`No library for ${part} with these rules: run "node library.js" first.`);
  return data;
}

/**
 * The rounds of a bonus for `total` books: [{ id, odds, band }], `odds` being how likely that round is among
 * the bonuses (its band's odds shared among the band's rounds).
 */
function dealBonus(name, total) {
  const lib = need(`bonus_${name}`);
  const odds = lib.bands.n.map((n) => n / lib.rounds);
  const count = allot(odds, lib.bands.kept.map((kept) => kept.length), total);
  const rounds = [];
  count.forEach((n, k) => {
    for (const id of take(lib.bands.kept[k], n, cursorOf(name, k))) rounds.push({ id, odds: odds[k] / n, band: k });
  });
  return { lib, rounds, count };
}

/** The books of a mode: [{ spin, bonus, name, odds, band }]. */
function deal(mode, size) {
  const M = RULES.modes[mode];
  if (M.buy) {
    const { lib, rounds, count } = dealBonus(M.buy, Math.round(ROUNDS.buy * size));
    return { books: rounds.map((r) => ({ bonus: r.id, name: M.buy, odds: r.odds, band: r.band })), notes: { [M.buy]: { lib, count } } };
  }
  const part = `spins_${mode}`;
  const lib = need(part);
  const odds = lib.bands.n.map((n) => n / lib.rounds);
  const count = allot(odds, lib.bands.kept.map((kept) => kept.length), Math.round(ROUNDS.plain * size));
  const books = [];
  count.forEach((n, k) => {
    for (const id of lib.bands.kept[k].slice(0, n)) books.push({ spin: id, odds: odds[k] / n, band: k });
  });
  // The rounds with a bonus, shared among the bonuses by the square root of what each brings to the RTP.
  const names = Object.keys(lib.starts);
  const worth = names.map((name) => {
    const b = need(`bonus_${name}`);
    return Math.sqrt((lib.starts[name].n / lib.rounds) * (b.sum / b.rounds));
  });
  const notes = { spins: { lib, count } };
  names.forEach((name, i) => {
    const start = lib.starts[name];
    const dealt = dealBonus(name, Math.round((ROUNDS.bonus * size * worth[i]) / worth.reduce((a, b) => a + b, 0)));
    dealt.rounds.forEach((r, j) => books.push({ spin: start.kept[j % start.kept.length], bonus: r.id, name, odds: (start.n / lib.rounds) * r.odds, band: r.band }));
    notes[name] = dealt;
  });
  return { books, notes };
}

async function writeMode(mode, size, out) {
  const cost = RULES.modes[mode].cost;
  const started = Date.now();
  const { books, notes } = deal(mode, size);
  const zst = createZstdCompress();
  const file = createWriteStream(join(out, `books_${mode}.jsonl.zst`));
  zst.pipe(file);

  const spins = `spins_${mode}`;
  const pays = new Array(books.length);
  let longest = 0;
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    const round = b.spin === undefined
      ? playRound(partRng(`bonus_${b.name}`, b.bonus), mode)
      : playRound(partRng(spins, b.spin), mode, b.bonus === undefined ? undefined : partRng(`bonus_${b.name}`, b.bonus));
    // The library filed this round by what it pays: played again, it must pay the same.
    if (b.spin === undefined || b.bonus === undefined) {
      if (bandOf(round.payoutMultiplier / 100) !== b.band) throw new Error(`${mode}: round ${i + 1} does not pay what the library says: run library.js again.`);
    } else if (round.stats.trigger !== b.name) throw new Error(`${mode}: round ${i + 1} does not start ${b.name}: run library.js again.`);
    pays[i] = round.payoutMultiplier;
    const line = JSON.stringify({ id: i + 1, events: round.events, payoutMultiplier: round.payoutMultiplier }) + '\n';
    if (line.length > longest) longest = line.length;
    if (!zst.write(line)) await once(zst, 'drain');
  }
  zst.end();
  await once(file, 'finish');

  // The weights. First as the game deals: every round its odds. Then the rounds that pay nothing weigh `f`
  // times that, so that the RTP is the target:  sum(odds * pay) / cost / (paying + f * empty) = TARGET.
  let paid = 0;
  let paying = 0;
  let empty = 0;
  let whole = 0;
  books.forEach((b, i) => {
    whole += b.odds;
    paid += b.odds * pays[i];
    if (pays[i] > 0) paying += b.odds;
    else empty += b.odds;
  });
  const own = paid / 100 / cost / whole;
  const f = (paid / 100 / cost / TARGET - paying) / empty;
  if (!(f > 0)) throw new Error(`${mode}: plays ${(100 * own).toFixed(2)} %, too far under the target to weigh: retune.`);
  const sum = paying + f * empty;
  const weights = books.map((b, i) => BigInt(Math.max(1, Math.round(((pays[i] > 0 ? b.odds : b.odds * f) / sum) * WHOLE))));
  writeFileSync(join(out, `lookUpTable_${mode}_0.csv`), weights.map((w, i) => `${i + 1},${w},${pays[i]}`).join('\n') + '\n');

  // What came out, exactly, from the table.
  const total = weights.reduce((a, b) => a + b, 0n);
  let money = 0n;
  let hits = 0n;
  let top = 0n;
  const CAP = Math.round(RULES.maxWin * 100);
  weights.forEach((w, i) => {
    money += w * BigInt(pays[i]);
    if (pays[i] > 0) hits += w;
    if (pays[i] >= CAP) top += w;
  });
  const share = (x) => Number(x) / Number(total);
  const rtp = Number(money) / Number(total) / 100 / cost;
  console.log(`${mode} (${cost}x): ${books.length.toLocaleString('en')} rounds in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  console.log(`  RTP ${(100 * rtp).toFixed(4)} % (the game's own, before weighing the empty rounds: ${(100 * own).toFixed(3)} %; they weigh ${f.toFixed(4)} times their odds)`);
  console.log(`  hit rate ${(100 * share(hits)).toFixed(2)} %; maximum win ${RULES.maxWin.toLocaleString('en')}x: 1 in ${top ? Math.round(1 / share(top)).toLocaleString('en') : 'never'} (${pays.filter((p) => p >= CAP).length} rounds); longest round ${longest.toLocaleString('en')} bytes`);
  for (const [name, note] of Object.entries(notes)) {
    const of = name === 'spins' ? '' : note.lib && notes.spins ? `, 1 in ${(notes.spins.lib.rounds / notes.spins.lib.starts[name].n).toFixed(1)} spins` : '';
    console.log(`  ${name}: ${note.count.reduce((a, b) => a + b, 0).toLocaleString('en')} rounds${of}; by band from ${EDGES.join(', ')}: ${note.count.join(', ')}`);
  }
  return { name: mode, cost, events: `books_${mode}.jsonl.zst`, weights: `lookUpTable_${mode}_0.csv` };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('books.js')) {
  const size = Number(process.argv[2] ?? 1);
  const out = process.argv[3] ?? 'publish';
  const which = process.argv[4]?.split(',') ?? Object.keys(RULES.modes);
  mkdirSync(out, { recursive: true });
  const modes = [];
  for (const mode of which) modes.push(await writeMode(mode, size, out));
  writeFileSync(join(out, 'index.json'), JSON.stringify({ modes }, null, 2) + '\n');
}
