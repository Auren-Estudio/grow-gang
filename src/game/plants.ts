/**
 * The room's plants, alive (user, 2026-12-15): the four potted plants of the backdrop are pictures of their own, each
 * in three layers (back: stem and the leaves behind; middle: the side leaves; front: the nearest leaves and the bud),
 * laid over a backdrop that has only their pots (public/backdrop/grow-room.webp). Each layer sways from the top of the
 * pot on its own time, so the leaves cross one another and the plant has depth. Source pieces:
 * auren-animator/prompts/slot-cogollos/fondo/planta-*.png. Under the stage's canvas, placed with backdrop.ts; the look
 * is in plants.css.
 */
import { watchBackdrop } from './backdrop';
import './plants.css';

/** Each plant's box on the backdrop picture (the crop of its layers) and the top of its pot, which it sways from. */
const PLANTS = [
  { name: '1', x: 14, y: 397, width: 214, height: 207, base: { x: 122, y: 598 } },
  { name: '2', x: 192, y: 488, width: 130, height: 129, base: { x: 257, y: 611 } },
  { name: '3', x: 110, y: 126, width: 119, height: 116, base: { x: 168, y: 236 } },
  { name: '4', x: 1403, y: 490, width: 115, height: 109, base: { x: 1460, y: 593 } },
];
const LAYERS = ['atras', 'medio', 'delante'];

export function addPlants(stage: HTMLElement | null) {
  if (!stage || stage.querySelector('.plant')) return;
  const plants = PLANTS.map((plant, i) => {
    const el = document.createElement('div');
    el.className = 'plant';
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--ox', `${(((plant.base.x - plant.x) / plant.width) * 100).toFixed(1)}%`);
    el.style.setProperty('--oy', `${(((plant.base.y - plant.y) / plant.height) * 100).toFixed(1)}%`);
    // Each plant starts its sway at another point, so the room never moves in step.
    el.style.setProperty('--d', `${(-i * 1.7).toFixed(1)}s`);
    el.innerHTML = LAYERS.map((layer) => `<i class="${layer}" style="background-image:url('/backdrop/plants/${plant.name}-${layer}.webp')"></i>`).join('');
    return { plant, el };
  });
  // Over the backdrop and the leaf sign's dimmed room (neons.ts), under everything else in the stage.
  const room = stage.querySelector('.neon-room');
  if (room) room.after(...plants.map(({ el }) => el));
  else stage.prepend(...plants.map(({ el }) => el));
  watchBackdrop(stage, (map) => {
    for (const { plant, el } of plants) {
      el.style.left = `${(map.x(plant.x) - stage.offsetLeft).toFixed(1)}px`;
      el.style.top = `${(map.y(plant.y) - stage.offsetTop).toFixed(1)}px`;
      el.style.width = `${(plant.width * map.scale).toFixed(1)}px`;
      el.style.height = `${(plant.height * map.scale).toFixed(1)}px`;
    }
  });
}
