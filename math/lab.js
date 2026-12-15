// The tuning bench: plays a great many rounds of a mode on every core and reports what the simulation alone is
// too slow to see: the RTP to a few hundredths of a point, how it splits, and the far end of the wins.
//
//   node lab.js [mode] [millions of rounds] [seed] [rules override, a JSON file]
//
// Defaults: base, 20 million, seed 1, the game's own rules. The override is merged into RULES key by key
// (objects are merged, anything else replaces), so a trial needs no edit of rules.js:
//   { "weights": { "bonus": 1.4 }, "modes": { "ante": { "cost": 1.5 } } }
//
// Every worker plays its own stream of rounds (its number is in its seed), so the same arguments on the same
// machine give the same report.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readFileSync } from 'node:fs';
import { makeEngine, makeRng } from './engine.js';
import { RULES } from './rules.js';

/** Merges `patch` into a copy of `base`: objects key by key, anything else replaced. `null` deletes a key. */
export function merge(base, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out = base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = merge(out[key], value);
  }
  return out;
}

/** The edges of the win bands, in bets: a win is in band k when EDGES[k] <= x < EDGES[k + 1]. */
export const EDGES = [0, 0.01, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 20000, 25000];
const bandOf = (x) => {
  let k = EDGES.length - 1;
  while (k > 0 && x < EDGES[k]) k--;
  return k;
};

function play({ mode, rounds, seed, worker, rules }) {
  const playRound = makeEngine(rules);
  const rng = makeRng([seed, worker + 1, 0x243f6a88, 0xb7e15162]);
  const out = {
    n: rounds, sum: 0, sq: 0, hit: 0, capped: 0, max: 0,
    parts: { lines: 0, pans: 0, bubbles: 0, scatter: 0 },
    bands: new Array(EDGES.length).fill(0), bandSum: new Array(EDGES.length).fill(0),
    bonus: {}, feature: {}, bottles: {}, cascades: 0, panClean: 0, bubbleBurst: 0,
    // Rounds without a bonus, by themselves: their mean and spread.
    plain: { n: 0, sum: 0, sq: 0 },
  };
  for (let i = 0; i < rounds; i++) {
    const { payoutMultiplier, stats } = playRound(rng, mode);
    const x = payoutMultiplier / 100;
    out.sum += x;
    out.sq += x * x;
    if (x > 0) out.hit++;
    if (x > out.max) out.max = x;
    if (stats.capped || payoutMultiplier >= rules.maxWin * 100) out.capped++;
    out.parts.lines += stats.lines / 100;
    out.parts.pans += stats.pans / 100;
    out.parts.bubbles += stats.bubbles / 100;
    out.parts.scatter += stats.scatter / 100;
    const k = bandOf(x);
    out.bands[k]++;
    out.bandSum[k] += x;
    out.cascades += stats.cascades;
    if (stats.pans > 0) out.panClean++;
    if (stats.bubbles > 0) out.bubbleBurst++;
    const f = (out.feature[stats.feature ?? 'none'] ??= { n: 0, sum: 0 });
    f.n++;
    f.sum += x;
    const bottles = Math.min(stats.bottles, 6);
    out.bottles[bottles] = (out.bottles[bottles] ?? 0) + 1;
    if (stats.bonus) {
      const w = stats.bonusWin / 100;
      const b = (out.bonus[stats.bonus] ??= {
        n: 0, sum: 0, sq: 0, zero: 0, spins: 0, retriggers: 0, times: 0, max: 0,
        bands: new Array(EDGES.length).fill(0), bandSum: new Array(EDGES.length).fill(0),
      });
      b.n++;
      b.sum += w;
      b.sq += w * w;
      if (w === 0) b.zero++;
      if (w > b.max) b.max = w;
      b.spins += stats.bonusSpins;
      b.retriggers += stats.retriggers;
      b.times += stats.bonusTimes ?? 0;
      const kb = bandOf(w);
      b.bands[kb]++;
      b.bandSum[kb] += w;
    } else {
      out.plain.n++;
      out.plain.sum += x;
      out.plain.sq += x * x;
    }
  }
  return out;
}

/** Adds `b` into `a`, number by number (the maxima by the larger). */
function add(a, b) {
  for (const [key, value] of Object.entries(b)) {
    if (typeof value === 'number') a[key] = key === 'max' ? Math.max(a[key] ?? 0, value) : (a[key] ?? 0) + value;
    else if (Array.isArray(value)) a[key] = value.map((v, i) => (a[key]?.[i] ?? 0) + v);
    else a[key] = add(a[key] ?? {}, value);
  }
  return a;
}

