/**
 * THE START SCREEN: what the game shows between the loading screen and the first spin (user, 2026-12-16). The logo,
 * three cards that explain the game and «TAP TO CONTINUE», over the grow room out of focus. It stays until the
 * player taps, or presses Space or Enter.
 *
 * Laid out after the reference the user gave (same day): three cards of about a quarter of the screen each, nearly
 * square. The two bonuses and the features have their title on top and two rows, each a small plaque over a tray
 * with a sum in pictures; the most a round wins has its object on top, the title across the middle and the words
 * under it.
 *
 * The whole screen is one sheet of a fixed design size (SHEET), scaled to the window, so it reads the same at
 * every size. The card, its neon tube, the plaques, the tray, the arrow and the plus are drawn art (public/intro/,
 * asked for in auren-animator's prompts/slot-cogollos/pantalla-inicio-chatgpt.md).
 *
 * Its numbers are math.json's, its words texts.ts's (with their social versions); titles and figures are in the
 * game's lettering (font.ts). Nothing moves by code: the cards come in and their pictures float in intro.css.
 * A round that starts by itself (one resumed after a reload) takes the screen away at once.
 */
import { Application } from 'pixi.js';
import type { GameTools } from '../engine';
import { AnimSprite, loadAsset } from '../engine/vandal';
import { write } from './font';
import math from './math.json';
import type { Key } from './texts';
import './intro.css';

/** The sheet's design size, wide and upright (intro.css lays it out in these pixels). */
const SHEET = { wide: [1200, 675], tall: [700, 1070] } as const;

/**
 * The logo is the game's animated one (Vandal: logo/grow_gang; logo.ts has its measures): it comes in with `intro`
 * and floats on `idle` (user, 2026-12-16). It is drawn on a small canvas of its own, over the still picture the
 * loading screen uses, which stays as it is until the animated one is ready (and for good with reduced motion).
 * `scale`: canvas pixels per design pixel, so it stays sharp when the sheet is drawn large.
 */
const LOGO = { art: { x: 219, y: 102, width: 1098, height: 820 }, canvas: { width: 1536, height: 1024 }, exportScale: 0.6, scale: 2 };

/**
 * How the logo's own canvas is put away: its view goes, and nothing else. A plain `true` also empties the pools
 * every Pixi renderer shares, and the game's own scene went blank the moment the start screen closed (2026-12-16).
 */
const TIDY = { removeView: true, releaseGlobalResources: false };

const el = <T extends keyof HTMLElementTagNameMap>(tag: T, className = '') => Object.assign(document.createElement(tag), { className });
const picture = (src: string, className = '') => {
  const img = el('img', className);
  img.src = src;
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  return img;
};
const lettered = <T extends keyof HTMLElementTagNameMap>(tag: T, className: string, text: string, colour: 'white' | 'gold' = 'white') => {
  const node = el(tag, className);
  write(node, text.toUpperCase(), colour);
  return node;
};
const group = (className: string, ...children: Node[]) => {
  const node = el('div', className);
  node.append(...children);
  return node;
};

