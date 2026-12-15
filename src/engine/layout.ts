/** Laying out and easing, with nothing of the renderer in it: a game drawn in plain HTML uses these too. */
import type { Container } from 'pixi.js';
import type { Area } from './types';

/** The room the game has, and how much of it the controls over it take. */
export function measure(host: HTMLElement): Area {
    const [width, height] = [Math.max(1, host.clientWidth), Math.max(1, host.clientHeight)];
    const orientation = window.innerHeight > window.innerWidth * 1.1 ? 'tall' : 'wide';
    const mine = host.getBoundingClientRect();
    let [left, right, bottom] = [0, 0, 0];
    // The mode buttons of the bar float over the stage: the game is told how much of it they take.
    const modes = host.parentElement?.querySelector<HTMLElement>('.bar:not(.corners) .modes');
    if (modes && modes.childElementCount) {
      const theirs = modes.getBoundingClientRect();
      if (orientation === 'wide') left = Math.min(width * 0.3, Math.max(0, theirs.right - mine.left));
      else bottom = Math.min(height * 0.3, Math.max(0, mine.bottom - theirs.top));
    }
    // The corners layout marks what it covers: data-reserve="left", "right" or "bottom" in a wide window.
    for (const part of host.parentElement?.querySelectorAll<HTMLElement>('.bar.corners [data-reserve]') ?? []) {
      if (part.offsetParent === null) continue;
      const theirs = part.getBoundingClientRect();
      const side = part.dataset.reserve;
      // Upright, the corners are one block under the scene.
      if (orientation === 'tall') bottom = Math.max(bottom, Math.min(height * 0.6, mine.bottom - theirs.top));
      else if (side === 'left') left = Math.max(left, Math.min(width * 0.4, theirs.right - mine.left));
      else if (side === 'right') right = Math.max(right, Math.min(width * 0.4, mine.right - theirs.left));
      else if (side === 'bottom') bottom = Math.max(bottom, Math.min(height * 0.6, mine.bottom - theirs.top));
    }
    return { width, height, orientation, small: Math.min(window.innerWidth, window.innerHeight) < 300, left: Math.max(0, left), right: Math.max(0, right), bottom: Math.max(0, bottom) };
}

/** The stage of a game drawn in HTML: the same measures, no canvas. */
export function createPlainStage(host: HTMLElement) {
  const listeners = new Set<(area: Area) => void>();
  const refresh = () => {
    const now = measure(host);
    for (const listener of listeners) listener(now);
  };
  new ResizeObserver(refresh).observe(host);
  return { root: null, area: () => measure(host), onResize: (listener: (area: Area) => void) => void listeners.add(listener), refresh };
}

/** Scales and centres `content`, drawn for a `width` × `height` design, into the room there is, leaving `margin` (0 to 1) free. */
export function fit(content: Container, width: number, height: number, room: { width: number; height: number; left?: number; right?: number; bottom?: number }, margin = 0.04) {
  const [left, right, bottom] = [room.left ?? 0, room.right ?? 0, room.bottom ?? 0];
  const [freeWidth, freeHeight] = [room.width - left - right, room.height - bottom];
  const scale = Math.max(0.01, Math.min(freeWidth / width, freeHeight / height) * (1 - margin));
  content.scale.set(scale);
  // Centred in the whole room when that stays clear of the controls, moved aside only as far as needed.
  const low = left + (freeWidth * margin) / 2;
  const high = room.width - right - width * scale - (freeWidth * margin) / 2;
  const x = Math.min(Math.max((room.width - width * scale) / 2, low), Math.max(low, high));
  const y = Math.min((room.height - height * scale) / 2, freeHeight - height * scale - (freeHeight * margin) / 2);
  content.position.set(x, Math.max(0, y));
}

export const ease = {
  linear: (t: number) => t,
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
};
