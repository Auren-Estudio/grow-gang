/**
 * FAN BLAST'S SMOKE: a column of smoke that gathers over the tray, pours down one column of the board and hides its
 * symbols; inside it some of them turn into smoke clouds, and when it thins out they are there.
 *
 * It is built from drawn low-poly smoke (public/fx/smoke.webp, packed by auren-animator's
 * prompts/slot-cogollos/simbolos/piezas/scripts/humo.mjs), never from one puff repeated (user, 2026-12-15: "se ve
 * cutre"): eight different billows, one for each place down the column, the same eight mirrored and darker behind
 * them, a drawn head and loose curls; the set's rim lights (lime on the left, magenta on the right) are shifted
 * copies behind.
 *
 *   fall    the smoke pours in over the top rim already moving (user, 2026-12-15: it must not appear and then start
 *           to move) and streams down the column, shedding curls; it slows as its front reaches the foot
 *   hold    the column churns, still creeping down; where a symbol is turning, the smoke goes purple
 *   clear   from the top down the puffs drift apart and fade; over a new cloud they gather into it instead
 *
 * The whole of it is one function of time, `pose(ms)`: the board drives it with a single tween, so turbo and skipping
 * are the engine's. Every sprite is made once, here.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import { loadSheet } from '../engine/vandal';
import sheet from './smoke.json';

// Relative: Stake serves the game from a folder.
const URL = 'fx/smoke.webp';
let art: Map<string, Texture> | null = null;

/** Fetches the smoke's pieces, once, before the board is drawn. */
export async function loadSmokeFall() {
  art = await loadSheet(URL, sheet.boxes as unknown as Record<string, [number, number, number, number]>, sheet.scale);
}

/** One of the drawn pieces of smoke (`bocanada-1…8`, `voluta-1…4`), for what else is made of smoke: the bong. */
export const smokePiece = (name: string): Texture => art!.get(name)!;

/** How long each part lasts, in ms. */
const T = { fall: 900, hold: 560, clear: 320, stagger: 26 };
/** How fast the smoke goes on flowing down once the column is full, in board units a ms. */
const FLOW = 0.13;
/** The colours: the smoke in front (as drawn) and behind, the set's two rim lights and the purple of a multiplier cloud. */
const TINT = { front: 0xffffff, back: 0xb49ee0, lime: 0xb8ff3a, magenta: 0xff48e6, cloud: 0xc27bf5 };
/** Billows down the column: how far apart, in board units, and how many different ones were drawn. */
const STEP = 106;
const BILLOWS = 8;
/** A billow is drawn about 400 px wide; this makes it a little wider than a 150 cell. */
const BILLOW = 0.52;
const WISPS = 4;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (k: number) => 1 - (1 - k) ** 2;
/**
 * The stream: how much of the way down is still to go at `k` of the fall (1 to 0). It is at full speed from the first
 * moment and slows into its place; `streamWhen` is when that much is left.
 */
const SLOW = 1.7;
const stream = (k: number) => (1 - clamp(k)) ** SLOW;
const streamWhen = (left: number) => 1 - clamp(left) ** (1 / SLOW);
/** A fixed "random" number in 0–1 for a puff: the column is the same every time, so a replay shows the same thing. */
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const mix = (from: number, to: number, k: number) => {
  const m = (shift: number) => Math.round(lerp((from >> shift) & 255, (to >> shift) & 255, k)) << shift;
  return m(16) | m(8) | m(0);
};

/** `shift` is which drawing each place gets (so the back row is not the front one again); `side` -1/1 for the rim lights. */
type Layer = { sprites: Sprite[]; tint: number; size: number; dx: number; salt: number; side: number; front: boolean };

export class SmokeFall extends Container {
  /** The whole animation, in ms. */
  readonly length: number;
  /** From when the column's symbols cannot be seen: the board changes them then. */
  readonly coveredAt = T.fall * 0.9;
  private readonly layers: Layer[] = [];
  private readonly wisps: Sprite[] = [];
  /** Where the smoke comes in, over the tray's top rim; where the first billow's place is; how long the stream is. */
  private readonly entry: number;
  private readonly first: number;
  private readonly span = BILLOWS * STEP;
  private readonly travel: number;
  /** Where the foot of the column ends up. */
  private readonly foot: number;
  private readonly rows: number;
  private picked = new Set<number>();
  /** The tray's wall beside the column: -1 on its left (the first column), 1 on its right (the last), 0 for none. */
  private wall = 0;