export function addIntro(page: HTMLElement | null, tools: GameTools<Key>): { close(atOnce?: boolean): void } {
  if (!page || tools.replay) return { close() {} };
  const { t } = tools;
  // Two clouds and what they are worth together: the two smallest there are.
  const [a, b] = [...math.bubble.values].sort((x, y) => x - y);
  const plant = Math.max(...math.pan.prizes);
  const max = math.maxWin.toLocaleString('en');

  const box = el('div', 'intro');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', t('introGo'));
  const room = el('div', 'intro-room');
  room.setAttribute('aria-hidden', 'true');

  const card = (name: string, ...parts: Node[]) => {
    const section = el('section', 'intro-card');
    section.dataset.card = name;
    // The leaves behind its corner, a piece of their own so they can sway.
    section.append(picture('intro/hojas.webp', 'intro-leaves'), ...parts);
    return section;
  };
  const words = (text: string) => Object.assign(el('p'), { textContent: text });
  const cloud = (n: number) => group('intro-cloud', picture('intro/smoke.webp'), lettered('b', '', t('times', { n })));
  const plus = () => picture('intro/mas.webp', 'intro-sign');
  const arrow = () => picture('intro/flecha.webp', 'intro-arrow');

  // The two bonuses and how many sacks start each (user, 2026-12-16; it took the place of a card that only said
  // that sacks start a bonus):
  // Grow Room with its bong, Hotbox with its clouds that stay.
  const sacks = (n: number) => group('intro-sacks', picture('intro/scatter.webp'), lettered('b', '', t('times', { n }), 'gold'));
  const starts = Object.fromEntries(Object.entries(math.scatter.starts).map(([n, name]) => [name, Number(n)])) as Record<string, number>;
  const games = card(
    'games',
    lettered('h3', 'intro-plaque', t('introGames')),
    lettered('h4', 'intro-label', t('bonusGrowRoom')),
    group('intro-tray', sacks(starts.grow_room), arrow(), picture('intro/bong.webp', 'intro-bong')),
    lettered('h4', 'intro-label', t('bonusHotbox')),
    group('intro-tray', sacks(starts.hotbox), arrow(), group('intro-stuck', picture('intro/smoke.webp'), picture('intro/smoke.webp'), picture('intro/smoke.webp'))),
  );
  // Two sums in pictures: clouds add up, and a seedling grows into its prize.
  const features = card(
    'features',
    lettered('h3', 'intro-plaque', t('introFeatures')),
    lettered('h4', 'intro-label', t('introSmoke')),
    group('intro-tray', cloud(a), plus(), cloud(b), arrow(), cloud(a + b)),
    lettered('h4', 'intro-label', t('introSeedling')),
    group('intro-tray', picture('loading/plant-1.webp', 'small'), arrow(), group('intro-grown', picture('loading/plant-3.webp'), lettered('b', '', t('prize', { n: plant }), 'gold'))),
  );
  // The most a round wins.
  const [before, after] = t('introMaxText', { max: '|' }).split('|');
  const most = card(
    'max',
    group('intro-art intro-bud', picture('intro/golden_bud.webp')),
    lettered('h3', 'intro-plaque', t('introMax')),
    group('intro-most', words(before.trim()), lettered('output', '', t('prize', { n: max }), 'gold'), words((after ?? '').replace(/^×/, '').trim())),
  );

  const go = lettered('button', 'intro-go', t('introGo'));
  go.type = 'button';
  const still = picture('loading/logo.webp', '');
  const logo = group('intro-logo', still);
  const sheet = group('intro-sheet', logo, group('intro-cards', games, features, most), go);
  box.append(room, sheet);
  page.append(box);
  page.classList.add('has-intro');

  // The sheet fits the window whole, wide or upright.
  const fit = () => {
    const { width, height } = box.getBoundingClientRect();
    if (!width || !height) return;
    const shape = height > width ? 'tall' : 'wide';
    const [w, h] = SHEET[shape];
    sheet.dataset.shape = shape;
    sheet.style.setProperty('--k', String(Math.min(width / w, height / h)));
  };
  const watch = new ResizeObserver(fit);
  watch.observe(box);
  fit();

  let open = true;
  let stage: Application | null = null;
  const animate = async () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { art, canvas } = LOGO;
    // As large as the still picture is laid out, in the sheet's own pixels.
    const [width, height] = [logo.offsetHeight * (art.width / art.height), logo.offsetHeight];
    const app = new Application();
    await app.init({ width: width * LOGO.scale, height: height * LOGO.scale, backgroundAlpha: 0, antialias: true, sharedTicker: true });
    const asset = await loadAsset('assets/logo/grow_gang', 'grow_gang', LOGO.exportScale);
    if (!open) return app.destroy(TIDY);
    stage = app;
    const sprite = new AnimSprite(asset.doc, asset.textures);
    // The rig's origin is the canvas' bottom centre: the art's box fills the view.
    const k = (width * LOGO.scale) / art.width;
    sprite.scale.set(k);
    sprite.position.set((canvas.width / 2 - art.x) * k, (canvas.height - art.y) * k);
    sprite.onComplete = (name) => name !== 'idle' && sprite.play('idle', { loop: true, mix: 0.2 });
    sprite.play('intro');
    app.stage.addChild(sprite);
    app.canvas.setAttribute('aria-hidden', 'true');
    logo.append(app.canvas);
    logo.classList.add('live');
  };
  void animate().catch(() => {});
  const keys = (event: KeyboardEvent) => {
    if (event.code !== 'Space' && event.code !== 'Enter') return;
    // The key only takes the screen away: it must not reach the spin as well.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) close();
  };
  function close(atOnce = false) {
    if (!open) return;
    open = false;
    window.removeEventListener('keydown', keys, true);
    page!.classList.remove('has-intro');
    const gone = () => (watch.disconnect(), box.remove(), stage?.destroy(TIDY));
    if (atOnce || matchMedia('(prefers-reduced-motion: reduce)').matches) return gone();
    box.classList.add('out');
    box.addEventListener('animationend', (event) => event.target === box && gone());
  }
  window.addEventListener('keydown', keys, true);
  box.addEventListener('click', () => close());
  go.focus({ preventScroll: true });
  return { close };
}
