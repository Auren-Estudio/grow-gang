// Plays many rounds of a bet mode and reports what it returns and how often things happen.
//
//   node simulate.js [rounds] [mode] [seed]
//   node simulate.js [rounds] all [seed]       every mode, one line each
//
// Defaults: 1,000,000 rounds, the base mode, seed 1. The same seed gives the same report. The RTP of a mode is
// what it pays over what it costs (RULES.modes).

import { playRound, makeRng } from './engine.js';
import { RULES } from './rules.js';

const N = Number(process.argv[2] ?? 1_000_000);
const MODE = process.argv[3] ?? 'base';
const SEED = Number(process.argv[4] ?? 1);

const pct = (x) => `${(100 * x).toFixed(3)} %`;

function run(mode, n) {
  const rng = makeRng([SEED, 0x9e3779b9, 0x243f6a88, 0xb7e15162]);
  const cost = RULES.modes[mode].cost;
  const sum = { total: 0, lines: 0, pans: 0, bubbles: 0, scatter: 0, sq: 0, spins: 0, retriggers: 0 };
  const bonusWins = {};
  const count = { hit: 0, panClean: 0, bubbleBurst: 0, capped: 0, cascades: 0 };
  const byFeature = {};
  const bottles = {};
  const BANDS = [0, 0.01, 1, 2, 5, 10, 50, 200, 1000, 5000, 10000, 25000];
  const bands = new Array(BANDS.length).fill(0);
  let max = 0;
  for (let i = 0; i < n; i++) {
    const { payoutMultiplier, stats } = playRound(rng, mode);
    const x = payoutMultiplier / 100;
    sum.total += x;
    sum.sq += (x / cost) ** 2;
    sum.lines += stats.lines / 100;
    sum.pans += stats.pans / 100;
    sum.bubbles += stats.bubbles / 100;
    sum.scatter += stats.scatter / 100;
    if (stats.bonus) {
      (bonusWins[stats.bonus] ??= []).push(stats.bonusWin / 100);
      sum.spins += stats.bonusSpins;
      sum.retriggers += stats.retriggers;
    }
    if (x > 0) count.hit++;
    if (stats.pans > 0) count.panClean++;
    if (stats.bubbles > 0) count.bubbleBurst++;
    if (stats.capped) count.capped++;
    count.cascades += stats.cascades;
    const f = (byFeature[stats.feature ?? 'none'] ??= { n: 0, paid: 0 });
    f.n++;
    f.paid += x;
    const b = Math.min(stats.bottles, 6);
    bottles[b] = (bottles[b] ?? 0) + 1;
    let band = 0;
    for (let k = BANDS.length - 1; k >= 0; k--) if (x >= BANDS[k] && (k > 0 || x === 0)) { band = k; break; }
    bands[band]++;
    if (x > max) max = x;
  }
  const rtp = sum.total / n / cost;
  const std = Math.sqrt(sum.sq / n - rtp * rtp);
  return { mode, cost, n, sum, bonusWins, count, byFeature, bottles, BANDS, bands, max, rtp, std };
}

const every = (n, of) => (n ? `1 in ${Math.round(of / n).toLocaleString('en')}` : 'never');
const spread = (wins) => {
  const sorted = [...wins].sort((a, b) => a - b);
  const at = (f) => sorted[Math.floor(f * (sorted.length - 1))].toFixed(1);
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return `${mean.toFixed(1)}x on average; half pay under ${at(0.5)}x, 1 in 10 over ${at(0.9)}x, 1 in 100 over ${at(0.99)}x`;
};

if (MODE === 'all') {
  console.log(`Sinkin' Rich, every mode: ${N.toLocaleString('en')} rounds each, seed ${SEED}\n`);
  for (const mode of Object.keys(RULES.modes)) {
    const r = run(mode, N);
    const bonus = Object.entries(r.bonusWins).map(([name, wins]) => `${name} ${every(wins.length, N)}`).join(', ');
    console.log(`${mode.padEnd(14)} cost ${String(r.cost).padEnd(5)} RTP ${pct(r.rtp)}   std ${r.std.toFixed(2).padStart(6)}   ${bonus}`);
  }
} else {
  const started = Date.now();
  const r = run(MODE, N);
  const { sum, count, bonusWins } = r;
  const share = (x) => pct(x / N / r.cost);
  console.log(`Sinkin' Rich, mode ${MODE} (costs ${r.cost}x): ${N.toLocaleString('en')} rounds, seed ${SEED} (${((Date.now() - started) / 1000).toFixed(1)} s)\n`);
  console.log(`RTP                 ${pct(r.rtp)}`);
  console.log(`  combinations      ${share(sum.lines)}`);
  console.log(`  pans cleaned      ${share(sum.pans)}`);
  console.log(`  bubbles (extra)   ${share(sum.bubbles)}`);
  console.log(`  bottles (scatter) ${share(sum.scatter)}`);
  for (const [name, wins] of Object.entries(bonusWins)) console.log(`  ${name.padEnd(17)} ${share(wins.reduce((a, b) => a + b, 0))}`);
  console.log(`Hit rate            ${pct(count.hit / N)}  (${every(count.hit, N)})`);
  console.log(`Std deviation       ${r.std.toFixed(2)} (in bets of the mode)`);
  console.log(`Top win             ${r.max.toLocaleString('en')}x   capped at ${RULES.maxWin}x: ${every(count.capped, N)}`);
  console.log(`Cascade steps       ${(count.cascades / N).toFixed(3)} per round`);
  console.log(`Pan cleaned         ${every(count.panClean, N)}`);
  console.log(`Bubbles burst       ${every(count.bubbleBurst, N)}`);
  const all = Object.values(bonusWins).reduce((a, w) => a + w.length, 0);
  console.log('\nBonuses');
  for (const [name, wins] of Object.entries(bonusWins)) {
    console.log(`  ${name}`);
    console.log(`    comes        ${every(wins.length, N)}`);
    console.log(`    pays         ${spread(wins)}`);
  }
  if (all) console.log(`  free spins     ${(sum.spins / all).toFixed(1)} on average, ${(sum.retriggers / all).toFixed(2)} retriggers`);
  if (!RULES.modes[MODE].buy) {
    console.log('\nRandom features');
    for (const [name, { n, paid }] of Object.entries(r.byFeature).sort())
      console.log(`  ${name.padEnd(8)} ${every(n, N).padEnd(16)} pays ${(paid / n).toFixed(2)}x on average, ${share(paid)} of the RTP`);
    console.log('\nBottles at the end of the spin');
    for (const k of Object.keys(r.bottles).sort()) console.log(`  ${k}${k === '6' ? '+' : ' '} ${every(r.bottles[k], N)}`);
  }
  console.log('\nWins (in base bets)');
  r.BANDS.forEach((from, k) => {
    const label = k === 0 ? 'nothing' : k === r.BANDS.length - 1 ? `${from}x (max)` : `${from}x - ${r.BANDS[k + 1]}x`;
    console.log(`  ${label.padEnd(16)} ${pct(r.bands[k] / N).padStart(10)}   ${every(r.bands[k], N)}`);
  });
}