  /** `cell` is a cell's side and `rows` how many there are; `rim` how tall the tray's top rim is, which the smoke comes in over. */
  constructor(private readonly cell: number, rows: number, rim: number) {
    super();
    this.rows = rows;
    this.first = -rim * 0.75;
    this.entry = this.first - STEP * 0.75;
    const last = this.first + (BILLOWS - 1) * STEP;
    this.foot = last + 80;
    this.travel = last - this.entry + 40;
    this.length = T.fall + T.hold + (BILLOWS + 1) * T.stagger + T.clear + 60;
    const layer = (tint: number, size: number, dx: number, salt: number, side: number, shift: number, front: boolean) => {
      // Every place down the column has its own drawing.
      const sprites = Array.from({ length: BILLOWS }, (_, i) => this.sprite(`bocanada-${((i + shift) % BILLOWS) + 1}`));
      const box = new Container();
      box.addChild(...sprites);
      this.addChild(box);
      this.layers.push({ sprites, tint, size, dx, salt, side, front });
    };
    // Back to front. The rim lights are the smoke again, shifted: only their edge shows.
    layer(TINT.lime, 1.12, -8, 1, -1, 3, false);
    layer(TINT.magenta, 1.12, 8, 1, 1, 3, false);
    layer(TINT.lime, 1, -8, 2, -1, 0, true);
    layer(TINT.magenta, 1, 8, 2, 1, 0, true);
    layer(TINT.back, 1.12, 0, 1, 0, 3, false);
    // No drawn head leading it (tried and dropped, user 2026-12-15): the stream's own front billow is its head.
    layer(TINT.front, 1, 0, 2, 0, 0, true);
    for (let i = 0; i < 6; i++) this.wisps.push(this.addChild(this.sprite(`voluta-${(i % WISPS) + 1}`)));
    this.visible = false;
  }

  private sprite(name: string) {
    const sprite = new Sprite(art!.get(name)!);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    return sprite;
  }

  /**
   * Readies it over a column (its middle, in board units) whose `rows` turn into clouds. `wall` says the tray's wall is
   * right beside it (-1 left, 1 right): the smoke then keeps off it, leaning into the board and clearing away from it,
   * so the rim does not slice it (user, 2026-12-15).
   */
  start(x: number, rows: number[], wall = 0) {
    this.wall = wall;
    this.x = x;
    this.picked = new Set(rows);
    this.visible = true;
    this.pose(0);
  }

  stop() {
    this.visible = false;
  }

  /** Where the front of the stream is. */
  private frontY(ms: number) {
    return this.foot - this.travel * stream(ms / T.fall);
  }

  /** How hard the smoke is pressing on a row's symbol just now, 0 to 1: the symbol gives a little as the smoke reaches it. */
  push(row: number, ms: number) {
    const reach = T.fall * streamWhen((this.foot - row * this.cell) / this.travel);
    return Math.sin(Math.PI * ramp(ms, reach, reach + 240));
  }

  /** How far a new cloud has come out of the smoke, 0 to 1. */
  reveal(row: number, ms: number) {
    return ramp(ms, this.gatherAt(row) + 130, this.gatherAt(row) + 130 + 260);
  }

  /** When the smoke at a height starts to clear: from the top down. */
  private clearAt(y: number) {
    return T.fall + T.hold + (T.stagger * clamp(y - this.entry, 0, this.span)) / STEP;
  }

  /** When the smoke over a row that turns starts to gather into its cloud. */
  private gatherAt(row: number) {
    return this.clearAt((row + 0.5) * this.cell);
  }

  /**
   * How far down the stream a billow is, and how fast it is going (board units a ms). Each has its own pace: it pours
   * in at speed, runs a little past its place and comes back to it, and none does so at the same moment as its
   * neighbours (user, 2026-12-15: one stiff strip sliding down "no es natural"). The front billows then go on
   * flowing down, round and round: out at the foot, in again at the top. The back ones stay, so the column is never
   * thin.
   */
  private along(layer: Layer, i: number, ms: number) {
    const home = this.first + i * STEP + (layer.front ? 0 : STEP * 0.45);
    // Its own time for the way down, and its own start.
    const own = T.fall * (0.82 + 0.3 * rnd(i, layer.salt + 21)) * (layer.front ? 1 : 1.06);
    const k = clamp((ms - 60 * rnd(i, layer.salt + 23)) / own);
    const over = 26 * Math.sin(Math.PI * ramp(k, 0.62, 1)) * (0.5 + rnd(i, layer.salt + 25));
    let y = home - this.travel * stream(k) + over;
    let speed = k < 1 ? (this.travel * SLOW * (1 - k) ** (SLOW - 1)) / own : 0;
    const flowing = Math.max(0, ms - T.fall * 0.75);
    // The flow comes up gently as the fall dies down.
    const flow = FLOW * (layer.front ? 1 : 0.18) * (flowing - 220 * (1 - Math.exp(-flowing / 220)));
    y += flow;
    if (layer.front && y > this.entry) y = this.entry + ((y - this.entry) % this.span);
    speed += FLOW * (layer.front ? 1 : 0.18) * (1 - Math.exp(-flowing / 220));
    return { y, speed };
  }

