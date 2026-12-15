/**
 * The board: 6 columns of 5, pays anywhere, cascades. It shows a round from the events the maths wrote
 * (math/engine.js, whose head lists them), on a copy of the grid that moves exactly as the engine's does
 * (grid.ts, checked against real rounds by tests/grid.test.ts). This file only draws it.
 *
 * The symbols are Vandal's (projects/grow_slot/symbols), exported to public/assets/symbols with their idle, land,
 * win and out; each tile keeps one sprite per symbol it has shown and switches between them.
 */
import { BlurFilter, Container, FillGradient, Graphics, Text, Ticker } from 'pixi.js';
import { AnimSprite, loadAsset, type Asset } from '../engine/vandal';
import { Logo } from './logo';
import { ease, fit, type Area, type GameTools, type GameView, type PlayedRound, type Show } from '../engine';
import { Aura, tierOf } from './aura';
import { COLS, DROP, Grid, LAMP, PLANT, ROWS, WILD, nameOf, type Cell, type Drop, type Plant, type Pos } from './grid';
import { gust } from './fronds';
import { Music } from './music';
import { Lettering, loadFont } from './font';
import { Halo } from './glow';
import math from './math.json';
import type { Key } from './texts';

type Win = { symbol: string; count: number; cells: Pos[]; pay: number };

export type Event =
  | { type: 'reveal'; hot: string | null; board: Cell[][] }
  | { type: 'feature'; name: 'shatter'; cells: Pos[] }
  | { type: 'feature'; name: 'jet'; col: number; cells: Pos[]; values: number[] }
  | { type: 'feature'; name: 'gloves'; cells: Pos[]; prizes: number[]; pay: number }
  | { type: 'cascade'; wins: Win[]; scrapes: Pos[]; cleaned: { cell: Pos; prize: number; pay?: number }[]; times?: number }
  | { type: 'refill'; cols: Cell[][] }
  | { type: 'bubbles'; cells: Pos[]; times: number; before: number; after: number }
  | { type: 'scatter'; count: number; pay: number; bonus: string | null }
  | { type: 'bonus'; name: string; spins: number; times: number }
  | { type: 'freespin'; played: number; left: number; times: number }
  | { type: 'collect'; cells: Pos[]; add: number; times: number }
  | { type: 'fuse'; pairs: { stays: Pos; goes: Pos; value: number }[] }
  | { type: 'retrigger'; count: number; spins: number; left: number }
  | { type: 'bonusEnd'; name: string; spins: number; times: number; win: number }
  | { type: 'end'; win: number };

const CELL = 150;
const BOARD_W = COLS * CELL;
const BOARD_H = ROWS * CELL;
/** The tray floor's corner radius (board units), which the grow light's wash follows. */
const GROW_LIGHT_CORNER = 22;
/** Room round the grid for the tray's floor margin and rim (the rim is about 60 px wide at this size). */
const PAD = 82;
const METER_W = 260;
const METER_H = 190;
const GAP = 40;
/** The design sizes: wide, the board alone, centred like Sinkin' Rich (the meter sits in the left margin); tall, the meter above it. */
const WIDE = { width: BOARD_W + PAD * 2, height: BOARD_H + PAD * 2 };
const TALL = { width: BOARD_W + PAD * 2, height: BOARD_H + PAD * 2 + GAP + METER_H };
/**
 * Wide (user's sketch, 2026-12-14): the tray on top, and under it one row: the bonus key, a strip as wide as the tray
 * with balance, win and bet, and the spin key with its arc of small keys. Measured in the bar's unit (--u, the window
 * against 960 × 540, as hud.ts sets it): `key` is the bonus and spin keys, `arc` how far the small keys reach past the
 * spin key, `top` and `bottom` the air above the tray and below the row, `lift` between the tray and the row.
 */
const ROW = { key: 96, gap: 12, arc: 48, top: 22, bottom: 16, lift: 6, side: 16, drop: 22 };
/* `drop` (user, 2026-12-14): the tray then comes down that much, between the bonus and spin keys, keeping clear of the plates.
   Raised (user, 2026-12-15): drop 40 -> 22, so the tray sits higher (and a touch smaller: the light bar on top needs `top`). */
/** The tray's rim round the grid, in the board's units: what the row lines up with. */
const TRAY_RIM = { side: 51, top: 51, bottom: 51 };

const GROW = math.bonuses.hotbox.grow;
/**
 * The effects' level against the music (music.ts has the mix): the placeholder tones peak at about -8 dBFS, clearly
 * over the music's -23 LUFS bed. Real effect files should be brought to the same: peaks near -8 dBFS.
 */
const FX = 3.5;
/**
 * The effect files (public/sfx, made with ElevenLabs Sound Effects; prompts in auren-animator/prompts/slot-cogollos/
 * efectos-elevenlabs.md), each with its measured peak in dBFS so it plays at the same -8 dBFS as the tones.
 * A moment with no file yet keeps its placeholder tone.
 */
const FX_PEAK = -8;
const SFX = {
  spin: { url: 'sfx/sfx_spin.mp3', peak: 0 },
  land: { url: 'sfx/sfx_land_column.mp3', peak: -0.3 },
  win: { url: 'sfx/sfx_win.mp3', peak: -0.8 },
  pop: { url: 'sfx/sfx_symbol_pop.mp3', peak: -0.3 },
  sprout: { url: 'sfx/sfx_seedling_land.mp3', peak: -12.7 },
  grow: { url: 'sfx/sfx_seedling_grow.mp3', peak: -4.1 },
  harvest: { url: 'sfx/sfx_harvest.mp3', peak: -0.2 },
  wilt: { url: 'sfx/sfx_seedling_lost.mp3', peak: -2.8 },
} satisfies Record<string, { url: string; peak: number }>;
/** A win of at least this many times the bet gets the big-win stinger. */
const BIG_WIN = 20;

/**
 * The picture (Vandal: symbols/<picture>) each symbol shows, by the name the maths gives it. The seedling is three
 * pictures, one per stage. A symbol whose art is not drawn yet is left out: the board shows its name on a plain tile.
 */
