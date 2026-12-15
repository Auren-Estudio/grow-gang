// Checks a folder of maths files the way Stake Engine does when they are published
// (stake-engine.com/docs/math/math-file-format and docs/approval-guidelines/math-verification), and against
// the game's own target: every mode at OURS (96.65 %), give or take SLACK.
//
//   node verify.js [folder]        (default ./publish)
//
// Format errors make it fail (exit code 1). The submission checks (RTP band, base volatility…) and the risk
// checks are reported: a failed submission check means Studio would not take the maths for review yet.

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createZstdDecompress } from 'node:zlib';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'publish';
/** The RTP the game is tuned to, and how far from it a mode may be. */
const OURS = 0.9665;
const SLACK = 0.0005;
/** Words a mode's name may not have (the social casinos' rules: approval-guidelines/jurisdiction-requirements). */
const BARRED = /buy|bet|pay|wager|gamble|stake|cash|money|purchase/i;
/**
 * The win ranges looked at for gaps, in times the mode's cost (a round bought for 300 bets cannot pay half a
 * bet, and nobody expects it to). Stake's wording, among its "other considerations": "inspect win-range
 * hit-rates for gaps where expected win amounts are unobtainable (e.g. intermediate wins should exist between
 * small payouts and the maximum win)". So every range from the mode's smallest win up to its top must have rounds.
 */
const RANGES = [0, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 20000];
const errors = [];
const fail = (message) => errors.push(message);

const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
const modes = index.modes ?? [];
if (!modes.length || modes.length > 20) fail(`index.json must list 1 to 20 modes, it lists ${modes.length}`);
const seen = new Set();
for (const mode of modes) {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(mode.name ?? '')) fail(`mode name "${mode.name}": 1 to 32 letters, digits, - or _`);
  if (seen.has(mode.name?.toLowerCase())) fail(`mode name "${mode.name}" is repeated`);
  if (BARRED.test(mode.name ?? '')) fail(`mode name "${mode.name}" has a word the social casinos bar (buy, bet, pay…)`);
  seen.add(mode.name?.toLowerCase());
  if (!(mode.cost >= 1)) fail(`mode ${mode.name}: cost must be at least 1`);
  for (const key of ['events', 'weights']) if (!mode[key] || !existsSync(join(dir, mode[key]))) fail(`mode ${mode.name}: ${key} file missing`);
}
if (errors.length) report([]);

const stats = [];
for (const mode of modes) stats.push(await checkMode(mode));
report(stats);

