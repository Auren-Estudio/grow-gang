/**
 * THE LOADING SCREEN: the grow room out of focus behind a pot whose seedling grows through its three stages (the
 * plant symbol's own pictures, prompts/slot-cogollos/simbolos-neon/plant-*.png) as the art comes in, a bar of the
 * keys' plastic filling with the spin key's lime, the Grow Gang logo over it and the studio's name under it all. Pollen drifts up through the light.
 *
 * Everything follows the engine's `--p` (0 to 1) in loading.css: no code runs while it loads. Only small pictures
 * are fetched for it (public/loading/, about 125 KB with the logo and the lettering's atlas).
 *
 * The logo is the in-game animated one (auren-animator projects/grow_slot/logo/grow_gang) flattened at rest into one
 * picture, public/loading/logo.webp: the engine is not loaded yet to play it. Remake it when the logo's art changes.
 */
import { write } from './font';
import './loading.css';

/** Where each mote of pollen rises (% across), how big it is, how long it takes and how far into its rise it starts. */
const MOTES: [x: number, size: number, seconds: number, delay: number][] = [
  [6, 3.2, 11, -2], [14, 2.2, 9, -7], [21, 4.1, 13, -4], [29, 2.6, 10, -9], [37, 1.8, 8, -1], [44, 3.4, 12, -6],
  [53, 2.1, 9.5, -3], [61, 3.8, 11.5, -10], [68, 2.4, 8.5, -5], [76, 3, 12.5, -8], [83, 2, 10.5, -2.5], [91, 3.6, 9, -6.5],
];

const el = (tag: string, className: string) => Object.assign(document.createElement(tag), { className });

export function dressLoading(box: HTMLElement, words: { title: string; loading: string }) {
  box.classList.add('grow-loading');

  const room = el('div', 'gl-room');
  const motes = el('div', 'gl-motes');
  for (const [x, size, seconds, delay] of MOTES) {
    const mote = el('i', '');
    mote.style.cssText = `--x:${x}%;--s:${size};--d:${seconds}s;--t:${delay}s`;
    motes.append(mote);
  }
  for (const node of [room, motes]) node.setAttribute('aria-hidden', 'true');

  const title = el('img', 'gl-title') as HTMLImageElement;
  title.src = 'loading/logo.webp';
  title.alt = words.title;
  title.decoding = 'async';

  const plant = el('div', 'gl-plant');
  plant.setAttribute('aria-hidden', 'true');
  plant.append(el('div', 'gl-light'));
  for (const stage of [1, 2, 3]) {
    const picture = el('img', `gl-sprout gl-s${stage}`) as HTMLImageElement;
    picture.src = `loading/plant-${stage}.webp`;
    picture.alt = '';
    picture.decoding = 'async';
    plant.append(picture);
  }

  const bar = el('div', 'gl-bar');
  bar.setAttribute('aria-hidden', 'true');
  bar.append(el('div', 'gl-fill'));

  // «Loading…»: the sheets have no ellipsis, so three full stops.
  const word = el('div', 'gl-word');
  write(word, words.loading.toUpperCase().replace('…', '...'));

  const studio = el('img', 'gl-studio') as HTMLImageElement;
  studio.src = 'loading/auren.webp';
  studio.alt = 'Auren Studio';

  box.append(room, motes, title, plant, bar, word, studio);
}