// `filter` shows the pruning shears since 2026-12-15 (user: the rolled filter did not convince).
const PICTURE: Record<string, string> = {
  golden_bud: 'golden_bud', purple_bud: 'purple_bud', jar: 'jar', grinder: 'grinder', watering_can: 'watering_can',
  papers: 'papers', lighter: 'lighter', leaf: 'leaf', filter: 'shears', [DROP]: 'smoke', [LAMP]: 'drop', [WILD]: 'wild',
};
const ART = [...new Set(Object.values(PICTURE)), 'plant_1', 'plant_2', 'plant_3'];
/** How much the art is shrunk on export (scripts/export-game.ts in Vandal): loadAsset needs the same. */
const EXPORT_SCALE = 0.35;
/** The symbols are drawn on a 1024 canvas with a margin; this fills a cell with it. */
const ART_SCALE = (CELL / 1024) * 0.96;
/** A few pictures came larger or smaller than the rest: evened out so that none looks more or less important than it is (the grinder and the jar, 2026-12-15: they read small on the board). */
const EVEN: Record<string, number> = { purple_bud: 0.94, golden_bud: 0.9, grinder: 1.12, jar: 1.1 };
/** The middle of each picture, measured once. */
const CENTRES = new Map<string, { x: number; y: number }>();
/** The board: the steel tray (Vandal: frame/steel_tray, 2026-12-15; it replaced the germination tray). Its 6 × 5 cells
 *  fill a 966 × 805 window whose centre is at (768, 512.5) on the 1536 × 1024 canvas; the exported picture starts at
 *  (230, 55), where its outline begins. `ring` is where the bonus tags hang (the steel tray has no ring of its own:
 *  its top left bolt). */
const TRAY = { name: 'steel_tray', exportScale: 0.75, floor: { w: 966, h: 805 }, start: { x: 230, y: 55 }, centre: { x: 768, y: 512.5 }, ring: { x: 262, y: 80 } };
/** The tray's cells are the grid's cells: its floor is exactly as big as the grid (kept per axis, in case a tray's
 *  cells come out not quite square). */
const TRAY_SCALE = { x: BOARD_W / TRAY.floor.w, y: BOARD_H / TRAY.floor.h };
/** How solid the tray is: the room shows through it. */
const TRAY_ALPHA = 1;
/**
 * The bonus tags (Vandal: frame/tag_green, frame/tag_purple), hanging from the tray's ring: green is Grow Room, purple
 * is Hotbox. Each is a 512 × 1024 picture whose cord ends at the middle of its top edge; the exported picture starts at
 * x = 118. Their plain lower half (about y = 745) shows the free spins left. `scale` is in the tray's own pixels.
 */
/** Whether the bonus tags show (on and off on 2026-12-14; off at the user's last ask). */
const SHOW_TAGS = false;
const TAGS = { exportScale: 0.5, cord: 256 - 118, label: 745, scale: 0.27 };
const FONT = 'system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif';
/**
 * The weight of a bonus sack landing (as Sinkin' Rich's bonus bottle): the tray gives under it, down in the first
 * `down` of `time` seconds and back with a small overshoot that dies out; `depth` is how far, in cells.
 */
const THUD = { time: 0.5, down: 0.12, depth: 0.06 };
/**
 * A win on the board: the colour the other symbols are shaded to (the room's dusk violet), how much the winners grow,
 * ms for the light to come up and to go, and the longest a win is held for however long its animation.
 */
const WIN_LIGHT = { dim: 0x6b5a8c, lift: 0.08, in: 160, out: 220, most: 1600 };
/** The amount a win pays, over its symbols: how tall its digits are, and how long it pops in, stays and fades, in ms. */
const PRIZE = { size: 72, pop: 220, stay: 700, fade: 360, rise: 46 };

/** The picture a cell shows: a seedling by its stage (all layers left: the sprout; none: ready to harvest). */
/** Sacks of fertilizer (the scatter) that start a bonus, at the least. */
const NEED = Math.min(...Object.keys(math.scatter.starts).map(Number));
/**
 * Pace of the falls, in ms (user, 2026-12-15: it was all too fast). The old board drops away, then each column falls
 * a step after the one before; the falls speed up as they go, like things dropping, and the symbols' own `land` (made
 * in Vandal) does the impact and the bounce, so the fall itself does not overshoot.
 */
const FALL = { clear: 320, column: 520, stagger: 110, refill: 480 };
/** Speeding up all the way down: gravity. */
const gravity = (t: number) => t * t;
/** How much longer each column still to come waits, in ms, while one more sack would start a bonus. */
const ANTICIPATION = 700;

const artOf = (cell: Cell) => {
  const name = nameOf(cell)!;
  if (name !== PLANT) return PICTURE[name] ?? name;
  const layers = (cell as Plant).layers;
  return `plant_${Math.max(1, Math.min(3, math.pan.layers - layers + 1))}`;
};

/** A stand-in for a symbol whose art is not drawn yet: a plain tile with its name. */
function placeholder(text: string) {
  const box = new Container();
  const size = CELL * 0.8;
  box.addChild(new Graphics().roundRect(-size / 2, -size / 2, size, size, 22).fill(0x3a2f4d).stroke({ color: 0x8f7bb0, width: 4 }));
  const label = new Text({ text, style: { fontFamily: FONT, fontSize: 22, fontWeight: '800', fill: 0xffffff, align: 'center', wordWrap: true, wordWrapWidth: size - 16 } });
  label.anchor.set(0.5);
  box.addChild(label);
  return box;
}

/**
 * A bonus tag: it sways a little all the time, swings when kicked (fertilizer landing, a bonus starting) and, while
 * its bonus is on, stands out and shows the free spins left.
 */
class BonusTag extends Container {
  private readonly count = new Lettering({ size: 150 });
  private kick = 0;
  private kickAt = 0;

  constructor(asset: Asset, private readonly rest: number, private readonly phase: number) {
    super();
    const sprite = new AnimSprite(asset.doc, asset.textures, false);
    const box = sprite.getLocalBounds();
    sprite.pivot.set(box.x + TAGS.cord, box.y);
    this.count.y = TAGS.label;
    this.addChild(sprite, this.count);
    this.rotation = rest;
  }

  /** A swing of about `strength` radians, dying away in a couple of seconds. */
  swing(strength: number) {
    this.kick = strength;
    this.kickAt = performance.now() / 1000;
  }

  /** On while its bonus runs: full colour, a little larger, with the spins left; off: back to rest. */
  light(on: boolean, others: boolean) {
    this.alpha = on || !others ? 1 : 0.45;
    this.scale.set(on ? 1.15 : 1);
    if (!on) this.count.text = '';
  }

