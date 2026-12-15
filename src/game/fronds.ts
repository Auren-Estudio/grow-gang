/**
 * Foreground leaves (user, 2026-12-14): a bunch of leaves comes in at each bottom corner, in front of the room and the
 * board but behind the controls, out of focus and swaying, as if the camera stood among the plants. Pictures in
 * public/fronds/ (sources: auren-animator/prompts/slot-cogollos/fondo/hojas-*.png); the look is in fronds.css.
 */
import './fronds.css';

export function addFronds(game: HTMLElement | null) {
  if (!game || game.querySelector('.fronds')) return;
  const layer = document.createElement('div');
  layer.className = 'fronds';
  layer.setAttribute('aria-hidden', 'true');
  for (const side of ['left', 'right']) {
    const frond = document.createElement('i');
    frond.className = `frond ${side}`;
    layer.append(frond);
  }
  game.append(layer);
}

/** A breath of air through the leaves (user, 2026-12-14): when a spin starts, with the board's zoom (board.ts). */
export function gust() {
  for (const frond of document.querySelectorAll<HTMLElement>('#game .frond')) {
    frond.classList.remove('gust');
    // Restart the animation even if the last gust has not died down.
    void frond.offsetWidth;
    frond.classList.add('gust');
  }
}
