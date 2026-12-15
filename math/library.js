// The long simulation behind the books: plays every part of the game a great many times, counts how often
// each kind of result comes and remembers rounds of every kind, so that books.js can deal a set of books with
// plenty of every result (the rare ones too) and still weigh each as often as the game gives it.
//
//   node library.js [millions of spins a mode] [millions of each bonus] [only: names, comma separated]
//
// Defaults: 100 million spins of each mode with a base game, 20 million of each bonus. It writes one file a
// part to ./library (not committed): spins_<mode>.json and bonus_<name>.json. A part whose rules have not
// changed since its file was written is not played again (each file carries a print of the rules it used).
// A part that has fewer rounds than asked is gone on with from where it stopped, so a long run can be made in steps.
//
// A part's rounds are numbered from 1 and each is played from its own seed (its number and its part), so any
// of them can be played again alone. A result is filed by what it pays, in the bands of `EDGES` (in bets):
//
//   bonus_<name>.json   the bonus alone, as a round bought: how many rounds fell in each band, what they paid
//                       together, and the numbers of the first `KEEP` of each band
//   spins_<mode>.json   the base game's spin in that mode. Spins that start no bonus: the same, by band.
//                       Spins that start one: how many of each bonus, what the spin itself paid, and the
//                       numbers of the first ones. Their bonus is not played here: it is one of the other file.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeEngine, makeRng } from './engine.js';
import { RULES } from './rules.js';

export const DIR = 'library';
/** The edges of the bands, in bets: a win is in band k when EDGES[k] <= x < EDGES[k + 1]. Band 0 is no win. */
export const EDGES = [0, 0.01, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 20000, RULES.maxWin];
export const bandOf = (x) => {
  let k = EDGES.length - 1;
  while (k > 0 && x < EDGES[k]) k--;
  return k;
};
/** How many rounds of a band are remembered, and of the spins that start each bonus. */
const KEEP = 150_000;
/** Mixed into every seed: another library can be drawn by changing it. */
export const SALT = 0x51c4a7e5;
const CHUNK = 250_000;

/** The parts: every bonus, and the spin of every mode that has a base game. */
export const BONUSES = Object.keys(RULES.bonuses);
export const SPIN_MODES = Object.keys(RULES.modes).filter((mode) => !RULES.modes[mode].buy);
/** The mode that buys a bonus. */
export const buyMode = (name) => Object.keys(RULES.modes).find((mode) => RULES.modes[mode].buy === name);
const PARTS = [...BONUSES.map((name) => `bonus_${name}`), ...SPIN_MODES.map((mode) => `spins_${mode}`)];

/** The generator of round `id` of a part. */
export function partRng(part, id) {
  return makeRng([id >>> 0, Math.floor(id / 4294967296), SALT ^ (PARTS.indexOf(part) + 1), 0xb7e15162]);
}

/** A print of the rules a part depends on: its file is good while this does not change. */
export function printOf(part) {
  const { bonuses, modes, maxWinOdds, maxWinBooks, ...rest } = RULES;
  const own = part.startsWith('bonus_')
    ? { grid: rest.grid, minWin: rest.minWin, payFrom: rest.payFrom, pays: rest.pays, maxWin: rest.maxWin, pan: rest.pan, bubble: rest.bubble.symbol, wild: rest.wild, scatter: rest.scatter.symbol, bonus: bonuses[part.slice(6)] }
    : { ...rest, mode: modes[part.slice(6)] };
  return createHash('sha256').update(JSON.stringify([own, EDGES, SALT, KEEP])).digest('hex').slice(0, 16);
}

const emptyBands = () => ({ n: EDGES.map(() => 0), sum: EDGES.map(() => 0), kept: EDGES.map(() => []) });