  spins(left: number) {
    this.count.text = String(left);
  }

  update(time: number) {
    const since = time - this.kickAt;
    const swing = this.kick * Math.exp(-1.8 * since) * Math.sin(since * 5.2);
    this.rotation = this.rest + 0.03 * Math.sin(time * 1.2 + this.phase) + swing;
  }
}

/** One cell: the symbol's animation, and a value over it (a drop's multiplier, a plant's prize). */
class Tile extends Container {
  private readonly sprites = new Map<string, AnimSprite>();
  /** The light behind each picture it has shown as a winner (glow.ts), made once and reused. */
  private readonly halos = new Map<string, Halo>();
  private shownName = '';
  private shown: AnimSprite | null = null;
  private stub: Container | null = null;
  /** Kept on its `teaser` loop instead of `idle`: a bonus sack while one more could start a bonus. */
  private teasing = false;
  private readonly value = new Lettering({ size: 40 });
  /** A seedling's light and motes, in the colour of its prize's range (aura.ts). */
  private readonly aura = new Aura();
  cell: Cell | null = null;

  constructor(private readonly t: GameTools<Key>['t'], private readonly art: Map<string, Asset>) {
    super();
    this.addChild(this.aura.back, this.value);
  }

  /** The aura and its motes under the plant, whatever was put in the tile since. */
  private placeAura(cell: Cell) {
    this.aura.show(typeof cell === 'object' && 'prize' in cell ? tierOf(cell.prize) : null);
    this.addChildAt(this.aura.back, 0);
  }

  set(cell: Cell | null) {
    this.cell = cell;
    this.visible = cell !== null;
    if (cell === null) return void this.aura.show(null);
    const name = artOf(cell);
    if (this.stub) this.stub.destroy({ children: true });
    this.stub = null;
    if (!this.art.has(name)) {
      if (this.shown) {
        this.shown.stop();
        this.removeChild(this.shown);
        this.shown = null;
      }
      this.stub = placeholder(this.t(name as Key));
      this.addChildAt(this.stub, 0);
      this.showValue(cell);
      this.placeAura(cell);
      return;
    }
    let sprite = this.sprites.get(name);
    if (!sprite) {
      const asset = this.art.get(name)!;
      sprite = new AnimSprite(asset.doc, asset.textures);
      sprite.scale.set(ART_SCALE * (EVEN[name] ?? 1));
      sprite.pivot.copyFrom(this.centreOf(name, sprite));
      this.sprites.set(name, sprite);
    }
    if (sprite !== this.shown) {
      if (this.shown) {
        this.shown.stop();
        this.removeChild(this.shown);
      }
      this.addChildAt(sprite, 0);
      this.shown = sprite;
      for (const halo of this.halos.values()) halo.level = 0;
      this.shownName = name;
      this.teasing = false;
      this.rest(true);
    }
    this.rest();
    this.showValue(cell);
    this.placeAura(cell);
  }

  /**
   * The loop it keeps when nothing else is going on: `teaser` when it is waiting for something (a sack while a
   * bonus may come, a seedling one scrape from paying), otherwise `idle`.
   */
  private get loop() {
    const sprite = this.shown;
    const cell = this.cell;
    const waiting = this.teasing || (typeof cell === 'object' && cell !== null && 'layers' in cell && cell.layers === 1);
    return waiting && sprite?.animations.includes('teaser') ? 'teaser' : 'idle';
  }

  /** Back to its loop; `always` restarts it even when a one-shot (land, win) is still playing. */
  private rest(always = false) {
    const sprite = this.shown;
    if (!sprite) return;
    const playing = sprite.animation;
    if (!always && playing !== null && playing !== 'idle' && playing !== 'teaser') return;
    if (always || playing !== this.loop) {
      sprite.onComplete = undefined;
      sprite.play(this.loop, { loop: true });
    }
  }

  /** A one-shot of the symbol's own, then back to its loop. */
  private oneShot(name: string, mix = 0) {
    const sprite = this.shown;
    if (!sprite?.animations.includes(name)) return false;
    sprite.play(name, { mix });
    sprite.onComplete = () => this.rest(true);
    return true;
  }

  /** It has just come to rest on the board. */
  land() {
    this.oneShot('land');
  }

  /** On or off its `teaser` loop. */
  tease(on: boolean) {
    if (this.teasing === on) return;
    this.teasing = on;
    this.rest();
  }

  /** It leaves the board: the shared puff of smoke (Vandal's `out`). Resolves when it is gone. */
  out(): Promise<void> {
    const sprite = this.shown;
    if (!sprite?.animations.includes('out')) return Promise.resolve();
    return new Promise((done) => {
      // Mixed in: it may cut a win short.
      sprite.play('out', { mix: 0.08 });
      sprite.onComplete = () => {
        sprite.onComplete = undefined;
        done();
      };
    });
  }

  /** A smoke cloud's multiplier, a seedling's prize. */
  private showValue(cell: Cell) {
    if (typeof cell === 'object' && 'v' in cell) {
      this.value.text = this.t('times', { n: cell.v });
      this.value.setColour('white');
      this.value.y = 6;
    } else this.value.text = '';
    // A seedling's prize is not written on it (user, 2026-12-15): its aura tells the range, and the prize is seen
    // when it is harvested.
  }

  /**
   * Where a picture's middle is, in its own measures: the exported origin is not the middle of the canvas, so each
   * symbol is centred by its outline. The three stages of the plant share the full-grown one's, so the pot stays put.
   * Only what is seen counts: lights that are off at rest (alpha 0, like the lighter's flame glow) are left out, or
   * they would stretch the outline and push the symbol off the middle of its cell.
   */
  private centreOf(name: string, sprite: AnimSprite) {
    const key = name.startsWith('plant_') ? 'plant_3' : name;
    let centre = CENTRES.get(key);
    if (!centre) {
      const measured = key === name ? sprite : new AnimSprite(this.art.get(key)!.doc, this.art.get(key)!.textures, false);
      const unseen: Container[] = [];
      const hide = (node: Container) => {
        for (const child of node.children) {
          if (child.visible && child.alpha <= 0.01) (child.visible = false), unseen.push(child);
          else hide(child);
        }
      };
      hide(measured);
      const box = measured.getLocalBounds();
      for (const child of unseen) child.visible = true;
      centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      CENTRES.set(key, centre);
      if (measured !== sprite) measured.destroy();
    }
    return centre;
  }