async function checkMode(mode) {
  // The lookup table.
  const rows = readFileSync(join(dir, mode.weights), 'utf8').split('\n').filter((line) => line !== '');
  const weights = [];
  const tablePays = [];
  rows.forEach((row, i) => {
    const parts = row.split(',');
    if (parts.length !== 3 || !parts.every((x) => /^\d+$/.test(x))) return fail(`${mode.weights} row ${i + 1}: three plain integers expected, got "${row}"`);
    weights.push(BigInt(parts[1]));
    tablePays.push(Number(parts[2]));
  });
  const weightSum = weights.reduce((a, b) => a + b, 0n);
  if (weightSum <= 0n || weightSum > 2n ** 64n - 1n) fail(`${mode.weights}: the sum of the weights must be over 0 and fit a uint64`);

  // The books, read line by line.
  const eventsPath = join(dir, mode.events);
  if (statSync(eventsPath).size >= 2 ** 32 - 1) fail(`${mode.events}: must be under 4 GiB`);
  let input = createReadStream(eventsPath);
  if (/\.(zst|zstd)$/.test(mode.events)) input = input.pipe(createZstdDecompress());
  const bookPays = [];
  let n = 0;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (line.trim() === '') continue;
    n++;
    if (Buffer.byteLength(line) > 1024 * 1024) fail(`${mode.events} round ${n}: over 1 MiB`);
    let round;
    try {
      round = JSON.parse(line);
    } catch {
      fail(`${mode.events} round ${n}: not JSON`);
      continue;
    }
    if (!Number.isInteger(round.id)) fail(`${mode.events} round ${n}: no integer id`);
    if (!Array.isArray(round.events)) fail(`${mode.events} round ${n}: no events list`);
    if (!Number.isInteger(round.payoutMultiplier) || round.payoutMultiplier < 0) fail(`${mode.events} round ${n}: payoutMultiplier must be a non-negative integer`);
    bookPays.push(round.payoutMultiplier);
  }
  if (n > 10_000_000) fail(`${mode.events}: more than 10,000,000 rounds`);
  if (bookPays.length !== tablePays.length) fail(`mode ${mode.name}: ${bookPays.length} rounds against ${tablePays.length} table rows`);
  else if (bookPays.some((p, i) => p !== tablePays[i])) fail(`mode ${mode.name}: the payouts of the books and of the table differ (row ${bookPays.findIndex((p, i) => p !== tablePays[i]) + 1})`);
  if (tablePays.every((p, i) => p === 0 || weights[i] === 0n)) fail(`mode ${mode.name}: every round that can be drawn pays 0`);

  // The statistics, from the table: payouts in bets, probabilities from the weights.
  const total = Number(weightSum);
  const outcomes = tablePays.map((p, i) => ({ x: p / 100, q: Number(weights[i]) / total }));
  let mean = 0;
  let sq = 0;
  let hit = 0;
  let max = 0;
  const tail = { 5000: 0, 10000: 0, 25000: 0, 50000: 0, 100000: 0 };
  let etl40 = 0;
  let etl10k = 0;
  const top = tablePays.reduce((a, b) => (b > a ? b : a), 0) / 100;
  let topOdds = 0;
  let under = 0;
  const ranges = RANGES.map(() => ({ q: 0, rounds: 0 }));
  const likely = new Map();
  for (const { x, q } of outcomes) {
    mean += x * q;
    sq += x * x * q;
    if (x > 0) hit += q;
    if (x > max) max = x;
    if (x === top) topOdds += q;
    if (x < mode.cost) under += q;
    if (x > 0 && x < top) {
      let k = RANGES.length - 1;
      while (k > 0 && x / mode.cost < RANGES[k]) k--;
      ranges[k].q += q;
      ranges[k].rounds++;
    }
    likely.set(x, (likely.get(x) ?? 0) + q);
  }
  for (const { x, q } of outcomes) {
    for (const from in tail) if (x >= Number(from)) tail[from] += q;
    if (x > 40 * mode.cost) etl40 += x * q;
    if (x > 10000) etl10k += x * q;
  }
  const rtp = mean / mode.cost;
  const std = Math.sqrt(sq - mean * mean);
  // CVaR: the expected payout over the worst 0.1 % of outcomes.
  const sorted = [...outcomes].sort((a, b) => b.x - a.x);
  let mass = 0;
  let worst = 0;
  for (const { x, q } of sorted) {
    const take = Math.min(q, 0.001 - mass);
    if (take <= 0) break;
    worst += x * take;
    mass += take;
  }
  const cvar = worst / 0.001;
  const [oftenest, oftenestOdds] = [...likely].filter(([x]) => x > 0).sort((a, b) => b[1] - a[1])[0];
  return {
    name: mode.name, cost: mode.cost, rounds: n, rtp, std, hit, max, tail, cvar, mean,
    etl40: etl40 / mean, etl10k: etl10k / mean, etlAbs: etl40 + etl10k, unique: new Set(tablePays).size,
    topOdds, topRounds: tablePays.filter((p) => p / 100 === top).length, under, ranges,
    idle: weights.filter((w) => w === 0n).length, oftenest, oftenestOdds,
  };
}

