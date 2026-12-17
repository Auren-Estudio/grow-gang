/**
 * A stand-in for Stake Engine's RGS, for this machine only: it answers the
 * wallet routes and the replay route with real rounds from math/publish/,
 * drawn by their weights, the way the real server does.
 *
 * It is used by `npm run dev` (inside Vite) and by `npm run serve` and
 * `npm run review` (next to the built game). The game talks to it like to the
 * real one: rgs_url is this server's host.
 *
 * The sessionID picks what kind of session it is, so every situation a
 * reviewer tries can be opened with a link. Words can be combined ("zero-levels"):
 *
 *   zero       the balance is 0
 *   low        the balance is under the smallest bet times 2
 *   levels     short bet levels (1.00 to 2.00 in steps of 0.25, 1.50 by default)
 *   win        every round wins        lose   every round pays nothing
 *   max        every round is the mode's biggest win
 *   trigger    every round has the feature
 *   noturbo, noautoplay, nospace, nobuy    the jurisdiction switches them off
 *
 * The currency comes from the page's own `currency` parameter (read from the
 * Referer), or from a `-USD`-style ending of the sessionID.
 * An open round stays open until /wallet/end-round, across reloads.
 *
 *   GET /mock/events?mode=base    event ids worth replaying: a loss, a win, the biggest win, the feature
 *   POST /mock/force {want}       from now on every spin is a real round that has `want` (see WANTS; rounds/force.json
 *                                 is the list Vandal's Game panel shows); {} goes back to chance
 */
import { existsSync, readFileSync } from 'node:fs';
import { zstdDecompressSync } from 'node:zlib';

const UNIT = 1_000_000;
/** Base bets, in units of the currency, for a currency whose smallest bet is 0.10. */
const LEVELS = [0.1, 0.2, 0.4, 0.6, 0.8, 1, 2, 4, 6, 8, 10, 20, 40, 60, 80, 100];
/** How many times bigger the bets of a currency are (a yen is worth much less than a dollar). */
const SCALE = { JPY: 100, KRW: 1000, IDR: 10000, VND: 10000, CLP: 1000, ARS: 1000, INR: 100, RUB: 100, MXN: 10, PHP: 50, XGC: 1000, BTC: 0.0001, ETH: 0.001 };
const SOCIAL = new Set(['XGC', 'XSC', 'XEC', 'XRC', 'WRW']);

/**
 * What a spin can be forced to have, tested on a round of the maths ({ events, payoutMultiplier }, the multiplier in
 * hundredths). The base-game wins ask for no bonus, so that what is seen is that and nothing else.
 */
const has = (book, type, name) => book.events.some((e) => e.type === type && (name === undefined || e.name === name));
const noBonus = (book) => !has(book, 'bonus');
const plantIn = (book, low, high) => noBonus(book) && book.events.some((e) => e.type === 'reveal' && e.board.flat().some((c) => c?.prize >= low && c.prize <= high));
const WANTS = {
  lose: (b) => b.payoutMultiplier === 0,
  small: (b) => b.payoutMultiplier > 0 && b.payoutMultiplier < 500 && noBonus(b),
  big: (b) => b.payoutMultiplier >= 2000 && noBonus(b),
  /** A prize of each title's band (src/game/celebration.ts), in the base game. */
  sign_1: (b) => b.payoutMultiplier >= 1000 && b.payoutMultiplier < 5000 && noBonus(b),
  sign_2: (b) => b.payoutMultiplier >= 5000 && b.payoutMultiplier < 20000 && noBonus(b),
  sign_3: (b) => b.payoutMultiplier >= 20000 && b.payoutMultiplier < 100000 && noBonus(b),
  sign_4: (b) => b.payoutMultiplier >= 100000 && b.payoutMultiplier < 2500000,
  cascades: (b) => b.events.filter((e) => e.type === 'cascade').length >= 5 && noBonus(b),
  /** A seedling of a range (aura.ts) lands on the board. */
  plant_violet: (b) => plantIn(b, 25, 40),
  plant_magenta: (b) => plantIn(b, 50, 100),
  plant_gold: (b) => plantIn(b, 200, 200),
  harvest: (b) => b.events.some((e) => e.type === 'cascade' && e.cleaned?.length) && noBonus(b),
  shatter: (b) => has(b, 'feature', 'shatter') && noBonus(b),
  jet: (b) => has(b, 'feature', 'jet') && noBonus(b),
  gloves: (b) => has(b, 'feature', 'gloves') && noBonus(b),
  smoke: (b) => has(b, 'bubbles') && noBonus(b),
  grow_room: (b) => has(b, 'bonus', 'grow_room'),
  hotbox: (b) => has(b, 'bonus', 'hotbox'),
  retrigger: (b) => has(b, 'retrigger'),
  bonus_big: (b) => b.events.some((e) => e.type === 'bonusEnd' && e.win >= 100),
};

