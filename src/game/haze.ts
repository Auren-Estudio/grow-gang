/**
 * THE HOTBOX'S SMOKE (user, 2026-12-16: "que la sala se vea como con humo, como si alguien estuviera fumando"): while
 * that bonus is played the room behind the tray fills with a haze, thicker towards the ceiling, in slow banks that
 * drift and never repeat one another. Over the backdrop and under the game's canvas, so the tray and its symbols stay
 * clean. Shown while #game has `data-hotbox` (board.ts sets it); the look is in haze.css.
 */
import './haze.css';

const BANKS = 6;

export function addHaze(stage: HTMLElement | null) {
  if (!stage || stage.querySelector('.haze')) return;
  const haze = document.createElement('div');
  haze.className = 'haze';
  haze.setAttribute('aria-hidden', 'true');
  haze.innerHTML = '<i></i>'.repeat(BANKS);
  // First in the stage: under its canvas.
  stage.prepend(haze);
}
