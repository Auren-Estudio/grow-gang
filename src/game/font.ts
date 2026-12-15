/**
 * THE GAME'S OWN LETTERING: low-poly, white (the interface, the board's values) and gold (prizes). Generated as four
 * sheets (auren-animator/prompts/slot-cogollos/fuente-chatgpt.md) and packed by `node scripts/font.mjs` into
 * public/ui/font-white.webp and font-gold.webp, with the same place for every sign in both (font.json).
 *
 * On the canvas: `Lettering`, a row of sprites cut from the atlas. In the page: `write`, a row of <i> showing the
 * atlas as background, used here to dress the engine's balance, win and bet (`dressFigures`).
 *
 * The sheets hold digits, capitals and the signs of most amounts. Anything else (₽, ₹, zł, a lowercase letter, which
 * is written as its capital) falls back to the page's type in the sheet's colours.
 */
import { Container, ImageSource, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import font from './font.json';
import './font.css';

export type Colour = 'white' | 'gold';
type Glyph = [x: number, y: number, w: number, h: number, top: number];

const GLYPHS = font.glyphs as unknown as Record<string, Glyph>;
/** How tall a digit or a capital is in the atlas: every measure here is against it. */
const HEIGHT = font.height;
const [ATLAS_W, ATLAS_H] = font.atlas;
/** The signs overlap a little: their thick outlines would leave them too far apart. */
const KERN = 0.07;
/** A space, against the height of a digit. */
const SPACE = 0.32;
// Relative: Stake serves the game from a folder.
const URL: Record<Colour, string> = { white: 'ui/font-white.webp', gold: 'ui/font-gold.webp' };
const FALLBACK: Record<Colour, { fill: number; stroke: number }> = { white: { fill: 0xffffff, stroke: 0x1d1428 }, gold: { fill: 0xffc93a, stroke: 0x1d1428 } };

const glyphOf = (sign: string): Glyph | undefined => GLYPHS[sign] ?? GLYPHS[sign.toUpperCase()];

const textures = new Map<Colour, Map<string, Texture>>();

/** Fetches both atlases, once, before the board draws its first figure. */
export async function loadFont() {
  await Promise.all((['white', 'gold'] as Colour[]).map(async (colour) => {
    const response = await fetch(URL[colour]);
    if (!response.ok) throw new Error(`Font ${URL[colour]} (${response.status})`);
    const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' });
    // Mipmapped: the figures are drawn from a sixth of their size up to their full size, and stay smooth all the way.
    const source = new ImageSource({ resource: bitmap, alphaMode: 'premultiplied-alpha', autoGenerateMipmaps: true, scaleMode: 'linear' });
    textures.set(colour, new Map(Object.entries(GLYPHS).map(([sign, [x, y, w, h]]) => [sign, new Texture({ source, frame: new Rectangle(x, y, w, h) })])));
  }));
  // The page's figures start loading too.
  for (const url of Object.values(URL)) new Image().src = url;
}

/**
 * A line of the lettering on the canvas. `size` is how tall its digits are; it is centred on its position (anchor
 * 0.5, 0.5 by default). Its sprites are reused from one text to the next.
 */
export class Lettering extends Container {
  private readonly line = new Container();
  private readonly pool: Sprite[] = [];
  private readonly spare: Text[] = [];
  private shown = '';
  private colour: Colour;

  constructor(options: { colour?: Colour; size?: number; anchor?: number; anchorY?: number } = {}) {
    super();
    this.colour = options.colour ?? 'white';
    this.anchorX = options.anchor ?? 0.5;
    this.anchorY = options.anchorY ?? 0.5;
    this.line.scale.set((options.size ?? HEIGHT) / HEIGHT);
    this.addChild(this.line);
  }

  private readonly anchorX: number;
  private readonly anchorY: number;

  get size() {
    return this.line.scale.y * HEIGHT;
  }

  set size(px: number) {
    this.line.scale.set(px / HEIGHT);
  }

  get text() {
    return this.shown;
  }

  set text(value: string) {
    if (value === this.shown) return;
    this.shown = value;
    this.draw();
  }

  /** The other colour, keeping the text. */
  setColour(colour: Colour) {
    if (colour === this.colour) return;
    this.colour = colour;
    this.draw();
  }

  private draw() {
    const atlas = textures.get(this.colour);
    for (const sprite of this.pool) sprite.visible = false;
    for (const text of this.spare) text.visible = false;
    if (!atlas) return;
    let x = 0;
    let used = 0;
    let typed = 0;
    for (const sign of this.shown) {
      const glyph = glyphOf(sign);
      if (sign === ' ') {
        x += HEIGHT * SPACE;
        continue;
      }
      if (!glyph) {
        let text = this.spare[typed];
        if (!text) {
          text = new Text({ text: '', style: { fontFamily: 'system-ui, sans-serif', fontSize: HEIGHT * 0.9, fontWeight: '900', fill: FALLBACK[this.colour].fill, stroke: { color: FALLBACK[this.colour].stroke, width: HEIGHT * 0.12 } } });
          this.spare.push(text);
          this.line.addChild(text);
        }
        typed++;
        text.style.fill = FALLBACK[this.colour].fill;
        text.text = sign;
        text.visible = true;
        text.position.set(x, HEIGHT - text.height * 0.92);
        x += text.width - HEIGHT * KERN;
        continue;
      }
      let sprite = this.pool[used];
      if (!sprite) {
        sprite = new Sprite();
        this.pool.push(sprite);
        this.line.addChild(sprite);
      }
      used++;
      sprite.texture = atlas.get(GLYPHS[sign] ? sign : sign.toUpperCase())!;
      sprite.visible = true;
      sprite.position.set(x, glyph[4]);
      x += glyph[2] - HEIGHT * KERN;
    }
    const width = Math.max(0, x + HEIGHT * KERN);
    this.line.pivot.set(width * this.anchorX, HEIGHT * this.anchorY);
  }
}

/** Writes `text` into a page element in the lettering. Its font-size is the height of the digits. */
export function write(el: HTMLElement, text: string, colour: Colour = 'white') {
  const key = `${colour}:${text}`;
  if (el.dataset.lettering === key) return;
  el.dataset.lettering = key;
  el.classList.add('lettering');
  const em = (px: number) => `${(px / HEIGHT).toFixed(4)}em`;
  const parts: Node[] = [];
  // The text itself stays, hidden from sight, for screen readers and anything reading the element's text.
  const said = document.createElement('span');
  said.className = 'said';
  said.textContent = text;
  parts.push(said);
  let typed = '';
  const flush = () => {
    if (!typed) return;
    const b = document.createElement('b');
    b.className = colour;
    b.textContent = typed;
    b.setAttribute('aria-hidden', 'true');
    parts.push(b);
    typed = '';
  };
  for (const sign of text) {
    const glyph = glyphOf(sign);
    if (!glyph && sign.trim()) {
      typed += sign;
      continue;
    }
    flush();
    const i = document.createElement('i');
    i.setAttribute('aria-hidden', 'true');
    if (!glyph) {
      i.className = 'gap';
      parts.push(i);
      continue;
    }
    const [x, y, w, h, top] = glyph;
    i.style.cssText = `width:${em(w)};height:${em(h)};margin-top:${em(top)};background-image:url(${URL[colour]});background-size:${em(ATLAS_W)} ${em(ATLAS_H)};background-position:${em(-x)} ${em(-y)}`;
    parts.push(i);
  }
  flush();
  el.replaceChildren(...parts);
}

/**
 * Balance, win and bet in the lettering. The engine writes them as text (and in data-value) whenever they change;
 * each time, the text is redrawn here. The win is gold.
 */
/** What the shop shows in the game's lettering, and in which colour. */
const SHOP: [string, Colour][] = [
  ['.shop .shop-title', 'white'],
  ['.shop .shop-card h3', 'white'],
  ['.shop .shop-mode b', 'white'],
  ['.shop .mode.buy > span', 'white'],
  ['.shop output.price', 'gold'],
  ['.shop footer output', 'white'],
  ['.panel output.confirm-price', 'gold'],
  ['.panel:has(.confirm-price) > h2', 'white'],
  ['.panel:has(.confirm-price) .panel-actions button > span', 'white'],
];

export function dressFigures(root: ParentNode = document) {
  const dressed = new WeakSet<HTMLElement>();
  const redraw = (el: HTMLElement) => {
    const value = el.dataset.value ?? el.textContent ?? '';
    write(el, value, el.dataset.ui === 'win' ? 'gold' : 'white');
  };
  const dress = () => {
    for (const el of root.querySelectorAll<HTMLElement>('.bar [data-ui=balance], .bar [data-ui=win], .bar [data-ui=bet]')) {
      if (dressed.has(el)) continue;
      dressed.add(el);
      redraw(el);
      // The engine replaces the text; drawn again only when its value really changed (our own redraw changes it too).
      // Only when the engine has written over our drawing (its text replaces our children): our own redraw leaves a
      // `.said` in place and must not start another (a replay's win has no data-value: comparing values looped).
      new MutationObserver(() => {
        if (el.querySelector(':scope > .said')) return;
        delete el.dataset.lettering;
        redraw(el);
      }).observe(el, { childList: true });
    }
  };
  // The spins left of an autoplay, written by the engine on the spin key each time they change.
  let spinWatched = false;
  const dressSpin = () => {
    const spin = root.querySelector<HTMLElement>('.bar [data-ui=spin]');
    if (!spin || spinWatched) return;
    spinWatched = true;
    const letter = () => {
      const left = spin.querySelector<HTMLElement>('output.left');
      if (left && !left.querySelector('.said')) write(left, left.dataset.value ?? left.textContent ?? '', 'white');
    };
    letter();
    new MutationObserver(letter).observe(spin, { childList: true });
  };
  // The amounts and numbers of spins in the engine's lists (bet, autoplay), built each time a list opens.
  const dressLists = () => {
    for (const span of root.querySelectorAll<HTMLElement>('.bar .popup.sheet .choice > span:not(.lettering)')) write(span, span.textContent ?? '', 'white');
    // The bonus shop and its confirmation: titles and names in white, prices in gold. The engine writes over some
    // of them as the bet or the balance changes: drawn again whenever our hidden `.said` is gone.
    for (const [selector, colour] of SHOP) {
      for (const el of root.querySelectorAll<HTMLElement>(selector)) {
        if (el.querySelector(':scope > .said')) continue;
        delete el.dataset.lettering;
        write(el, el.dataset.value ?? el.textContent ?? '', colour);
      }
    }
  };
  new MutationObserver(dressLists).observe(document.body, { childList: true, subtree: true });
  dress();
  dressSpin();
  // The engine builds the bar after the board.
  const watch = new MutationObserver(() => {
    dress();
    dressSpin();
    if (root.querySelectorAll('.bar [data-ui=balance], .bar [data-ui=win], .bar [data-ui=bet]').length >= 3) watch.disconnect();
  });
  watch.observe(document.body, { childList: true, subtree: true });
}