export function createMockRgs(publishDir) {
  const indexFile = new URL('index.json', publishDir);
  if (!existsSync(indexFile)) throw new Error('math/publish/ is empty: run "npm run math" first.');
  const modes = new Map();
  for (const mode of JSON.parse(readFileSync(indexFile, 'utf8')).modes) {
    const rows = readFileSync(new URL(mode.weights, publishDir), 'utf8').trim().split('\n').map((row) => row.split(',').map(Number));
    let sum = 0;
    const cumulative = rows.map(([, weight]) => (sum += weight));
    modes.set(mode.name, { ...mode, rows, cumulative, sum, books: null });
  }
  /** The rounds of a mode, one JSON text per line; read the first time they are needed. */
  const booksOf = (mode) => (mode.books ??= zstdDecompressSync(readFileSync(new URL(mode.events, publishDir))).toString('utf8').trim().split('\n'));
  const book = (mode, index) => JSON.parse(booksOf(mode)[index]);
  const hasTrigger = (mode, index) => booksOf(mode)[index].includes('"type":"trigger"');
  /** What every spin is forced to have (a key of WANTS), set by POST /mock/force; null leaves it to chance. */
  let forced = null;
  /** The rounds of each mode that have each wanted thing, found the first time they are asked for. */
  const found = new Map();
  function forcedPick(mode) {
    if (forced === 'max') return pick(mode, 'max');
    const key = `${mode.name}:${forced}`;
    if (!found.has(key)) {
      const lines = booksOf(mode);
      const hits = [];
      for (let i = 0; i < lines.length; i++) if (WANTS[forced](JSON.parse(lines[i]))) hits.push(i);
      found.set(key, hits);
      console.log(`[mock-rgs] ${hits.length} rounds of ${mode.name} have "${forced}"`);
    }
    const hits = found.get(key);
    return hits.length ? hits[Math.floor(Math.random() * hits.length)] : null;
  }

  function pick(mode, how) {
    const payoutOf = (i) => mode.rows[i][2];
    const count = mode.rows.length;
    if (how === 'max') return mode.rows.reduce((best, row, i) => (row[2] > payoutOf(best) ? i : best), 0);
    const wanted = how === 'win' ? (i) => payoutOf(i) > 0 : how === 'lose' ? (i) => payoutOf(i) === 0 : how === 'trigger' ? (i) => hasTrigger(mode, i) : null;
    if (wanted) {
      const start = Math.floor(Math.random() * count);
      for (let step = 0; step < count; step++) if (wanted((start + step) % count)) return (start + step) % count;
    }
    // By weight, as the real server draws.
    const at = Math.random() * mode.sum;
    let low = 0, high = count - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (mode.cumulative[mid] > at) high = mid;
      else low = mid + 1;
    }
    return low;
  }

  const sessions = new Map();
  function session(id, referer) {
    if (!sessions.has(id)) {
      const fromUrl = (() => {
        try {
          return new URL(referer).searchParams.get('currency');
        } catch {
          return null;
        }
      })();
      const currency = (/-([A-Z]{3,5})$/.exec(id)?.[1] ?? fromUrl ?? 'USD').toUpperCase();
      const scale = SCALE[currency] ?? 1;
      const short = id.includes('levels');
      const levels = (short ? [1, 1.25, 1.5, 1.75, 2] : LEVELS).map((level) => Math.round(level * scale * UNIT));
      const has = (word) => id.includes(word);
      sessions.set(id, {
        currency,
        levels,
        defaultLevel: levels[short ? 2 : 5],
        balance: has('zero') ? 0 : has('low') ? Math.round(levels[0] * 1.5) : Math.round((SOCIAL.has(currency) ? 10_000_000 : 1000) * scale * UNIT),
        round: null,
        force: ['max', 'win', 'lose', 'trigger'].find(has) ?? null,
        jurisdiction: {
          socialCasino: SOCIAL.has(currency), disabledFullscreen: false, disabledTurbo: has('noturbo'), disabledSuperTurbo: false, disabledAutoplay: has('noautoplay'),
          disabledSlamstop: false, disabledSpacebar: has('nospace'), disabledBuyFeature: has('nobuy'), displayNetPosition: false, displayRTP: false, displaySessionTimer: false, minimumRoundDuration: 0,
        },
      });
    }
    return sessions.get(id);
  }

  const fail = (status, error, message) => ({ status, body: { error, message } });

  function wallet(path, body, referer) {
    if (typeof body?.sessionID !== 'string' || !body.sessionID) return fail(400, 'ERR_VAL', 'invalid session');
    const known = sessions.has(body.sessionID);
    if (path !== '/wallet/authenticate' && !known) return fail(400, 'ERR_VAL', 'session not authenticated');
    const s = session(body.sessionID, referer);
    const balance = () => ({ amount: s.balance, currency: s.currency });

    if (path === '/wallet/authenticate') {
      return {
        status: 200,
        body: {
          balance: balance(),
          config: {
            minBet: s.levels[0], maxBet: s.levels.at(-1), stepBet: s.levels[0] / 10 >= 1 ? Math.round(s.levels[0] / 10) : 1, defaultBetLevel: s.defaultLevel, betLevels: s.levels,
            gameModes: [...modes.values()].map((mode) => ({ mode: mode.name, costMultiplier: mode.cost, maxBet: s.levels.at(-1) })),
            user: { id: 'mock' }, jurisdiction: s.jurisdiction,
          },
          ...(s.round ? { round: s.round } : {}),
        },
      };
    }
    if (path === '/wallet/balance') return { status: 200, body: { balance: balance() } };
    if (path === '/wallet/play') {
      const mode = modes.get(body.mode);
      if (!mode) return fail(400, 'ERR_VAL', 'unknown mode');
      if (s.round) return fail(400, 'ERR_VAL', 'round already active');
      if (!s.levels.includes(body.amount)) return fail(400, 'ERR_VAL', 'invalid amount');
      const cost = Math.round(body.amount * mode.cost);
      if (cost > s.balance) return fail(400, 'ERR_IPB', 'insufficient player balance');
      const index = (forced && forcedPick(mode)) ?? pick(mode, s.force);
      const { events, payoutMultiplier } = book(mode, index);
      const payout = Math.round((body.amount * payoutMultiplier) / 100);
      s.balance -= cost;
      const round = { betID: Date.now(), amount: body.amount, payout, payoutMultiplier: payoutMultiplier / 100, active: payout > 0, mode: mode.name, state: events };
      // A round that pays nothing is closed at once; a win waits for /wallet/end-round.
      s.round = round.active ? round : null;
      return { status: 200, body: { balance: balance(), round } };
    }
    if (path === '/wallet/end-round') {
      if (!s.round) return fail(400, 'ERR_VAL', 'no active round');
      s.balance += s.round.payout;
      s.round = null;
      return { status: 200, body: { balance: balance() } };
    }
    if (path === '/bet/event') {
      if (typeof body.event !== 'string' || !body.event || Buffer.byteLength(body.event) > 32) return fail(400, 'ERR_VAL', 'invalid event');
      if (s.round) s.round.event = body.event;
      return { status: 200, body: { event: body.event } };
    }
    return null;
  }

  function replay(path) {
    const [, , , , mode, event] = path.split('/').slice(1);
    const found = modes.get(mode);
    const index = Number(event) - 1;
    if (!found || !Number.isInteger(index) || index < 0 || index >= found.rows.length) return null;
    const { events, payoutMultiplier } = book(found, index);
    return { payoutMultiplier: payoutMultiplier / 100, costMultiplier: found.cost, state: events };
  }

  /** Event ids worth replaying in a review: a loss, a small win, a big one, the biggest and one with the feature. */
  function samples(name) {
    const mode = modes.get(name);
    if (!mode) return null;
    const first = (test) => mode.rows.findIndex((row, i) => test(row[2], i)) + 1 || null;
    return { loss: first((p) => p === 0), win: first((p) => p > 0 && p < mode.cost * 300), bigWin: first((p) => p >= mode.cost * 2000), maxWin: pick(mode, 'max') + 1, feature: first((_, i) => hasTrigger(mode, i)) };
  }

  /** Answers a request if it is for the RGS; returns false when it is not. */
  return async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const mine = path.startsWith('/wallet/') || path.startsWith('/bet/') || path.startsWith('/mock/');
    if (!mine) return false;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => {
      res.statusCode = status;
      if (body === undefined) return res.end();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(204), true;
    if (req.method === 'GET' && path.startsWith('/bet/replay/')) {
      const found = replay(path);
      return found ? send(200, found) : send(404), true;
    }
    if (req.method === 'GET' && path === '/mock/events') {
      const found = samples(url.searchParams.get('mode') ?? 'base');
      return found ? send(200, found) : send(404), true;
    }
    if (req.method !== 'POST') return send(404), true;
    let text = '';
    for await (const chunk of req) text += chunk;
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return send(400), true;
    }
    if (path === '/mock/force') {
      const want = body?.want;
      if (want !== undefined && !(want in WANTS) && want !== 'max') return send(400, { error: 'ERR_VAL', message: `unknown: ${want}` }), true;
      forced = want ?? null;
      return send(200, { forced }), true;
    }
    const answer = wallet(path, body, req.headers.referer ?? '');
    if (!answer) return send(404), true;
    return send(answer.status, answer.body), true;
  };
}