  /** The whole animation at `ms` from its start. */
  pose(ms: number) {
    const brew = ramp(ms, T.fall - 80, T.fall + T.hold);
    const end = this.entry + this.span;
    for (const layer of this.layers) {
      for (let i = 0; i < BILLOWS; i++) {
        const sprite = layer.sprites[i];
        const place = this.along(layer, i, ms);
        const inside = place.y - this.entry;
        if (inside <= 0) {
          sprite.visible = false;
          continue;
        }
        const phase = rnd(i, layer.salt) * 6.283;
        // Where it was when the smoke began to clear says what becomes of it.
        const then = this.along(layer, i, Math.min(ms, T.fall + T.hold)).y;
        const row = clamp(Math.floor(place.y / this.cell), 0, this.rows - 1);
        const turns = this.picked.has(clamp(Math.floor(then / this.cell), 0, this.rows - 1)) && then > 0;
        let y = place.y;
        // The column snakes: a slow wave runs down it. And each billow drifts a little on its own.
        let x = layer.dx - this.wall * 16 + (this.wall ? 0.45 : 1) * (layer.front ? 13 : 8) * Math.sin(y * 0.0105 - ms * 0.0052 + layer.salt) + 5 * Math.sin(ms * 0.0031 + phase * 1.3);
        y += 4 * Math.sin(ms * 0.0042 + phase * 1.7);
        const size = (BILLOW * layer.size * this.cell) / 150;
        // It comes in already moving, swelling over its first stretch; the front ones thin out at the foot.
        let grow = lerp(0.7, 1, out(clamp(inside / 170)));
        let alpha = ramp(inside, 0, 45) * (layer.front ? 1 - ramp(y, end - 75, end - 5) : 1);
        let tint = layer.tint;
        // Smoke is soft: long while it runs, and it breathes, wider as it gets shorter.
        const long = clamp(place.speed / 1.6);
        const breath = 0.06 * Math.sin(ms * 0.0058 + phase * 2.3);
        const wide = (1 - 0.13 * long) * (1 + breath);
        const tall = (1 + 0.24 * long) * (1 - breath);
        // Drawn lit from above: it rolls a little with the way it has come, never right over.
        let turn = (rnd(i, layer.salt + 17) - 0.5) * 0.25 + 0.2 * Math.sin(place.y * 0.013 + phase) + 0.06 * Math.sin(ms * 0.0035 + phase);
        // A symbol turning under it: the smoke passing there goes the cloud's purple, pulsing.
        if (layer.front && !layer.side && this.picked.has(row) && place.y > 0) {
          const near = 1 - clamp(Math.abs(place.y - (row + 0.5) * this.cell) / (this.cell * 0.7));
          tint = mix(tint, TINT.cloud, 0.8 * brew * near * (0.7 + 0.3 * Math.sin(ms * 0.02 + phase)));
        }
        const q = clamp((ms - this.clearAt(then)) / (turns ? T.clear + 80 : T.clear));
        if (q > 0) {
          const e = out(q);
          if (turns) {
            // Into the new cloud: the smoke closes on the middle of the cell, purple, and is gone as it pops out.
            x = lerp(x, 0, e);
            y = lerp(y, (Math.floor(then / this.cell) + 0.5) * this.cell, e);
            grow *= lerp(1, 0.6, e);
            tint = mix(tint, TINT.cloud, e);
            alpha *= 1 - ramp(q, 0.45, 0.95);
            turn += (i % 2 ? 1 : -1) * 0.5 * e;
          } else {
            // Away: apart, up a little, larger and thinner.
            const away = (i % 2 ? 1 : -1) * (layer.front ? 56 : -40);
            // Beside the wall, the ones that would drift into it go up and inwards instead.
            const blocked = this.wall !== 0 && Math.sign(away) === this.wall;
            x += (blocked ? -away * 0.45 : away) * e;
            y -= (blocked ? 58 : 26) * e;
            grow *= 1 + 0.3 * e;
            alpha *= 1 - ramp(q, 0.2, 1);
            turn += (i % 2 ? 1 : -1) * 0.25 * e;
          }
        }
        // The rim lights do not outlast the smoke they light.
        if (layer.side) alpha *= alpha;
        sprite.visible = alpha > 0.004;
        sprite.position.set(x, y);
        // The back row is the drawings mirrored.
        sprite.scale.set((layer.front ? 1 : -1) * size * grow * wide, size * grow * tall);
        sprite.rotation = turn;
        sprite.alpha = alpha;
        sprite.tint = tint;
      }
    }
    this.poseWisps(ms);
  }

  /** Loose curls the front of the stream sheds as it comes down: they are left behind at the column's sides, rise and thin away. */
  private poseWisps(ms: number) {
    const u = this.cell / 150;
    this.wisps.forEach((sprite, i) => {
      const from = (T.fall * 0.62 * (i + 0.6)) / this.wisps.length;
      const q = (ms - from) / 520;
      const side = i % 2 ? 1 : -1;
      // None on the side of the tray's wall.
      sprite.visible = q > 0 && q < 1 && side !== this.wall;
      if (!sprite.visible) return;
      const e = out(q);
      const size = lerp(0.16, 0.25, e) * u;
      sprite.position.set(side * (74 + 44 * e) * u, this.frontY(from) - 70 * u - 50 * e * u);
      // Drawn curling to the right: mirrored on the left, and the second time round.
      sprite.scale.set((side * (i < WISPS ? 1 : -1)) * size, size);
      sprite.rotation = side * 0.5 * e;
      sprite.alpha = ramp(q, 0, 0.15) * (1 - ramp(q, 0.45, 1));
    });
  }
}
