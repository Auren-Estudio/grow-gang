/**
 * THE PRIZE SIGNS (Vandal: celebrations/nice_bud, elevated, blazed, sky_high; shared/sign.ts, 2026-12-16): a big prize
 * brings up its title over the board, in the logo's lettering on a steel sign, with what was won counting up in the
 * window under the words. Which title, by how many bets the spin paid (`SIGNS`, the bands of Sinkin' Rich, whose
 * maths this game shares).
 *
 * Each sign comes in with `in`, loops `loop` while the figure counts and is read, and leaves with `out`. The figure is
 * the game's own gold lettering, laid over the sign's window (the window keeps still while the sign is up).
 */
import { Container, Graphics } from 'pixi.js';
import { AnimSprite, loadAsset } from '../engine/vandal';
import { Lettering } from './font';

/** From the smallest to the largest: the bets a spin must pay for each, and how long its figure counts and is held (ms). */
export const SIGNS = [
  { name: 'nice_bud', from: 10, count: 1800, hold: 1300 },
  { name: 'elevated', from: 50, count: 2400, hold: 1500 },
  { name: 'blazed', from: 200, count: 3200, hold: 1700 },
  { name: 'sky_high', from: 1000, count: 4200, hold: 2200 },
] as const;
/**
 * THE SIGNS THAT ANNOUNCE A BONUS (user, 2026-12-16: an entry sign with the free spins, as in Sinkin' Rich): the same
 * steel sign with the bonus's name, and its free spins written in the window; held this long (ms). By the bonus's name.
 */
export const ENTRY: Record<string, Shown> = {
  grow_room: { name: 'grow_room', count: 0, hold: 2000 },
  hotbox: { name: 'hotbox', count: 0, hold: 2000 },
};
/**
 * THE SIGN THAT CLOSES A BONUS (user, 2026-12-16: "mensaje de total win para el final del bono"): «TOTAL WIN» on the
 * same steel sign, all the bonus paid counted up in its window. How long it counts is the prize title's of that size
 * (`SIGNS`), or `count` when it is worth none; nothing won is written at once.
 */
export const TOTAL = { name: 'total_win', count: 1200, hold: 1500 };
type Sign = (typeof SIGNS)[number];
/** What is brought up: a sign by its name, how long its figure counts (0: it is written at once) and how long it is held. */
export interface Shown { name: string; count: number; hold: number }

const EXPORT_SCALE = 0.6;
/** The signs' canvas, the middle of the plate there and the box the whole sign fills round it, leaf and neon included. */
const CANVAS = { width: 1536, height: 1024 };
const MIDDLE = { x: 767, y: 565 };
export const SIGN_BOX = { width: 1130, height: 900 };
/** The window's middle, under the plate's: on the tall plate (two lines) and on the low one (one line). */
const WINDOW = { tall: 258, low: 171, width: 620, digits: 92 };
const LOW = new Set<string>(['elevated', 'blazed', 'hotbox']);
/** When the window is up and the figure may show, in `in` (ms), and how long `out` takes. */
const WINDOW_UP = 650;
const OUT = 500;
/** How dark the board goes behind the sign. */
const SHADE = 0.5;

export interface CelebrationClock {
  wait(ms: number): Promise<void>;
  tween(ms: number, step: (k: number) => void): Promise<void>;
  skipped(): boolean;
}

export class Celebration extends Container {
  private readonly sprites = new Map<string, AnimSprite>();
  private readonly shade = new Graphics();
  private readonly amount = new Lettering({ colour: 'gold', size: WINDOW.digits });
  private readonly sign = new Container();

  constructor() {
    super();
    this.sign.addChild(this.amount);
    this.addChild(this.shade, this.sign);
    this.visible = false;
  }

  /** Loaded behind the game's back: a sign not here yet when its prize comes is simply not shown. */
  load() {
    for (const { name } of [...SIGNS, ...Object.values(ENTRY), TOTAL]) {
      void loadAsset(`assets/celebrations/${name}`, name, EXPORT_SCALE).then((asset) => {
        const sprite = new AnimSprite(asset.doc, asset.textures);
        // The rig's origin is the canvas' bottom centre: the plate's middle is this far from it.
        sprite.pivot.set(MIDDLE.x - CANVAS.width / 2, MIDDLE.y - CANVAS.height);
        sprite.visible = false;
        sprite.onComplete = (played) => {
          if (played === 'in') sprite.play('loop', { loop: true });
        };
        this.sprites.set(name, sprite);
        this.sign.addChildAt(sprite, 0);
      }, () => undefined);
    }
  }

  /** The title a prize of this many bets gets, if any. */
  static of(bets: number): Sign | null {
    return [...SIGNS].reverse().find((sign) => bets >= sign.from) ?? null;
  }

  /**
   * Over a board of `width` × `height` whose middle is at (x, y), in the scene's units: the shade covers it and the
   * sign is fitted inside.
   */
  place(x: number, y: number, width: number, height: number) {
    this.position.set(x, y);
    this.shade.clear().rect(-width / 2, -height / 2, width, height).fill(0x0a0510);
    this.sign.scale.set(Math.min((width * 0.96) / SIGN_BOX.width, (height * 0.98) / SIGN_BOX.height));
  }

  /** Brings the sign up, counts the prize in its window by `say` (0 → 1 gives the text to show) and takes it away. */
  async show(sign: Shown, say: (k: number) => string, clock: CelebrationClock) {
    const sprite = this.sprites.get(sign.name);
    if (!sprite || clock.skipped()) return;
    const low = LOW.has(sign.name);
    const write = (k: number) => {
      this.amount.text = say(k);
      // A long figure is shrunk to the window.
      this.amount.size = WINDOW.digits;
      if (this.amount.width > WINDOW.width) this.amount.size = (WINDOW.digits * WINDOW.width) / this.amount.width;
    };
    this.amount.position.set(0, low ? WINDOW.low : WINDOW.tall);
    this.amount.alpha = 0;
    write(0);
    for (const other of this.sprites.values()) other.visible = other === sprite;
    this.shade.alpha = 0;
    this.sign.alpha = 1;
    this.visible = true;
    sprite.play('in');
    void clock.tween(300, (k) => (this.shade.alpha = SHADE * k));
    await clock.wait(WINDOW_UP);
    void clock.tween(150, (k) => (this.amount.alpha = k));
    if (sign.count) await clock.tween(sign.count, write);
    write(1);
    await clock.wait(sign.hold);
    if (!clock.skipped()) {
      sprite.play('out');
      await clock.tween(OUT, (k) => ((this.shade.alpha = SHADE * (1 - k)), (this.amount.alpha = Math.max(0, 1 - k * 2.5))));
    }
    this.visible = false;
    sprite.visible = false;
    sprite.stop();
  }
}
