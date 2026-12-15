/**
 * The string of fairy lights round the shelf on the right (user, 2026-12-15): each bulb painted in the backdrop gets a
 * warm glow of its own laid over it, which twinkles on its own time, so the string shimmers. Under the stage's canvas,
 * over the backdrop, placed with backdrop.ts. The look is in lights.css.
 */
import { watchBackdrop } from './backdrop';
import './lights.css';

/** The bulbs on the backdrop picture (found by their colour in public/backdrop/grow-room.webp). */
const BULBS: [number, number][] = [
  [1564, 347], [1302, 348], [1439, 348], [1423, 354], [1331, 355], [1465, 355], [1398, 356], [1497, 356], [1532, 356],
  [1365, 358], [1289, 361], [1583, 361], [1590, 379], [1279, 382], [1585, 410], [1283, 418], [1592, 440], [1280, 457],
  [1583, 468], [1289, 491], [1583, 491], [1591, 509], [1281, 513], [1284, 549], [1586, 549], [1593, 584], [1280, 585],
  [1584, 609], [1289, 610], [1289, 636], [1583, 636],
];

export function addLights(stage: HTMLElement | null) {
  if (!stage || stage.querySelector('.bulbs')) return;
  const box = document.createElement('div');
  box.className = 'bulbs';
  box.setAttribute('aria-hidden', 'true');
  // A steady seed, so the string twinkles the same way on every load.
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const bulbs = BULBS.map(() => {
    const bulb = document.createElement('i');
    bulb.style.setProperty('--t', `${(2.4 + random() * 3.2).toFixed(2)}s`);
    bulb.style.setProperty('--d', `${(-random() * 6).toFixed(2)}s`);
    box.append(bulb);
    return bulb;
  });
  stage.prepend(box);
  watchBackdrop(stage, (map) => {
    box.style.setProperty('--s', map.scale.toFixed(4));
    BULBS.forEach(([x, y], i) => {
      bulbs[i].style.left = `${(map.x(x) - stage.offsetLeft).toFixed(1)}px`;
      bulbs[i].style.top = `${(map.y(y) - stage.offsetTop).toFixed(1)}px`;
    });
  });
}
