/**
 * The drawing surface: one PixiJS canvas that fills the part of the window
 * left free by the bar of controls, sharp on any screen and light on a phone.
 *
 *  - It never draws more pixels than the device can move: the resolution is
 *    capped by a pixel budget, and a governor lowers it a step when frames
 *    start to take too long (and never raises it back mid-session).
 *  - It stops while the page is hidden.
 *  - `fit` scales a game drawn at one size to whatever room there is.
 */
// Pixi builds shader glue with `new Function`; this swaps it for plain code, so the game runs under a strict content policy.
import 'pixi.js/unsafe-eval';
import { Application, Container } from 'pixi.js';
import { measure } from './layout';
import type { Area } from './types';

/** Pixels drawn per frame, at most. A phone gets less: its GPU is shared with the casino's own page. */
const BUDGET = { desktop: 5_000_000, mobile: 2_600_000 };
/** A frame slower than this for a while lowers the resolution. */
const SLOW_MS = 24;

export interface Stage {
  app: Application;
  /** Where the game adds what it draws. */
  root: Container;
  area(): Area;
  onResize(listener: (area: Area) => void): void;
  /** Measures again and tells the game: for when the controls over the stage change. */
  refresh(): void;
}

export async function createStage(host: HTMLElement, device: 'desktop' | 'mobile' | 'tablet'): Promise<Stage> {
  const budget = device === 'desktop' ? BUDGET.desktop : BUDGET.mobile;
  const app = new Application();
  let ceiling = Math.min(window.devicePixelRatio || 1, 2);
  const resolutionFor = (width: number, height: number) => Math.max(1, Math.min(ceiling, Math.sqrt(budget / Math.max(1, width * height))));

  await app.init({
    width: Math.max(1, host.clientWidth),
    height: Math.max(1, host.clientHeight),
    resolution: resolutionFor(host.clientWidth, host.clientHeight),
    autoDensity: true,
    backgroundAlpha: 0,
    antialias: device === 'desktop',
    powerPreference: 'high-performance',
    preference: 'webgl',
  });
  app.ticker.maxFPS = 60;
  host.append(app.canvas);
  const root = new Container();
  app.stage.addChild(root);

  const listeners = new Set<(area: Area) => void>();
  const area = () => measure(host);
  const resize = () => {
    const now = area();
    app.renderer.resolution = resolutionFor(now.width, now.height);
    app.renderer.resize(now.width, now.height);
    for (const listener of listeners) listener(now);
  };
  new ResizeObserver(resize).observe(host);

  // The governor: three seconds of slow frames take a quarter off the resolution, down to 1.
  let slow = 0;
  app.ticker.add((ticker) => {
    slow = ticker.deltaMS > SLOW_MS ? slow + ticker.deltaMS : Math.max(0, slow - ticker.deltaMS * 2);
    if (slow > 3000 && ceiling > 1) {
      ceiling = Math.max(1, ceiling - 0.25);
      slow = 0;
      resize();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) app.ticker.stop();
    else app.ticker.start();
  });
  // A lost graphics context (a phone under memory pressure) comes back on its own if the default is prevented.
  app.canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());

  return { app, root, area, onResize: (listener) => void listeners.add(listener), refresh: resize };
}