function report(stats) {
  const pct = (x, d = 3) => `${(100 * x).toFixed(d)} %`;
  if (errors.length) {
    console.log(`FORMAT ERRORS (${errors.length}): Stake would not take these files\n`);
    for (const e of errors.slice(0, 30)) console.log(`  - ${e}`);
    if (errors.length > 30) console.log(`  … and ${errors.length - 30} more`);
    process.exit(1);
  }
  console.log(`Format: OK (${stats.length} mode${stats.length === 1 ? '' : 's'})\n`);

  const issues = [];
  for (const s of stats) {
    // Studio rounds the RTP to 4 decimals, half away from zero, before checking the band.
    const rtp = Math.floor(s.rtp * 1e4 + 0.5) / 1e4;
    if (rtp < 0.96 || rtp > 0.967) issues.push(`[${s.name}] RTP ${pct(s.rtp, 4)}: must be between 96.0 % and 96.7 %`);
    if (s.max > 1_000_000) issues.push(`[${s.name}] top win ${s.max}x: at most 1,000,000x`);
    if (s.cost > 50_000) issues.push(`[${s.name}] cost ${s.cost}x: at most 50,000x`);
    if (s.cost === 1 && s.std < 0.6) issues.push(`[${s.name}] standard deviation ${s.std.toFixed(2)}: at least 0.6`);
    if (s.hit < 1 / 50) issues.push(`[${s.name}] hit rate 1 in ${Math.round(1 / s.hit)}: should be 1 in 50 or more often`);
    if (s.topOdds < 1 / 10_000_000) issues.push(`[${s.name}] the top win comes 1 in ${Math.round(1 / s.topOdds).toLocaleString('en')}: Stake wants it likelier than 1 in 10,000,000`);
    if (s.rounds < 100_000) issues.push(`[${s.name}] ${s.rounds.toLocaleString('en')} rounds: Stake wants 100,000 to 1,000,000 for a slot`);
    if (s.idle > s.rounds / 100) issues.push(`[${s.name}] ${s.idle.toLocaleString('en')} rounds weigh 0: they should not be many`);
    const lowest = s.ranges.findIndex((r) => r.rounds);
    const gaps = RANGES.filter((from, k) => k > lowest && from < s.max / s.cost && !s.ranges[k].rounds);
    if (gaps.length) issues.push(`[${s.name}] no rounds pay from ${gaps.join('x, ')}x its cost up to the next range: there should be wins all the way from the smallest to the top`);
    if (Math.abs(s.rtp - OURS) > SLACK) issues.push(`[${s.name}] RTP ${pct(s.rtp, 4)}: the game's own target is ${pct(OURS, 2)} +- ${pct(SLACK, 2)}`);
  }
  if (new Set(stats.map((s) => s.max)).size > 1) console.log(`NOTE: the modes have different top wins (${stats.map((s) => `${s.name} ${s.max}x`).join(', ')}): the rules must say each\n`);
  if (Math.min(...stats.map((s) => s.cost)) !== 1) issues.push('[all] the cheapest mode must cost 1x');

  const risk = [];
  for (const s of stats) {
    if (s.max > 100_000) risk.push(`[${s.name}] Maximum payout ${s.max}x > 100,000x`);
    if (s.cost > 5000) risk.push(`[${s.name}] Cost multiplier ${s.cost}x > 5,000x`);
    // The standard deviation and the CVaR are checked per stake: over the mode's cost.
    if (s.std / s.cost > 60) risk.push(`[${s.name}] Std dev ${(s.std / s.cost).toFixed(1)} > 60`);
    if (s.cvar / s.cost > 700) risk.push(`[${s.name}] CVaR per stake ${(s.cvar / s.cost).toFixed(0)} > 700`);
    if (s.cvar > 50_000) risk.push(`[${s.name}] CVaR ${s.cvar.toFixed(0)} > 50,000`);
    if (s.etlAbs > 10_000) risk.push(`[${s.name}] ETL sum, absolute ${s.etlAbs.toFixed(0)} > 10,000`);
    const limits = { 5000: 0.05, 10000: 0.01, 25000: 0.005, 50000: 0.001, 100000: 0.0005 };
    for (const from in limits) if (s.tail[from] > limits[from]) risk.push(`[${s.name}] P(>= ${from}x) ${s.tail[from]} > ${limits[from]}`);
    if (s.etl40 > 0.9) risk.push(`[${s.name}] ETL > 40x ${s.etl40.toFixed(2)} > 0.9`);
    if (s.etl10k > 0.8) risk.push(`[${s.name}] ETL > 10,000x ${s.etl10k.toFixed(2)} > 0.8`);
    if (s.etl40 + s.etl10k > 1.5) risk.push(`[${s.name}] ETL sum ${(s.etl40 + s.etl10k).toFixed(2)} > 1.5`);
  }

  for (const s of stats) {
    console.log(`[${s.name}] cost ${s.cost}x, ${s.rounds.toLocaleString('en')} rounds, ${s.unique.toLocaleString('en')} different payouts`);
    console.log(`  RTP ${pct(s.rtp, 4)}   hit rate ${pct(s.hit, 2)}   std ${s.std.toFixed(2)} bets (${(s.std / s.cost).toFixed(2)} per stake)   CVaR ${s.cvar.toFixed(1)}`);
    console.log(`  top win ${s.max.toLocaleString('en')}x: 1 in ${Math.round(1 / s.topOdds).toLocaleString('en')} (${s.topRounds} rounds)   pays under its cost ${pct(s.under, 1)}   likeliest win ${s.oftenest}x (${pct(s.oftenestOdds, 2)})`);
    console.log(`  share of the RTP from wins over 40x the cost ${pct(s.etl40, 1)}, over 10,000x ${pct(s.etl10k, 1)}`);
    console.log(`  wins from (times its cost): ${RANGES.map((from, k) => (s.ranges[k].rounds ? `${from}x 1 in ${s.ranges[k].q > 0.1 ? (1 / s.ranges[k].q).toFixed(1) : Math.round(1 / s.ranges[k].q).toLocaleString('en')}` : null)).filter(Boolean).join(' | ')}`);
  }
  console.log(issues.length ? `\nSUBMISSION: Studio would not take this yet (${issues.length})` : '\nSUBMISSION: OK');
  for (const i of issues) console.log(`  - ${i}`);
  console.log(risk.length ? `\nRISK: ${risk.length} check(s) failed: lower bet levels` : 'RISK: every check passed');
  for (const r of risk) console.log(`  - ${r}`);
}
