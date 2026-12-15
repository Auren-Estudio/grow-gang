/**
 * Haze (user, 2026-12-14): a faint smoke drifting across the room, in front of the backdrop and behind the board, so
 * the room has air in it. Drawn in HTML inside the stage, under its canvas; the look is in haze.css.
 */
import './haze.css';

export function addHaze(stage: HTMLElement | null) {
  if (!stage || stage.querySelector('.haze')) return;
  const haze = document.createElement('div');
  haze.className = 'haze';
  haze.setAttribute('aria-hidden', 'true');
  haze.innerHTML = '<i class="puff a"></i><i class="puff b"></i><i class="puff c"></i>';
  stage.prepend(haze);
}
