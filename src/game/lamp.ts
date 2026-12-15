/**
 * The lamp at the top right of the room (user, 2026-12-14): it hangs from the ceiling and swings a little, its bulb
 * flickers now and then, and it casts a cone of light downwards. The backdrop is drawn without it
 * (public/backdrop/grow-room.webp) and the lamp is a picture of its own laid in the very place it had
 * (public/backdrop/lampara.webp, cut from auren-animator/prompts/slot-cogollos/fondo/lampara.png), placed with
 * backdrop.ts. The look is in lamp.css.
 */
import { watchBackdrop } from './backdrop';
import './lamp.css';

/** Where the cable meets the ceiling on the backdrop picture (the swing's pivot); the bulb, below it. */
const PIVOT = { x: 1547, y: 0 };
/** The bulb: its width, and how far below the pivot its middle is (backdrop pixels; lamp.css uses the same). */
const BULB_WIDTH = 50;

export function addLamp(stage: HTMLElement | null) {
  const game = stage?.parentElement;
  if (!stage || !game || game.querySelector('.lamp')) return;
  // Two layers that swing together: the shade, and its light, which lightens what is under it (a blend that would not
  // reach the room if the light were inside the swinging shade).
  const lamp = document.createElement('div');
  lamp.className = 'lamp';
  lamp.setAttribute('aria-hidden', 'true');
  lamp.innerHTML = '<i class="lamp-shade"></i>';
  const light = document.createElement('div');
  light.className = 'lamp lamp-light';
  light.setAttribute('aria-hidden', 'true');
  // Dust in the cone: specks at set places inside it (in bulbs from the bulb, the cone widening as it falls), each
  // drifting and glinting at its own pace.
  const motes = Array.from({ length: 16 }, (_, i) => {
    const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
    const down = 1.2 + r(1) * 8;
    const across = (r(2) * 2 - 1) * (2.2 + 0.5 * down) * 0.8;
    return `<b class="mote" style="--mx:${across.toFixed(2)};--my:${down.toFixed(2)};--t:${(5 + r(3) * 6).toFixed(1)}s;--d:${(-r(4) * 10).toFixed(1)}s;--z:${(0.6 + r(5) * 0.8).toFixed(2)}"></b>`;
  }).join('');
  light.innerHTML = `<i class="lamp-glow">${motes}</i>`;
  // Two flies round the bulb (user, 2026-12-14), over the light so they show dark against it.
  const flies = document.createElement('div');
  flies.className = 'lamp lamp-flies';
  flies.setAttribute('aria-hidden', 'true');
  flies.innerHTML = '<i class="fly"><b></b></i><i class="fly"><b></b></i>';
  game.append(lamp, light, flies);
  let bulb = 0;
  watchBackdrop(stage, (map) => {
    bulb = BULB_WIDTH * map.scale;
    for (const layer of [lamp, light, flies]) {
      layer.style.setProperty('--x', `${map.x(PIVOT.x).toFixed(1)}px`);
      layer.style.setProperty('--y', `${map.y(PIVOT.y).toFixed(1)}px`);
      layer.style.setProperty('--s', map.scale.toFixed(4));
    }
  });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) fly([...flies.children] as HTMLElement[], () => bulb);
}

/**
 * The flies' flight: each loops round under the bulb on a few sines at odd speeds, so its path never quite repeats,
 * and every so often darts up to the bulb and bounces off. Positions are in bulbs from the bulb's middle, turned into
 * pixels with its width now; each fly faces where it is going.
 */
function fly(flies: HTMLElement[], bulbWidth: () => number) {
  const seeds = flies.map((_, i) => ({ phase: i * 2.4, speed: 1 + i * 0.37, dart: 5 + i * 3.3 }));
  const last = flies.map(() => ({ x: 0, y: 0 }));
  const step = (now: number) => {
    const t = now / 1000;
    const b = bulbWidth();
    flies.forEach((el, i) => {
      const { phase, speed, dart } = seeds[i];
      const s = t * speed + phase;
      let x = 1.6 * Math.sin(s * 1.3) + 0.5 * Math.sin(s * 3.7 + 1) + 0.25 * Math.sin(s * 9.1);
      let y = 1.3 + 0.7 * Math.cos(s * 1.1) + 0.35 * Math.sin(s * 4.3) + 0.2 * Math.cos(s * 11);
      // The dart: for half a second in every few, it is pulled in to the bulb and thrown back out.
      const d = (t + phase) % dart;
      if (d < 0.5) {
        const k = Math.sin((d / 0.5) * Math.PI);
        x *= 1 - 0.8 * k;
        y = y * (1 - 0.85 * k) + 0.45 * k;
      }
      const angle = Math.atan2(y - last[i].y, x - last[i].x);
      last[i] = { x, y };
      el.style.transform = `translate(${(x * b).toFixed(1)}px, ${(y * b).toFixed(1)}px) rotate(${angle.toFixed(2)}rad)`;
    });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
