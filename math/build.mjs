/**
 * Builds the maths as Stake Engine publishes it, into math/publish/, and src/game/math.json, the summary the
 * rules screen is written from (every mode's RTP and top win, the paytable, the features), so the rules and the
 * maths can never tell two different stories.
 *
 *   npm run math          quick: a small library and a tenth of the books, for playing on this machine
 *   npm run math:full     what is uploaded: 100 million spins a mode, 20 million of each bonus, full books
 *
 * The maths is Sinkin' Rich's, the same rules and numbers with this game's names (engine.js, rules.js): the
 * long simulation (library.js), the books dealt from it and weighed to the RTP (books.js) and Stake's
 * publishing checks (verify.js). The library is kept between runs: a full run goes on from a quick one.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { RULES } from './rules.js';

const full = process.argv.includes('--full');
const here = new URL('.', import.meta.url);
const run = (script, ...args) => {
  const done = spawnSync(process.execPath, [script, ...args.map(String)], { cwd: here, stdio: 'inherit' });
  if (done.status !== 0) process.exit(done.status ?? 1);
};

run('library.js', ...(full ? [] : [2, 0.4]));
rmSync(new URL('publish/', here), { recursive: true, force: true });
run('books.js', full ? 1 : 0.1, 'publish');
run('verify.js', 'publish');

// The summary: what each mode returns and the most it paid, read back from the lookup tables.
const index = JSON.parse(readFileSync(new URL('publish/index.json', here), 'utf8'));
const modes = index.modes.map(({ name, cost, weights }) => {
  let total = 0, paid = 0, top = 0;
  for (const row of readFileSync(new URL(`publish/${weights}`, here), 'utf8').trim().split('\n')) {
    const [, w, p] = row.split(',').map(Number);
    total += w;
    paid += w * p;
    top = Math.max(top, p);
  }
  return { name, cost, rtp: Number((paid / total / cost).toFixed(2)), maxWin: top / 100 };
});
const { grid, minWin, payFrom, pays, maxWin, pan, bubble, scatter, bonuses, features, wild } = RULES;
const summary = {
  maxWin,
  modes,
  grid,
  minWin,
  payFrom,
  pays,
  wild,
  pan: { symbol: pan.symbol, layers: pan.layers, prizes: Object.keys(pan.prizes).map(Number) },
  bubble: { symbol: bubble.symbol, values: Object.keys(bubble.values).map(Number) },
  scatter,
  features: { shatter: features.shatter.wilds, jet: features.jet.bubbles },
  bonuses: Object.fromEntries(Object.entries(bonuses).map(([name, b]) => [name, { spins: b.spins, retrigger: b.retrigger, sticky: !!b.sticky, grow: b.grow ?? 0, seed: Object.keys(b.seed ?? {}).map(Number), values: Object.keys(b.bubbles).map(Number) }])),
};
writeFileSync(new URL('../src/game/math.json', here), JSON.stringify(summary, null, 2) + '\n');
console.log('\nsrc/game/math.json written.');
