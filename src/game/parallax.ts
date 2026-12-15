/**
 * Depth (user, 2026-12-14): the camera leans a little towards the pointer, or drifts slowly by itself when there is
 * none (a phone), and the foreground leaves shift against it (fronds.css), while the room, its lamp and the board stay
 * put (the user wants the board still). `lean` is -1 to 1 each way, eased; the page gets it as --px and --py. Still
 * when the player asks for less motion.
 */
export const lean = { x: 0, y: 0 };

export function startParallax(game: HTMLElement | null) {
  if (!game || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = { x: 0, y: 0 };
  let pointerAt = -1e9;
  addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    target.x = Math.max(-1, Math.min(1, (event.clientX / innerWidth) * 2 - 1));
    target.y = Math.max(-1, Math.min(1, (event.clientY / innerHeight) * 2 - 1));
    pointerAt = performance.now();
  });
  const step = (now: number) => {
    // A few seconds after the pointer last moved (or with none at all), a slow figure-of-eight drift takes over.
    if (now - pointerAt > 4000) {
      const t = now / 1000;
      target.x = Math.sin(t * 0.21) * 0.45;
      target.y = Math.sin(t * 0.13) * 0.3;
    }
    lean.x += (target.x - lean.x) * 0.04;
    lean.y += (target.y - lean.y) * 0.04;
    game.style.setProperty('--px', lean.x.toFixed(4));
    game.style.setProperty('--py', lean.y.toFixed(4));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