/** Plays `rounds` of `mode` across the cores and returns the totals. */
export async function measure(mode, rounds, seed = 1, rules = RULES, threads = Math.max(1, availableParallelism() - 1)) {
  const each = Math.ceil(rounds / threads);
  const jobs = [];
  for (let worker = 0; worker < threads; worker++)
    jobs.push(new Promise((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { mode, rounds: each, seed, worker, rules } });
      w.once('message', resolve);
      w.once('error', reject);
    }));
  const total = (await Promise.all(jobs)).reduce(add, {});
  total.cost = rules.modes[mode].cost;
  total.rtp = total.sum / total.n / total.cost;
  total.std = Math.sqrt(total.sq / total.n - (total.sum / total.n) ** 2) / total.cost;
  /** The standard error of the RTP. */
  total.err = total.std / Math.sqrt(total.n);
  return total;
}

const pct = (x, d = 3) => `${(100 * x).toFixed(d)} %`;
const every = (n, of) => (n ? `1 in ${(of / n).toLocaleString('en', { maximumFractionDigits: of / n < 100 ? 1 : 0 })}` : 'never');

export function report(mode, r, rules = RULES) {
  const N = r.n;
  const share = (x) => pct(x / N / r.cost);
  const lines = [];
  const say = (s = '') => lines.push(s);
  say(`mode ${mode} (costs ${r.cost}x): ${N.toLocaleString('en')} rounds`);
  say(`RTP                 ${pct(r.rtp)}  +- ${pct(r.err)} (one standard error)`);
  say(`  combinations      ${share(r.parts.lines)}`);
  say(`  pans cleaned      ${share(r.parts.pans)}`);
  say(`  bubbles (extra)   ${share(r.parts.bubbles)}`);
  say(`  bottles (scatter) ${share(r.parts.scatter)}`);
  for (const [name, b] of Object.entries(r.bonus)) say(`  ${name.padEnd(17)} ${share(b.sum)}`);
  if (r.plain.n) say(`  rounds with no bonus: ${pct(r.plain.sum / N / r.cost)}, std ${Math.sqrt(r.plain.sq / r.plain.n - (r.plain.sum / r.plain.n) ** 2).toFixed(2)}`);
  say(`Hit rate            ${pct(r.hit / N)}   std ${r.std.toFixed(2)} (bets of the mode)   top ${r.max.toLocaleString('en')}x   max win: ${every(r.capped, N)}`);
  say(`Cascade steps ${(r.cascades / N).toFixed(3)} a round; pan cleaned ${every(r.panClean, N)}; bubbles burst ${every(r.bubbleBurst, N)}`);
  for (const [name, b] of Object.entries(r.bonus)) {
    const mean = b.sum / b.n;
    say(`${name}: ${every(b.n, N)}; pays ${mean.toFixed(2)}x +- ${(Math.sqrt(b.sq / b.n - mean * mean) / Math.sqrt(b.n)).toFixed(2)} (std ${Math.sqrt(b.sq / b.n - mean * mean).toFixed(1)}), nothing ${pct(b.zero / b.n, 2)}, top ${b.max.toLocaleString('en')}x; ${(b.spins / b.n).toFixed(2)} free spins, ${(b.retriggers / b.n).toFixed(3)} retriggers, multiplier at the end ${(b.times / b.n).toFixed(1)}`);
    say(`  ${EDGES.map((from, k) => (b.bands[k] ? `${from}+: ${pct(b.bands[k] / b.n, b.bands[k] / b.n < 0.001 ? 5 : 2)}` : null)).filter(Boolean).join('  ')}`);
  }
  if (!rules.modes[mode].buy) {
    say(`features: ${Object.entries(r.feature).sort().map(([name, f]) => `${name} ${every(f.n, N)} (${(f.sum / f.n).toFixed(2)}x, ${share(f.sum)})`).join('; ')}`);
    say(`bottles: ${Object.keys(r.bottles).sort().map((k) => `${k}${k === '6' ? '+' : ''}: ${every(r.bottles[k], N)}`).join('; ')}`);
  }
  say('wins (bets)        how often            share of the RTP');
  EDGES.forEach((from, k) => {
    const label = k === 0 ? 'nothing' : k === EDGES.length - 1 ? `${from}x (max)` : `${from}x - ${EDGES[k + 1]}x`;
    say(`  ${label.padEnd(18)} ${pct(r.bands[k] / N, 4).padStart(10)}  ${every(r.bands[k], N).padEnd(18)} ${pct(r.bandSum[k] / r.sum, 2)}`);
  });
  return lines.join('\n');
}

if (!isMainThread) {
  parentPort.postMessage(play(workerData));
} else if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const mode = process.argv[2] ?? 'base';
  const millions = Number(process.argv[3] ?? 20);
  const seed = Number(process.argv[4] ?? 1);
  const rules = process.argv[5] ? merge(RULES, JSON.parse(readFileSync(process.argv[5], 'utf8'))) : RULES;
  const started = Date.now();
  const modes = mode === 'all' ? Object.keys(rules.modes) : mode.split(',');
  for (const m of modes) {
    const r = await measure(m, Math.round(millions * 1e6), seed, rules);
    console.log(report(m, r, rules));
    console.log(`(${((Date.now() - started) / 1000).toFixed(0)} s)\n`);
  }
}
