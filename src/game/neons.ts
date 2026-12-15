/**
 * The room's two neon signs (user, 2026-12-14): the green leaf at the top left and the purple THC formula at the top
 * right. The backdrop has their tubes switched off; each lit sign is a picture of its own laid over it in its very
 * place (public/backdrop/neon-*.webp, cut from auren-animator/prompts/slot-cogollos/fondo/neon-hoja.png and
 * neon-formula-completa.png), so a sign can hum, throw its glow on the wall and, now and then, flicker out for a
 * moment. Under the stage's canvas, over the backdrop. The look is in neons.css.
 */
import { watchBackdrop } from './backdrop';
import './neons.css';

/** Each sign's box on the backdrop picture: the crop its picture was cut to. */
const SIGNS = [
  { name: 'leaf', x: 14, y: 59, width: 128, height: 220, reach: { width: 650, height: 550 } },
  { name: 'formula', x: 1274, y: 133, width: 348, height: 142, reach: { width: 500, height: 400 } },
];

export function addNeons(stage: HTMLElement | null) {
  if (!stage || stage.querySelector('.neon')) return;
  const signs = SIGNS.map((sign) => {
    const el = document.createElement('i');
    el.className = `neon ${sign.name}`;
    el.setAttribute('aria-hidden', 'true');
    // The light the sign throws is painted into the backdrop, and its colour is on the tray's rim too, so when the sign
    // dips a layer takes some of that light away at the same beat: for the formula, darker round the sign (its
    // `reach`, a radius); for the leaf, the green drained from the tray's rim (the room's own is .neon-room). Over the
    // board but not its cells (board.ts says where they are), under the controls.
    const dark = document.createElement('i');
    dark.className = `neon-dark ${sign.name}`;
    dark.setAttribute('aria-hidden', 'true');
    return { sign, el, dark };
  });
  // The room as it looks with the leaf sign dimmed (its green spill taken out of the backdrop, made by
  // auren-animator/prompts/slot-cogollos/fondo/leaf-off.mjs): laid over the backdrop, it shows as the sign dips.
  const room = document.createElement('i');
  room.className = 'neon-room leaf';
  room.setAttribute('aria-hidden', 'true');
  stage.prepend(room, ...signs.map(({ el }) => el));
  // Under the foreground leaves: they are nearer than the room, out of the signs' light.
  const game = stage.parentElement;
  for (const { dark } of signs) game?.insertBefore(dark, game.querySelector('.fronds'));
  watchBackdrop(stage, (map) => {
    for (const { sign, el, dark } of signs) {
      // The stage is the signs' own box here, so its offset is taken off again.
      el.style.left = `${(map.x(sign.x) - stage.offsetLeft).toFixed(1)}px`;
      el.style.top = `${(map.y(sign.y) - stage.offsetTop).toFixed(1)}px`;
      el.style.width = `${(sign.width * map.scale).toFixed(1)}px`;
      el.style.height = `${(sign.height * map.scale).toFixed(1)}px`;
      el.style.setProperty('--s', map.scale.toFixed(4));
      dark.style.setProperty('--cx', `${map.x(sign.x + sign.width / 2).toFixed(1)}px`);
      dark.style.setProperty('--cy', `${map.y(sign.y + sign.height / 2).toFixed(1)}px`);
      dark.style.setProperty('--rw', `${(sign.reach.width * map.scale).toFixed(1)}px`);
      dark.style.setProperty('--rh', `${(sign.reach.height * map.scale).toFixed(1)}px`);
    }
  });
}