/** Plays the rounds `from` to `to` (not included) of a part. */
function playChunk(playRound, part, from, to) {
  const out = { rounds: to - from, sum: 0, sq: 0, bands: emptyBands(), starts: {} };
  const bonus = part.startsWith('bonus_');
  const mode = bonus ? buyMode(part.slice(6)) : part.slice(6);
  for (let id = from; id < to; id++) {
    // A spin's bonus is not played (the null): only the spin is filed.
    const { payoutMultiplier, stats } = playRound(partRng(part, id), mode, bonus ? undefined : null);
    const x = payoutMultiplier / 100;
    if (!bonus && stats.trigger) {
      const s = (out.starts[stats.trigger] ??= { n: 0, sum: 0, kept: [] });
      s.n++;
      s.sum += x;
      if (s.kept.length < KEEP) s.kept.push(id);
      continue;
    }
    out.sum += x;
    out.sq += x * x;
    const k = bandOf(x);
    out.bands.n[k]++;
    out.bands.sum[k] += x;
    if (out.bands.kept[k].length < KEEP) out.bands.kept[k].push(id);
  }
  return out;
}

function merge(a, b) {
  a.rounds += b.rounds;
  a.sum += b.sum;
  a.sq += b.sq;
  const join2 = (x, y) => (x.length >= KEEP && x[x.length - 1] < y[0] ? x : [...x, ...y].sort((p, q) => p - q).slice(0, KEEP));
  EDGES.forEach((_, k) => {
    a.bands.n[k] += b.bands.n[k];
    a.bands.sum[k] += b.bands.sum[k];
    if (b.bands.kept[k].length) a.bands.kept[k] = join2(a.bands.kept[k], b.bands.kept[k]);
  });
  for (const [name, s] of Object.entries(b.starts)) {
    const t = (a.starts[name] ??= { n: 0, sum: 0, kept: [] });
    t.n += s.n;
    t.sum += s.sum;
    if (s.kept.length) t.kept = join2(t.kept, s.kept);
  }
  return a;
}

async function playPart(part, rounds, threads, have = null) {
  // Rounds are numbered and each has its own seed, so a part already played is gone on with, not played again.
  const total = have ?? { rounds: 0, sum: 0, sq: 0, bands: emptyBands(), starts: {} };
  let next = total.rounds + 1;
  const before = total.seconds ?? 0;
  const started = Date.now();
  await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { part } });
    const give = () => {
      if (next > rounds) {
        worker.postMessage(null);
        return resolve();
      }
      const from = next;
      next = Math.min(rounds + 1, next + CHUNK);
      worker.postMessage([from, next]);
    };
    worker.on('message', (chunk) => {
      merge(total, chunk);
      give();
    });
    worker.once('error', reject);
    give();
  })));
  total.part = part;
  total.print = printOf(part);
  total.seconds = before + Math.round((Date.now() - started) / 1000);
  return total;
}

/** A part's file, if it is there and its rules are the ones of now. */
export function readPart(part, dir = DIR) {
  const path = join(dir, `${part}.json`);
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  return data.print === printOf(part) ? data : null;
}

if (!isMainThread) {
  const playRound = makeEngine(RULES);
  parentPort.on('message', (job) => {
    if (!job) return process.exit(0);
    parentPort.postMessage(playChunk(playRound, workerData.part, job[0], job[1]));
  });
} else if (process.argv[1]?.replace(/\\/g, '/').endsWith('library.js')) {
  const spins = Math.round(Number(process.argv[2] ?? 100) * 1e6);
  const bonuses = Math.round(Number(process.argv[3] ?? 20) * 1e6);
  const only = process.argv[4]?.split(',');
  const threads = Math.max(1, availableParallelism() - 1);
  mkdirSync(DIR, { recursive: true });
  for (const part of PARTS) {
    if (only && !only.includes(part)) continue;
    const rounds = part.startsWith('bonus_') ? bonuses : spins;
    const have = readPart(part);
    if (have && have.rounds >= rounds) {
      console.log(`${part}: up to date (${have.rounds.toLocaleString('en')} rounds)`);
      continue;
    }
    const data = await playPart(part, rounds, threads, have);
    writeFileSync(join(DIR, `${part}.json`), JSON.stringify(data));
    const mean = data.sum / data.rounds;
    const starts = Object.entries(data.starts).map(([name, s]) => `${name} 1 in ${(data.rounds / s.n).toFixed(1)}`).join(', ');
    console.log(`${part}: ${data.rounds.toLocaleString('en')} rounds in ${data.seconds} s; pays ${mean.toFixed(4)}x a round${starts ? ` without its bonuses; ${starts}` : ''}; the maximum 1 in ${data.bands.n.at(-1) ? Math.round(data.rounds / data.bands.n.at(-1)).toLocaleString('en') : 'never'}`);
  }
}
