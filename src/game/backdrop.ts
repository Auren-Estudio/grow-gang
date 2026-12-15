/**
 * The backdrop picture (public/backdrop/grow-room.webp) and where it falls on screen: theme.css draws it `cover` on the
 * stage, so a point on the picture is found in the stage's pixels by its scale and offset, which change with the
 * window. The pieces laid over it in their very place (the lamp, the neon signs) are placed with this.
 */
export const BACKDROP = { width: 1671, height: 941 };

export interface BackdropMap {
  /** Picture pixels to screen pixels. */
  scale: number;
  /** A picture point in the stage's pixels (the stage's parent, #game, is where the pieces are laid). */
  x: (px: number) => number;
  y: (py: number) => number;
}

/** Calls `place` now and whenever the stage changes size. */
export function watchBackdrop(stage: HTMLElement, place: (map: BackdropMap) => void) {
  const update = () => {
    const { clientWidth: w, clientHeight: h, offsetLeft: left, offsetTop: top } = stage;
    const scale = Math.max(w / BACKDROP.width, h / BACKDROP.height);
    const ox = left + (w - BACKDROP.width * scale) / 2;
    const oy = top + (h - BACKDROP.height * scale) / 2;
    place({ scale, x: (px) => ox + px * scale, y: (py) => oy + py * scale });
  };
  new ResizeObserver(update).observe(stage);
  update();
}
