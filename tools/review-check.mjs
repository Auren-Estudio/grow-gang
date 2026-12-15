/**
 * `npm run review`: plays the built game (dist/) in a headless Chrome against
 * the mock RGS and checks what Stake Engine's reviewers check, so that a game
 * arrives at the review already passing. Each line names the rule it covers;
 * docs/review-rules.md explains every one of them.
 *
 * It needs nothing installed but Chrome (CHROME=/path/to/chrome to choose one).
 * Screenshots of every reviewer size are left in .review/.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { restricted } from '../src/engine/words.ts';
import { startServer } from './serve.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const shots = join(root, '.review');
const SIZES = [[1024, 576, 'desktop'], [800, 450, 'popout-large'], [400, 225, 'popout-small'], [425, 812, 'mobile']];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
const check = (rule, ok, detail = '') => {
  results.push({ rule, ok: Boolean(ok), detail });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${rule}${!ok && detail ? `\n        ${detail}` : ''}`);
};
const section = (name) => console.log(`\n${name}`);

// ── The build itself ─────────────────────────────────────────────
section('Build');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('There is no dist/index.html: run "npm run build" first.');
  process.exit(1);
}
const files = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
const built = files(dist);
const page = readFileSync(join(dist, 'index.html'), 'utf8');
check('index.html is at the root of the build', true);
check('Assets are linked with relative paths (the game is served from a folder)', !/(src|href)="\/(?!\/)/.test(page), 'index.html links something from "/": set base "./" in vite.config.ts');
const viewport = /<meta[^>]+name="viewport"[^>]+content="([^"]*)"/.exec(page)?.[1] ?? '';
check('Viewport forbids zoom (maximum-scale=1, user-scalable=no)', /maximum-scale=1(\.0)?\b/.test(viewport) && /user-scalable=(no|0)/.test(viewport), viewport);
// Addresses a browser would load from somewhere else. XML namespaces and licence notes are only text.
const outside = [];
for (const file of built.filter((f) => /\.(html|css|js|mjs|json|svg)$/.test(f))) {
  const text = readFileSync(file, 'utf8');
  for (const [url] of text.matchAll(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>\\]*/gi)) {
    if (/w3\.org|pixijs\.(com|io)|github\.com|mozilla\.org|khronos\.org|opensource\.org|reactjs\.org|fb\.me/.test(url)) continue;
    outside.push(`${file.slice(dist.length + 1)}: ${url}`);
  }
}
check('Nothing is loaded from another site (fonts, scripts, images, analytics)', outside.length === 0, outside.slice(0, 5).join('\n        '));
check('No external font is linked', !/fonts\.(googleapis|gstatic)|use\.typekit|@import\s+url\(["']?https?:/.test(built.filter((f) => /\.(html|css)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n')));
const bytes = built.reduce((sum, file) => sum + statSync(file).size, 0);
console.log(`        build size ${(bytes / 1e6).toFixed(2)} MB in ${built.length} files`);

// ── Chrome ───────────────────────────────────────────────────────
const chromePath = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((path) => path && existsSync(path));
if (!chromePath) {
  console.error('\nChrome was not found: set CHROME=/path/to/chrome to run the checks in a browser.');
  process.exit(1);
}
const server = await startServer({ port: 0 });
const origin = `127.0.0.1:${server.address().port}`;
const profile = mkdtempSync(join(tmpdir(), 'review-'));
// Muted: a test browser never makes a sound.
const chrome = spawn(chromePath, ['--headless=new', '--mute-audio', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const debugPort = await new Promise((resolve, reject) => {
  let text = '';
  chrome.stderr.on('data', (chunk) => {
    text += chunk;
    const found = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(text);
    if (found) resolve(Number(found[1]));
  });
  setTimeout(() => reject(new Error('Chrome did not start')), 15000);
});
const target = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => (ws.onopen = resolve));
let lastId = 0;
const waiting = new Map();
let requests = [];
let problems = [];
ws.onmessage = (message) => {
  const data = JSON.parse(message.data);
  if (data.id && waiting.has(data.id)) return waiting.get(data.id)(data.result ?? {}), void waiting.delete(data.id);
  if (data.method === 'Network.requestWillBeSent') requests.push({ method: data.params.request.method, url: data.params.request.url });
  if (data.method === 'Runtime.exceptionThrown') problems.push(data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text);
  if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') problems.push(data.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => new Promise((resolve) => (waiting.set(++lastId, resolve), ws.send(JSON.stringify({ id: lastId, method, params }))));
const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');

const until = async (expression, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) if (await run(expression)) return true;
  return false;
};
const link = (query) => `http://${origin}/?${new URLSearchParams({ rgs_url: origin, lang: 'en', currency: 'USD', device: 'desktop', social: 'false', demo: 'false', ...query })}`;
let sessions = 0;
/** Opens the game with its own session (so no check meets another's round) and waits until it can be played. */
async function open(query = {}, { width = 1024, height = 576, ready = '[data-ui=spin], [data-ui=replay-play], .fatal' } = {}) {
  requests = [];
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: height > width });
  const sessionID = query.replay ? undefined : `${query.sessionID ?? 'test'}-${++sessions}${query.as ? `-${query.as}` : ''}`;
  const { as: _, ...rest } = query;
  await send('Page.navigate', { url: link(sessionID ? { ...rest, sessionID } : rest) });
  await until(`document.querySelector(${JSON.stringify(ready)})`);
  await sleep(250);
  return sessionID;
}
const shot = async (name) => writeFileSync(join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const click = (selector) => run(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled) return false; el.click(); return true; })()`);
/** What a readout shows: drawn figures have no text, so every readout carries it in data-value. */
const text = (selector) => run(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? (el.dataset.value ?? el.textContent) : ''; })()`);
const space = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
};
const calls = (path) => requests.filter((request) => new URL(request.url).pathname === path).length;
/** Waits for the round to end, pressing on whatever it waits for the player to press (a ticket to reveal, a CONTINUE). */
const idle = (ms = 90000) => until(`(() => { document.querySelector('[data-ui=continue]')?.click(); const s = document.querySelector('[data-ui=spin]'); return s && s.dataset.busy !== 'true' && !document.querySelector('[data-ui=autoplay][aria-pressed="true"]'); })()`, ms);
const amount = (shown) => Number(shown.replace(/[^0-9.-]/g, ''));
const rgs = async (path, body) => (await fetch(`http://${origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
/** Everything a player can read just now: what is written, and the names of the buttons. */
const allText = () => run(`[document.body.innerText, ...[...document.querySelectorAll('[title],[aria-label],img[alt]')].map((el) => (el.title || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.alt || ''))].join('\\n')`);

rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });

try {
  // ── Every size a reviewer opens ────────────────────────────────
  section('Layout at the reviewers\' sizes');
  const layout = `(() => {
    const seen = (el) => el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
    const boxes = [...document.querySelectorAll('button, [data-ui]')].filter(seen).map((el) => ({ el, press: el.tagName === 'BUTTON', name: (el.getAttribute('aria-label') || el.dataset.ui || el.className || el.tagName).slice(0, 24), r: el.getBoundingClientRect() }));
    const out = boxes.filter(({ r }) => r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5).map((b) => b.name);
    const buttons = boxes.filter((b) => b.press);
    const over = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[i].el.contains(boxes[j].el) || boxes[j].el.contains(boxes[i].el)) continue;
      const [a, b] = [boxes[i].r, boxes[j].r];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) over.push(boxes[i].name + ' / ' + boxes[j].name);
    }
    const doc = document.documentElement;
    return { out, over, tiny: buttons.filter(({ r }) => Math.min(r.width, r.height) < 18).map((b) => b.name), scroll: doc.scrollWidth > innerWidth || doc.scrollHeight > innerHeight || document.body.scrollHeight > innerHeight,
      empty: ['balance', 'bet', 'win'].filter((name) => { const el = document.querySelector('[data-ui=' + name + ']'); return !el || !(el.dataset.value ?? el.textContent).trim(); }) };
  })()`;
  for (const [width, height, name] of SIZES) {
    problems = [];
    await open({}, { width, height });
    const found = await run(layout);
    await shot(`${width}x${height}-${name}`);
    const at = `${width}×${height} (${name})`;
    check(`${at}: the page does not scroll`, !found.scroll);
    check(`${at}: every control is inside the window`, found.out.length === 0, found.out.join(', '));
    check(`${at}: no control lies over another`, found.over.length === 0, found.over.join(', '));
    check(`${at}: buttons are large enough to press`, found.tiny.length === 0, found.tiny.join(', '));
    check(`${at}: balance, bet and win are shown`, found.empty.length === 0, found.empty.join(', '));
    await click('[data-ui=rules]');
    await sleep(200);
    const rules = await run(`(() => { const p = document.querySelector('.panel'); if (!p) return null; const r = p.getBoundingClientRect(); const b = p.querySelector('.panel-body'); const close = p.querySelector('.panel-actions button').getBoundingClientRect();
      return { inside: r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5, reach: close.bottom <= innerHeight + 0.5 && close.height > 0, scrolls: b.scrollHeight <= b.clientHeight || getComputedStyle(b).overflowY === 'auto' }; })()`);
    await shot(`${width}x${height}-${name}-rules`);
    check(`${at}: the rules open inside the window, can be read to the end and closed`, rules && rules.inside && rules.reach && rules.scrolls, JSON.stringify(rules));
    check(`${at}: no errors in the console`, problems.length === 0, problems.slice(0, 3).join(' | '));
  }
  const touch = await run(`[getComputedStyle(document.documentElement).touchAction, getComputedStyle(document.querySelector('[data-ui=spin]')).touchAction]`);
  check('A double tap does not zoom (touch-action)', touch.every((value) => value === 'none' || value === 'manipulation'), touch.join(', '));

  // ── Requests ───────────────────────────────────────────────────
  section('Session and requests');
  await open();
  const foreign = requests.filter((request) => /^https?:/.test(request.url) && new URL(request.url).host !== origin).map((request) => request.url);
  check('Only the game\'s own files and the RGS are requested', foreign.length === 0, foreign.slice(0, 4).join(', '));
  check('The session is authenticated once, before anything else', calls('/wallet/authenticate') === 1 && calls('/wallet/play') === 0);
  const config = (await rgs('/wallet/authenticate', { sessionID: 'probe' })).config;
  check('The bet starts at the RGS default (defaultBetLevel)', amount(await text('[data-ui=bet]')) === config.defaultBetLevel / 1e6, `${await text('[data-ui=bet]')} against ${config.defaultBetLevel / 1e6}`);
  const levels = [amount(await text('[data-ui=bet]'))];
  // A game may keep the bet buttons in a panel of its own.
  await click('[data-ui=bet-open]');
  await sleep(150);
  const stepped = async (name) => {
    const before = await text('[data-ui=bet]');
    return (await click(`[data-ui=${name}]`)) && (await text('[data-ui=bet]')) !== before;
  };
  for (let n = 0; n < 200 && (await stepped('bet-up')); n++) levels.push(amount(await text('[data-ui=bet]')));
  const top = levels.at(-1);
  for (let n = 0; n < 200 && (await stepped('bet-down')); n++) levels.unshift(amount(await text('[data-ui=bet]')));
  await click('[data-ui=bet-close]');
  const offered = config.betLevels.map((level) => level / 1e6);
  check('Every bet offered is one of the RGS bet levels, from the lowest to the highest', top === offered.at(-1) && levels[0] === offered[0] && levels.every((level) => offered.includes(level)), `shown ${levels.join(' ')}`);

  // ── A round ────────────────────────────────────────────────────
  section('Playing');
  await open({ sessionID: 'lose' });
  let before = amount(await text('[data-ui=balance]'));
  const bet = amount(await text('[data-ui=bet]'));
  await space();
  await until(`document.querySelector('[data-ui=spin][data-busy=true]')`, 3000);
  check('The space bar plays a round', calls('/wallet/play') === 1, `${calls('/wallet/play')} play requests`);
  check('The bet leaves the balance as the round starts', Math.abs(amount(await text('[data-ui=balance]')) - (before - bet)) < 1e-6, `${await text('[data-ui=balance]')}`);
  await space();
  await idle();
  check('Pressing again during a round does not bet twice', calls('/wallet/play') === 1, `${calls('/wallet/play')} play requests`);
  check('A round that wins nothing is not ended (no /wallet/end-round)', calls('/wallet/end-round') === 0);
  check('A losing round shows no win', amount(await text('[data-ui=win]')) === 0, await text('[data-ui=win]'));

  await open({ sessionID: 'win' });
  before = amount(await text('[data-ui=balance]'));
  await click('[data-ui=spin]');
  await sleep(300);
  await idle();
  const won = amount(await text('[data-ui=win]'));
  check('A winning round is ended once (/wallet/end-round)', calls('/wallet/end-round') === 1, `${calls('/wallet/end-round')} requests`);
  check('The win shown is added to the balance', won > 0 && Math.abs(amount(await text('[data-ui=balance]')) - (before - bet + won)) < 0.006, `balance ${await text('[data-ui=balance]')}, before ${before}, bet ${bet}, win ${won}`);

  await open({ sessionID: 'zero' });
  await click('[data-ui=spin]');
  await sleep(600);
  check('With too little balance no round is asked for, and the player is told', calls('/wallet/play') === 0 && Boolean(await run(`document.querySelector('.notice, .panel')?.textContent`)), `${calls('/wallet/play')} play requests`);

  // An open round is given back by authenticate: the game shows it, at the bet it was played with, and ends it.
  const resumed = `resume-${Date.now()}-win`;
  const first = await rgs('/wallet/authenticate', { sessionID: resumed });
  const other = first.config.betLevels.find((level) => level !== first.config.defaultBetLevel);
  await rgs('/wallet/play', { sessionID: resumed, amount: other, mode: 'base' });
  requests = [];
  await send('Page.navigate', { url: link({ sessionID: resumed }) });
  await until(`document.querySelector('[data-ui=spin]')`);
  await sleep(300);
  check('An unfinished round comes back with the bet it was played at', amount(await text('[data-ui=bet]')) === other / 1e6, `${await text('[data-ui=bet]')} against ${other / 1e6}`);
  await idle();
  check('The unfinished round is shown and ended, with no new bet', calls('/wallet/end-round') === 1 && calls('/wallet/play') === 0, `${calls('/wallet/end-round')} end-round, ${calls('/wallet/play')} play`);

  // ── Confirmations ──────────────────────────────────────────────
  section('Confirmations');
  await open();
  if (await click('[data-ui=autoplay]')) {
    await sleep(200);
    check('Autoplay asks before it starts', Boolean(await run(`document.querySelector('.panel')`)) && calls('/wallet/play') === 0);
    await click('.panel-actions .primary');
    await until(`document.querySelector('[data-ui=autoplay][aria-pressed="true"]')`, 4000);
    check('Autoplay starts after the confirmation', calls('/wallet/play') >= 1);
    await click('[data-ui=spin]');
    await idle();
    const played = calls('/wallet/play');
    await sleep(1500);
    check('Autoplay stops when asked', calls('/wallet/play') === played && played < 10, `${played} rounds, then ${calls('/wallet/play')}`);
  } else check('Autoplay asks before it starts', false, 'no autoplay button');

  for (const mode of config.gameModes.filter((m) => m.costMultiplier > 1)) {
    await open();
    const label = await run(`(() => { const bet = document.querySelector('[data-ui=bet]').textContent; for (const press of document.querySelectorAll('[data-ui=mode]')) { press.click(); const panel = document.querySelector('.panel'); if (!panel) continue; const text = panel.textContent; const price = (${amount.toString()})(bet) * ${mode.costMultiplier}; if (text.replace(/,/g, '').includes(price.toFixed(2))) return press.title + '|' + text; panel.querySelector('.panel-actions button').click(); } return ''; })()`);
    check(`Mode "${mode.mode}" (${mode.costMultiplier}×) asks before it is used and shows what it costs`, Boolean(label) && calls('/wallet/play') === 0, label ? '' : 'no button opens a confirmation with the price of this mode');
  }

  // ── Rules ──────────────────────────────────────────────────────
  section('Rules');
  await open();
  await click('[data-ui=rules]');
  await sleep(200);
  const rulesText = (await text('.panel')).replace(/\s+/g, ' ');
  const index = JSON.parse(readFileSync(join(root, 'math/publish/index.json'), 'utf8'));
  const summary = JSON.parse(readFileSync(join(root, 'src/game/math.json'), 'utf8'));
  check('The rules give the RTP', /RTP/i.test(rulesText) && summary.modes.every((mode) => rulesText.includes(`${mode.rtp.toFixed(2)}%`)), 'the RTP of every mode, with two decimals');
  check('The rules give the maximum win', summary.modes.every((mode) => rulesText.replace(/,/g, '').includes(String(mode.maxWin))), 'the maximum win of every mode');
  check('The rules name every mode and what it costs', index.modes.filter((mode) => mode.cost !== 1).every((mode) => rulesText.includes(`${mode.cost}×`) || rulesText.includes(`${mode.cost}x`)));
  check('The rules explain the controls', /space bar/i.test(rulesText) && /autoplay/i.test(rulesText));
  check('The rules carry the disclaimer on malfunctions', /malfunction/i.test(rulesText));

  // ── Sound ──────────────────────────────────────────────────────
  section('Sound');
  await open();
  if (await run(`!!document.querySelector('[data-ui=sound]')`)) {
    const mutedBefore = await run(`document.querySelector('[data-ui=sound]').getAttribute('aria-pressed')`);
    await click('[data-ui=sound]');
    const mutedAfter = await run(`document.querySelector('[data-ui=sound]').getAttribute('aria-pressed')`);
    check('There is one sound button and it switches everything off', mutedBefore !== mutedAfter && (await run(`document.querySelectorAll('[data-ui=sound]').length`)) === 1);
  } else {
    // The corners' settings: music and effects each have a chip that silences them; both off is every sound off.
    const pressed = () => run(`[...document.querySelectorAll('[data-ui=music], [data-ui=effects]')].map((chip) => chip.getAttribute('aria-pressed')).join()`);
    const before = await pressed();
    await click('[data-ui=music]');
    await click('[data-ui=effects]');
    const after = await pressed();
    const one = (await run(`document.querySelectorAll('[data-ui=music]').length === 1 && document.querySelectorAll('[data-ui=effects]').length === 1`)) === true;
    check('Music and effects each have one control, and the two switch every sound off', one && before === 'false,false' && after === 'true,true', `${before} → ${after}`);
  }

  // ── Currencies ─────────────────────────────────────────────────
  section('Currencies and languages');
  for (const [currency, test, say] of [['JPY', /^¥[\d,]+$/, 'no decimals'], ['EUR', /^€[\d,]+\.\d\d$/, 'two decimals'], ['BTC', /BTC/, 'its code'], ['XGC', /^(?!.*\$).*GC/, 'GC, never $'], ['XSC', /^(?!.*\$).*SC/, 'SC, never $']]) {
    await open({ currency, as: currency });
    const shown = (await text('[data-ui=balance]')).trim();
    check(`${currency} is written with ${say}`, test.test(shown), shown);
  }
  problems = [];
  await open({ lang: 'zz' });
  check('An unknown language falls back to English', (await run(`document.querySelector('[data-ui=rules]')?.getAttribute('aria-label')`)) === 'Game rules' && problems.length === 0);

  // ── Social casino ──────────────────────────────────────────────
  section('Social casino (Stake.us)');
  await open({ social: 'true', currency: 'XSC', as: 'XSC' });
  let words = await allText();
  await click('[data-ui=rules]');
  await sleep(200);
  words += `\n${await allText()}`;
  await click('.panel-actions button');
  const openers = '[data-ui=mode], [data-ui=autoplay], [data-ui=bet-open]';
  for (const press of await run(`[...document.querySelectorAll('${openers}')].map((_, i) => i)`)) {
    await run(`[...document.querySelectorAll('${openers}')][${press}].click()`);
    await sleep(120);
    words += `\n${await allText()}`;
    await run(`(document.querySelector('.panel-actions button') ?? document.querySelector('[data-ui=bet-close]'))?.click()`);
  }
  const bad = restricted(words);
  check('No restricted word is shown anywhere (bar, rules, confirmations)', bad.length === 0, bad.join(', '));

  // ── Replay ─────────────────────────────────────────────────────
  section('Replay');
  for (const mode of index.modes) {
    const events = await (await fetch(`http://${origin}/mock/events?mode=${mode.name}`)).json();
    const event = events.win ?? events.feature ?? events.bigWin;
    problems = [];
    await open({ replay: 'true', game: 'sample', version: '1', mode: mode.name, event: String(event), amount: '1000000' });
    const wallet = requests.filter((request) => /\/wallet\//.test(request.url)).length;
    const asked = requests.some((request) => request.url.includes(`/bet/replay/sample/1/${mode.name}/${event}`));
    check(`Replay of "${mode.name}": loads from /bet/replay with no session and no wallet request`, asked && wallet === 0 && Boolean(await run(`document.querySelector('[data-ui=replay-play]')`)), `${wallet} wallet requests`);
    await click('[data-ui=replay-play]');
    const done = await until(`(() => { const p = document.querySelector('[data-ui=replay-play]'); return p && !p.disabled; })()`, 90000);
    const shown = await text('.bar.replay [data-ui=win]');
    check(`Replay of "${mode.name}": plays to the end, shows the win and can be watched again`, done && /\d/.test(shown) && problems.length === 0, problems.slice(0, 2).join(' | '));
    if (mode === index.modes[0]) await shot('replay');
  }
  problems = [];
  await open({ replay: 'true', game: 'sample', version: '1', mode: 'base', event: '999999999' }, { ready: '.fatal, .panel, [data-ui=replay-play]' });
  check('A replay that cannot be found says so instead of a blank page', Boolean(await run(`document.querySelector('.fatal, .panel')?.textContent`)));
} finally {
  ws.close();
  chrome.kill();
  server.close();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.${failed.length ? '' : ' Screenshots are in .review/.'}`);
if (failed.length) {
  console.log(`\nTo fix before sending the game to review:\n${failed.map((f) => `  - ${f.rule}`).join('\n')}`);
  process.exit(1);
}