  /** The symbol's own win animation, then back to its loop. */
  win() {
    this.oneShot('win');
  }

  /** How long its win animation lasts, in ms (0 when it has none). */
  get winLength() {
    return (this.shown?.doc.animations.win?.duration ?? 0) * 1000;
  }

  /** The glow behind it while it wins (0 to 1), under the symbol. */
  light(k: number) {
    const sprite = this.shown;
    if (!sprite) return;
    let halo = this.halos.get(this.shownName);
    if (!halo) {
      if (k <= 0) return;
      halo = new Halo(this.art.get(this.shownName)!, sprite);
      this.halos.set(this.shownName, halo);
    }
    if (halo.parent !== this) this.addChildAt(halo, 0);
    halo.level = k;
  }
}

export async function createBoard(stage: Container, tools: GameTools<Key>): Promise<GameView<Event>> {
  const { t } = tools;
  // The base game's loop starts with the game (it is heard from the player's first touch, as browsers demand).
  const music = new Music(tools.sound);
  for (const [name, { url }] of Object.entries(SFX)) tools.sound.add(name, url);
  music.play('base');
  /** The page round the game: the win plate is placed through it (keys.css). */
  const game = tools.host.parentElement;
  const [art] = await Promise.all([
    Promise.all(ART.map(async (name) => [name, await loadAsset(`assets/symbols/${name}`, name, EXPORT_SCALE)] as const)).then((list) => new Map(list)),
    loadFont(),
  ]);
  const scene = new Container();
  const board = new Container();
  const [trayArt, logo] = await Promise.all([loadAsset(`assets/frame/${TRAY.name}`, TRAY.name, TRAY.exportScale), Logo.load()]);
  // Still: its stock animations are never played.
  const frame = new AnimSprite(trayArt.doc, trayArt.textures, false);
  const trayBox = frame.getLocalBounds();
  frame.pivot.set(trayBox.x + TRAY.centre.x - TRAY.start.x, trayBox.y + TRAY.centre.y - TRAY.start.y);
  frame.scale.set(TRAY_SCALE.x, TRAY_SCALE.y);
  frame.position.set(BOARD_W / 2, BOARD_H / 2);
  // Semi-transparent (user, 2026-12-14): the room shows through the tray.
  frame.alpha = TRAY_ALPHA;
  const cells = new Container();
  const mask = new Graphics().rect(0, 0, BOARD_W, BOARD_H).fill(0xffffff);
  cells.mask = mask;
  // The tags hang from the ring, over the rim, purple behind green; both swing outwards, away from the cells.
  const [greenArt, purpleArt] = await Promise.all(['tag_green', 'tag_purple'].map((name) => loadAsset(`assets/frame/${name}`, name, TAGS.exportScale)));
  const tags = { grow_room: new BonusTag(greenArt, 0.3, 0), hotbox: new BonusTag(purpleArt, 0.5, 1.7) };
  const tagLayer = new Container();
  tagLayer.position.set(BOARD_W / 2 + (TRAY.ring.x - TRAY.centre.x) * TRAY_SCALE.x, BOARD_H / 2 + (TRAY.ring.y - TRAY.centre.y) * TRAY_SCALE.y);
  tagLayer.scale.set(TRAY_SCALE.x * TAGS.scale);
  tagLayer.addChild(tags.hotbox, tags.grow_room);
  /** The spin's punch: the board grows a little and settles back; when it started, in seconds. */
  let punchAt = -10;
  const PUNCH = { up: 0.09, down: 0.3, size: 0.015 };
  const punch = () => {
    punchAt = performance.now() / 1000;
    // The tags lag behind the jolt: they swing outwards and back as the board grows.
    swingTags(0.14);
    // And a breath of air through the foreground leaves.
    gust();
  };
  /** When a bonus sack last landed, in seconds (see THUD). */
  let thudAt = -10;
  const thud = () => (thudAt = performance.now() / 1000);
  const sway = () => {
    const time = performance.now() / 1000;
    const since = time - punchAt;
    const k = since < PUNCH.up ? ease.out(since / PUNCH.up) : since < PUNCH.up + PUNCH.down ? 1 - ease.inOut((since - PUNCH.up) / PUNCH.down) : 0;
    board.scale.set(1 + PUNCH.size * k);
    // The weight of a bonus sack landing: the tray, symbols and all, gives under it, down and back with a bounce.
    const q = Math.min(1, (time - thudAt) / THUD.time);
    const shape = q >= 1 ? 0 : q < THUD.down ? Math.sin((Math.PI / 2) * (q / THUD.down)) : (Math.exp(-3.5 * (q - THUD.down)) * Math.cos(2 * Math.PI * 1.2 * (q - THUD.down)) * (1 - q)) / (1 - THUD.down);
    board.pivot.y = BOARD_H / 2 - THUD.depth * CELL * shape;
    tags.grow_room.update(time);
    tags.hotbox.update(time);
  };
  Ticker.shared.add(sway);
  const tagOf = (name: string) => (name === 'hotbox' ? tags.hotbox : tags.grow_room);
  const swingTags = (strength: number) => (tags.grow_room.swing(strength), tags.hotbox.swing(strength * 1.15));
  // The tray's shadow on the desk (user, 2026-12-14): soft, and cast down and a little forward, as by the lamps above.
  const shadow = new Graphics().roundRect(-80, 70, BOARD_W + 160, BOARD_H + 80, 90).fill({ color: 0x05020a, alpha: 0.6 });
  shadow.filters = [new BlurFilter({ strength: 40, quality: 4 })];
  // And a dark shade all round the frame, just outside its rim (user, 2026-12-15): it lifts the tray off the room.
  const shade = new Graphics()
    .roundRect(-TRAY_RIM.side - 14, -TRAY_RIM.top - 14, BOARD_W + TRAY_RIM.side * 2 + 28, BOARD_H + TRAY_RIM.top + TRAY_RIM.bottom + 28, 60)
    .fill({ color: 0x000000, alpha: 1 });
  shade.filters = [new BlurFilter({ strength: 14, quality: 4 })];
  /** What each win pays, in gold over its symbols: a few, reused, over the cells and not clipped by them. */
  const prizes = new Container();
  const prizePool = Array.from({ length: 8 }, () => {
    const label = new Lettering({ colour: 'gold', size: PRIZE.size });
    label.visible = false;
    prizes.addChild(label);
    return label;
  });
  // The grow light's violet (growlight.ts hangs the bar over the tray): it falls on the tray's floor only, under the
  // symbols, so they keep their colours (user, 2026-12-15). Strongest under the bar, gone by the bottom row.
  const growFade = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    textureSpace: 'local',
    colorStops: [0, 0.2, 0.45, 0.7, 1].map((offset) => ({ offset, color: `rgba(180, 92, 255, ${(0.3 * Math.pow(1 - offset, 1.8)).toFixed(3)})` })),
  });
  // Rounded as the tray's floor is at its corners, so the light never paints past them onto the rim.
  const growLight = new Graphics().roundRect(0, 0, BOARD_W, BOARD_H, GROW_LIGHT_CORNER).fill(growFade);
  growLight.blendMode = 'add';
  board.addChild(shadow, shade, frame, growLight, mask, cells, prizes, tagLayer);
  // Hidden for now (user, 2026-12-14): they still swing and count underneath; set back to true to show them.
  tagLayer.visible = SHOW_TAGS;
  // Pivot in the middle, so the spin's zoom grows the board round its centre.
  board.pivot.set(BOARD_W / 2, BOARD_H / 2);
  board.position.set(PAD + BOARD_W / 2, PAD + BOARD_H / 2);

  const meter = new Container();
  const meterBack = new Graphics().roundRect(0, 0, METER_W, METER_H, 28).fill(0x2f2540).stroke({ color: 0x7a5f9a, width: 4 });
  const meterTitle = new Lettering({ size: 26, anchorY: 0 });
  meterTitle.text = t('multiplier');
  const meterValue = new Lettering({ size: 74 });
  meterTitle.position.set(METER_W / 2, 24);
  meterValue.position.set(METER_W / 2, 118);
  meter.addChild(meterBack, meterTitle, meterValue);
  meter.visible = false;
  scene.addChild(logo, board, meter);
  stage.addChild(scene);
  logo.intro();

  // The grid: tiles[col][row], and the model, what each cell holds.
  const centre = (row: number) => row * CELL + CELL / 2;
  const tiles: Tile[][] = [];
  for (let c = 0; c < COLS; c++) {
    tiles.push([]);
    for (let r = 0; r < ROWS; r++) {
      const tile = new Tile(t, art);
      tile.position.set(c * CELL + CELL / 2, centre(r));
      tiles[c].push(tile);
      cells.addChild(tile);
    }
  }
  const at = ([c, r]: Pos) => tiles[c][r];
  const all = () => tiles.flat();
  const START: Cell[][] = [
    ['papers', 'grinder', 'lighter', 'purple_bud', 'leaf'], ['watering_can', 'filter', 'jar', 'papers', 'lighter'], ['golden_bud', 'leaf', 'papers', 'watering_can', 'grinder'],
    ['lighter', 'jar', 'filter', 'leaf', 'papers'], ['grinder', 'papers', 'watering_can', 'golden_bud', 'filter'], ['leaf', 'lighter', 'purple_bud', 'jar', 'watering_can'],
  ];
  tiles.forEach((column, c) => column.forEach((tile, r) => tile.set(START[c][r])));

  let layout: 'wide' | 'tall' = 'wide';
  let area: Area | null = null;
  function place() {
    if (!area) return;
    layout = area.orientation;
    const size = layout === 'wide' ? WIDE : TALL;
    if (layout === 'wide') {
      board.position.set(PAD + BOARD_W / 2, PAD + BOARD_H / 2);
    } else {
      meter.scale.set(1);
      meter.position.set((TALL.width - METER_W) / 2, 0);
      board.position.set(PAD + BOARD_W / 2, METER_H + GAP + PAD + BOARD_H / 2);
    }
    if (layout === 'wide') {
      // The tray as large as the height left over the row allows, and the row no wider than the window.
      const u = Math.min(area.width / 960, area.height / 540);
      const tray = { width: BOARD_W + TRAY_RIM.side * 2, height: BOARD_H + TRAY_RIM.top + TRAY_RIM.bottom };
      const around = (ROW.key * 2 + ROW.gap * 2 + ROW.arc + ROW.side * 2) * u;
      // The tray's bottom rim sinks ROW.drop into the row, so that much more height is the tray's (user: larger frame).
      const high = area.height - (ROW.top + ROW.lift + ROW.key + ROW.bottom - ROW.drop) * u;
      const k = Math.max(0.01, Math.min(high / tray.height, (area.width - around) / tray.width));
      const width = tray.width * k;
      // The strip is as wide as the tray, or wider when its three plates need more (a small window): then it reaches
      // past the tray on both sides.
      const wide = (part: string) => game?.querySelector<HTMLElement>(`.bar.corners ${part}`)?.offsetWidth ?? 0;
      // The win plate is centred, so each half holds half of it and the wider of balance and bet.
      const strip = Math.max(width, wide('> .win') + 2 * (Math.max(wide('.balance'), wide('.betbox')) + ROW.gap * u));
      // The row (bonus key, strip, spin key and its arc) is centred in the window; the tray sits over the strip's middle.
      const rowX = (area.width - (around - ROW.side * 2 * u) - strip) / 2;
      const stripX = rowX + (ROW.key + ROW.gap) * u;
      const trayBottom = area.height - (ROW.bottom + ROW.key + ROW.lift - ROW.drop) * u;
      scene.scale.set(k);
      scene.position.set(stripX + (strip - width) / 2 + (TRAY_RIM.side - PAD) * k, trayBottom - (PAD + BOARD_H + TRAY_RIM.bottom) * k);
      const px = (n: number) => `${n.toFixed(1)}px`;
      game?.style.setProperty('--row-x', px(rowX));
      game?.style.setProperty('--strip-x', px(stripX));
      game?.style.setProperty('--strip-w', px(strip));
      game?.style.setProperty('--spin-x', px(stripX + strip + ROW.gap * u));
    } else fit(scene, size.width, size.height, area, area.small ? 0.02 : 0.06);
    // Where the cells are on the page: the room's light effects leave them alone (neons.css).
    const k = scene.scale.x;
    const cellsX = tools.host.offsetLeft + scene.position.x + (board.position.x - BOARD_W / 2) * k;
    const cellsY = tools.host.offsetTop + scene.position.y + (board.position.y - BOARD_H / 2) * k;
    game?.style.setProperty('--cells-x', `${cellsX.toFixed(1)}px`);
    game?.style.setProperty('--cells-y', `${cellsY.toFixed(1)}px`);
    game?.style.setProperty('--cells-w', `${(BOARD_W * k).toFixed(1)}px`);
    game?.style.setProperty('--cells-h', `${(BOARD_H * k).toFixed(1)}px`);
    // And the whole tray, rim and all: the leaf neon's green lies on the rim (neons.css).
    game?.style.setProperty('--tray-x', `${(cellsX - TRAY_RIM.side * k).toFixed(1)}px`);
    game?.style.setProperty('--tray-y', `${(cellsY - TRAY_RIM.top * k).toFixed(1)}px`);
    game?.style.setProperty('--tray-w', `${((BOARD_W + TRAY_RIM.side * 2) * k).toFixed(1)}px`);
    game?.style.setProperty('--tray-h', `${((BOARD_H + TRAY_RIM.top + TRAY_RIM.bottom) * k).toFixed(1)}px`);
    if (layout === 'wide') {
      // The meter takes the top of the room left of the tray, sized to it.
      const margin = scene.position.x / scene.scale.x;
      const s = Math.min(1, (margin * 0.8) / METER_W);
      meter.scale.set(s);
      meter.position.set(-(margin + METER_W * s) / 2, 0);
      // The logo in the room left of the tray, centred on it both ways (user, 2026-12-15).
      const left = PAD - TRAY_RIM.side;
      const room = margin + left;
      logo.visible = true;
      // A little over the tray's middle (user, 2026-12-15), and never as tall as to reach the bonus meter over it: it
      // keeps clear of the meter's foot.
      const middle = PAD + BOARD_H * 0.42;
      const clear = 2 * (middle - METER_H * s - 24);
      logo.fit(left - room / 2, middle, room * 0.86, Math.min((BOARD_H + TRAY_RIM.top + TRAY_RIM.bottom) * 0.7, clear));
    } else {
      // Upright, the meter has the room over the board; the logo waits for a place of its own there.
      logo.visible = false;
    }
  }

  return {
    resize(next: Area) {
      area = next;
      place();
    },

    async play(round: PlayedRound<Event>, show: Show) {
      // Resuming after a reload: everything before the free spin it had reached is set at once.
      let fast = !!show.resumeFrom?.startsWith('fs:');
      const resumeAt = fast ? Number(show.resumeFrom!.slice(3)) : 0;
      const tween = (ms: number, step: (k: number) => void, curve = ease.out) => (fast ? (step(1), Promise.resolve()) : show.tween(ms, step, curve));
      const wait = (ms: number) => (fast ? Promise.resolve() : show.wait(ms));
      const tone = (frequency: number, seconds = 0.1, volume = 0.1, type: OscillatorType = 'triangle') => fast || show.sound.tone(frequency, seconds, volume * FX, type);
      const sfx = (name: keyof typeof SFX, { rate = 1, gain = 1 } = {}) =>
        fast || show.sound.play(name, { volume: gain * 10 ** ((FX_PEAK - SFX[name].peak) / 20), rate });
      const isPlant = (cell: Cell | null | undefined) => typeof cell === 'object' && cell !== null && 'layers' in cell;
      // The spin starts: a small zoom on the board, the tags swinging with it (not when replaying up to a free spin).
      if (!fast) punch();

      // What the round has won so far, in hundredths of the bet: shown as it climbs.
      let won = 0;
      const cents = (x: number) => Math.round(x * 100);
      const climb = (to: number) => {
        won = Math.min(to, cents(math.maxWin));
        show.win(won / 100);
      };

      const grid = new Grid();
      grid.deal(tiles.map((column) => column.map((tile) => tile.cell!)));
      /** Hotbox keeps its drops from one free spin to the next (not those of the spin that started it). */
      let held = false;
      let bonus: { label: string; total: number } | null = null;
      /** Whether this round had a bonus: its end already had its stinger. */
      let hadBonus = false;
      const showMeter = (times: number) => {
        meter.visible = !!bonus;
        meterValue.text = t('times', { n: times });
      };
      /** Draws what the grid holds at these cells. */
      const draw = (list: Pos[]) => list.forEach((pos) => at(pos).set(grid.get(pos)));

      /**
       * The amount a win pays (in multiples of the bet), in gold over the middle of its cells: it pops in, stays a
       * moment and floats away while the round goes on. Kept inside the board's edge so it never hangs off the tray.
       */
      let nextPrize = 0;
      function showPrize(list: Pos[], pay: number) {
        // Not when nothing is being watched: a replay up to a free spin, a skip, or the hacked speed (instant).
        if (fast || show.skipped() || !pay || !list.length) return;
        const label = prizePool[nextPrize++ % prizePool.length];
        label.text = show.money(Math.round(show.bet * pay));
        const half = (label.width / 2) || 0;
        const x = list.reduce((sum, [c]) => sum + c * CELL + CELL / 2, 0) / list.length;
        const y = list.reduce((sum, [, r]) => sum + centre(r), 0) / list.length;
        const cx = Math.min(BOARD_W - half - 8, Math.max(half + 8, x));
        const cy = Math.min(BOARD_H - PRIZE.size, Math.max(PRIZE.size, y));
        label.position.set(cx, cy);
        label.alpha = 1;
        label.visible = true;
        void (async () => {
          await show.tween(PRIZE.pop, (k) => label.scale.set(0.4 + 0.6 * k), ease.back);
          await show.wait(PRIZE.stay);
          await show.tween(PRIZE.fade, (k) => ((label.alpha = 1 - k), (label.y = cy - PRIZE.rise * k)), ease.linear);
          label.visible = false;
        })();
      }

      /** Lifts the given cells and dims the rest for a moment. */
      /**
       * A win, as in Sinkin' Rich: the winners come to the front, light up with a glow of their own colour behind them
       * and play their win animation; the rest are shaded (tinted, not faded: a symbol is many pieces) the whole time.
       * It lasts as long as the longest win animation among them, `ms` at least.
       */
      async function highlight(list: Pos[], ms = 480) {
        const lit = new Set(list.map(at));
        if (!fast) lit.forEach((tile) => tile.win());
        for (const tile of lit) cells.addChild(tile);
        const length = Math.min(WIN_LIGHT.most, Math.max(ms, ...[...lit].map((tile) => tile.winLength)));
        const shade = (k: number) => {
          const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
          const [r, g, b] = [(WIN_LIGHT.dim >> 16) & 255, (WIN_LIGHT.dim >> 8) & 255, WIN_LIGHT.dim & 255];
          return (mix(255, r) << 16) | (mix(255, g) << 8) | mix(255, b);
        };
        await tween(length, (k) => {
          const t = k * length;
          // Up quickly, held, and down at the end.
          const on = Math.min(1, t / WIN_LIGHT.in) * Math.min(1, (length - t) / WIN_LIGHT.out);
          const lift = 1 + WIN_LIGHT.lift * Math.sin(Math.min(1, t / (WIN_LIGHT.in * 2.5)) * Math.PI * 0.5) * Math.min(1, (length - t) / WIN_LIGHT.out);
          for (const tile of all()) {
            if (lit.has(tile)) {
              tile.tint = 0xffffff;
              tile.light(on);
              tile.scale.set(lift);
            } else {
              tile.tint = shade(on);
            }
          }
        }, ease.linear);
        for (const tile of all()) (tile.tint = 0xffffff), tile.scale.set(1), tile.light(0);
      }

      /** A whole new board drops in, column after column. A drop held in Hotbox does not move. */
      async function deal(next: Cell[][]) {
        const staying = (c: number, r: number) => held && nameOf(grid.cells[c][r]) === DROP;
        const stays = tiles.map((column, c) => column.map((_, r) => staying(c, r)));
        sfx('spin');
        // A seedling left from the last spin was not harvested: it wilts as the board clears.
        if (tiles.some((column, c) => column.some((tile, r) => !stays[c][r] && isPlant(tile.cell)))) sfx('wilt');
        await tween(FALL.clear, (k) => tiles.forEach((column, c) => column.forEach((tile, r) => {
          if (!stays[c][r]) (tile.y = centre(r) + k * BOARD_H * 0.6), (tile.alpha = 1 - k);
        })), gravity);
        grid.deal(next);
        held = grid.sticky;
        // Anticipation: once the sacks already down are one short of a bonus, every column still to come waits a
        // little longer, and those sacks play their teaser until the board is full.
        const sacks = (upTo: number) => next.slice(0, upTo).flat().filter((cell) => nameOf(cell) === LAMP).length;
        let extra = 0;
        const delays = tiles.map((_, c) => (c > 0 && sacks(c) >= NEED - 1 ? (extra += ANTICIPATION) : extra) + c * FALL.stagger);
        const teasing: Tile[] = [];
        await Promise.all(tiles.map(async (column, c) => {
          await wait(delays[c]);
          column.forEach((tile, r) => {
            tile.set(grid.cells[c][r]);
            tile.alpha = 1;
          });
          await tween(FALL.column, (k) => column.forEach((tile, r) => !stays[c][r] && (tile.y = centre(r) - (1 - k) * (BOARD_H + CELL))), gravity);
          if (!fast) column.forEach((tile, r) => !stays[c][r] && tile.land());
          if (!fast && column.some((tile, r) => !stays[c][r] && nameOf(tile.cell) === LAMP)) thud();
          // A semitone higher each column: the six knocks climb instead of repeating.
          sfx('land', { rate: 2 ** (c / 12) });
          if (column.some((tile, r) => !stays[c][r] && isPlant(tile.cell))) sfx('sprout');
          if (!fast && c < COLS - 1 && sacks(c + 1) >= NEED - 1) {
            for (let d = 0; d <= c; d++) tiles[d].forEach((tile) => nameOf(tile.cell) === LAMP && !teasing.includes(tile) && (tile.tease(true), teasing.push(tile)));
          }
        }));
        teasing.forEach((tile) => tile.tease(false));
      }

      /** Takes the given cells off the board. */
      async function remove(list: Pos[]) {
        const going = [...new Set(list.map(at))];
        // Each vanishes in its puff of smoke (the symbols' shared `out`, made in Vandal).
        if (going.length) sfx('pop');
        if (!fast) await Promise.all(going.map((tile) => tile.out()));
        going.forEach((tile) => (tile.scale.set(1), (tile.alpha = 1), tile.set(null)));
        for (const pos of list) grid.set(pos, null);
      }

      /** What is left falls and new symbols fill the top, as grid.refill says. */
      async function refill(cols: Cell[][]) {
        const before = tiles.map((column) => [...column]);
        const moves = grid.refill(cols);
        const paths: { tile: Tile; from: number; to: number }[] = [];
        /** The tiles that come in from above with new symbols. */
        const fresh = new Set<Tile>();
        let sprouts = false;
        for (let c = 0; c < COLS; c++) {
          const column = before[c];
          // The tiles left empty are the ones that come in again from above, with the new symbols.
          const spare = column.filter((tile) => tile.cell === null);
          for (const move of moves.filter((m) => m.col === c)) {
            const tile = 'from' in move ? column[move.from] : spare.shift()!;
            if (!('from' in move)) fresh.add(tile);
            if (!('from' in move) && isPlant(grid.cells[c][move.to])) sprouts = true;
            const from = 'from' in move ? centre(move.from) : centre(move.to) - move.count * CELL - CELL * 0.2;
            tiles[c][move.to] = tile;
            paths.push({ tile, from, to: centre(move.to) });
          }
          tiles[c].forEach((tile, r) => tile.set(grid.cells[c][r]));
        }
        await tween(FALL.refill, (k) => paths.forEach(({ tile, from, to }) => (tile.y = from + (to - from) * k)), gravity);
        if (!fast) paths.forEach(({ tile }) => tile.land());
        // A sack among the new symbols drops in with its weight; one only sliding down the column does not.
        if (!fast && [...fresh].some((tile) => nameOf(tile.cell) === LAMP)) thud();
        // The symbols that refill after a win: the same knock, lighter and a little higher.
        sfx('land', { rate: 2 ** (3 / 12), gain: 0.6 });
        if (sprouts) sfx('sprout');
      }

      for (const event of round.events) {
        if (fast && event.type === 'freespin' && event.played >= resumeAt) fast = false;
        switch (event.type) {
          case 'reveal': {
            const drops = event.board.flat().filter((cell) => nameOf(cell) === LAMP).length;
            if (drops) swingTags(Math.min(0.35, 0.1 * drops));
            await deal(event.board);
            break;
          }
          case 'feature': {
            if (event.name === 'shatter') {
              tone(620, 0.25, 0.12, 'square');
              await highlight(event.cells, 600);
              event.cells.forEach((pos) => grid.set(pos, WILD));
              draw(event.cells);
              await wait(300);
            } else if (event.name === 'jet') {
              tone(420, 0.3, 0.1, 'sine');
              await highlight(tiles[event.col].map((_, r) => [event.col, r] as Pos), 520);
              event.cells.forEach((pos, i) => grid.set(pos, { s: DROP, v: event.values[i] }));
              draw(event.cells);
              await wait(300);
            } else {
              tone(700, 0.3, 0.12);
              await highlight(event.cells, 700);
              climb(won + cents(event.pay));
              showPrize(event.cells, event.pay);
              await remove(event.cells);
            }
            break;
          }
          case 'cascade': {
            if (bonus && event.times) showMeter(event.times);
            for (const win of event.wins) {
              climb(won + cents(win.pay));
              showPrize(win.cells, win.pay);
              // Bigger combinations play the synth phrase higher, up the F minor pentatonic so it stays in the music's key.
              sfx('win', { rate: 2 ** ((win.count >= 15 ? 7 : win.count >= 12 ? 5 : win.count >= 10 ? 3 : 0) / 12) });
              await highlight(win.cells);
            }
            let stage = 0;
            for (const pos of event.scrapes) {
              const plant = grid.get(pos) as Plant;
              grid.set(pos, { ...plant, layers: plant.layers - 1 });
              stage = Math.max(stage, math.pan.layers - plant.layers + 1);
            }
            draw(event.scrapes);
            if (event.scrapes.length) {
              // Each stage a step higher up the F minor pentatonic (the highest stage reached, when several grow at once).
              sfx('grow', { rate: 2 ** ([0, 3, 5, 7, 10][Math.min(stage, 5) - 1] / 12) });
              await highlight(event.scrapes, 360);
            }
            for (const { cell, prize, pay } of event.cleaned) {
              climb(won + cents(pay ?? prize));
              showPrize([cell], pay ?? prize);
              sfx('harvest');
              await highlight([cell], 600);
            }
            await remove([...event.wins.flatMap((win) => win.cells), ...event.cleaned.map(({ cell }) => cell)]);
            // Hotbox: every drop held grows after a step that wins.
            if (grid.sticky) {
              const drops = grid.find(DROP);
              drops.forEach((pos) => grid.set(pos, { ...(grid.get(pos) as Drop), v: (grid.get(pos) as Drop).v + GROW }));
              draw(drops);
              showMeter(grid.dropSum());
            }
            break;
          }
          case 'refill': {
            await refill(event.cols);
            break;
          }
          case 'bubbles': {
            tone(990, 0.35, 0.12, 'sine');
            await highlight(event.cells, 700);
            climb(cents(event.after));
            await remove(event.cells);
            break;
          }
          case 'scatter': {
            swingTags(event.bonus ? 0.45 : 0.25);
            tone(760, 0.4, 0.14, 'sine');
            await highlight(grid.find(LAMP), 900);
            if (event.pay) (climb(won + cents(event.pay)), showPrize(grid.find(LAMP), event.pay));
            await wait(400);
            break;
          }
          case 'bonus': {
            grid.sticky = !!math.bonuses[event.name as keyof typeof math.bonuses]?.sticky;
            held = false;
            const label = t(event.name === 'hotbox' ? 'bonusHotbox' : 'bonusGrowRoom');
            bonus = { label, total: event.spins };
            hadBonus = true;
            // Also when resuming into a bonus: the music is the bonus's from the first free spin shown.
            music.play(event.name === 'hotbox' ? 'hotbox' : 'grow_room');
            if (!fast) logo.win();
            const tag = tagOf(event.name);
            for (const other of [tags.grow_room, tags.hotbox]) other.light(other === tag, true);
            tag.spins(event.spins);
            tag.swing(0.6);
            showMeter(grid.sticky ? 0 : event.times);
            tone(523, 0.2, 0.12, 'sine');
            await wait(300);
            tone(784, 0.4, 0.12, 'sine');
            await wait(1400);
            break;
          }
          case 'freespin': {
            if (!bonus) break;
            show.checkpoint(`fs:${event.played}`);
            for (const tag of [tags.grow_room, tags.hotbox]) if (tag.scale.x > 1) tag.spins(event.left);
            showMeter(grid.sticky ? grid.dropSum() : event.times);
            break;
          }
          case 'collect': {
            tone(880, 0.25, 0.1, 'sine');
            await highlight(event.cells, 520);
            await remove(event.cells);
            showMeter(event.times);
            break;
          }
          case 'fuse': {
            for (const { stays, goes, value } of event.pairs) {
              const [keep, gone] = [at(stays), at(goes)];
              const [x, y] = [gone.x, gone.y];
              await tween(260, (k) => ((gone.x = x + (keep.x - x) * k), (gone.y = y + (keep.y - y) * k)), ease.inOut);
              gone.position.set(x, y);
              grid.set(stays, { s: DROP, v: value });
              grid.set(goes, null);
              draw([stays, goes]);
              tone(700, 0.12, 0.1, 'sine');
            }
            showMeter(grid.dropSum());
            await wait(200);
            break;
          }
          case 'retrigger': {
            if (bonus) bonus.total += event.spins;
            for (const tag of [tags.grow_room, tags.hotbox]) if (tag.scale.x > 1) (tag.spins(event.left), tag.swing(0.4));
            tone(988, 0.4, 0.12, 'sine');
            await wait(1100);
            break;
          }
          case 'bonusEnd': {
            if (!fast) music.sting(event.win >= BIG_WIN ? 'big_win' : 'bonus_end');
            if (!fast && event.win >= BIG_WIN) logo.win();
            await wait(1600);
            music.play('base');
            bonus = null;
            grid.sticky = false;
            held = false;
            meter.visible = false;
            tags.grow_room.light(false, false);
            tags.hotbox.light(false, false);
            break;
          }
          case 'end': {
            if (!fast && !hadBonus && event.win >= BIG_WIN) (music.sting('big_win'), logo.win());
            if (event.win >= math.maxWin) {
              await wait(1600);
            }
            climb(cents(event.win));
            break;
          }
        }
      }
      fast = false;
      await wait(200);
    },
  };
}
