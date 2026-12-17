/**
 * The board: 6 columns of 5, pays anywhere, cascades. It shows a round from the events the maths wrote
 * (math/engine.js, whose head lists them), on a copy of the grid that moves exactly as the engine's does
 * (grid.ts, checked against real rounds by tests/grid.test.ts). This file only draws it.
 *
 * The symbols are Vandal's (projects/grow_slot/symbols), exported to public/assets/symbols with their idle, land,
 * win and out; each tile keeps one sprite per symbol it has shown and switches between them.
 */
import { BlurFilter, Container, FillGradient, Graphics, Matrix, Sprite, Text, Texture, Ticker } from 'pixi.js';
import { AnimSprite, loadAsset, type Asset } from '../engine/vandal';
import { Celebration, ENTRY, SIGNS, TOTAL } from './celebration';
import { CURTAIN, Curtain } from './curtain';
import { Overlay } from './overlay';
import { addHaze } from './haze';
import { Logo } from './logo';
import { Bong } from './bong';
import { ease, fit, type Area, type GameTools, type GameView, type PlayedRound, type Show } from '../engine';
import { Aura, tierOf } from './aura';
import { COLS, DROP, Grid, LAMP, PLANT, ROWS, WILD, nameOf, type Cell, type Drop, type Plant, type Pos } from './grid';
import { gust } from './fronds';
import { Music } from './music';
import { Lettering, loadFont } from './font';
import { Halo } from './glow';
import { SmokeFall, loadSmokeFall, smokePiece } from './smokefall';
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
/** How far the tray's floor goes on past the grid before its rim begins (board units). */
const FLOOR_MARGIN = 14;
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
  // A classic bell chime with a G-funk whine over it, synthesised (not ElevenLabs): bells up an F minor seventh, then
  // a sine lead gliding up to the tonic with vibrato and tape echo.
  win: { url: 'sfx/sfx_win.mp3', peak: -3.2 },
  // The prize signs' count, synthesised in the win chime's bells: a tick as the figure climbs and what it lands on,
  // one per sign and each bigger than the last (a chord; the chord answered an octave up; a walk up to it through
  // Db and Eb; that walk with a run of bells and a last high chord).
  count: { url: 'sfx/sfx_count.mp3', peak: -4.9 },
  count_end_1: { url: 'sfx/sfx_count_end_1.mp3', peak: -4.5 },
  count_end_2: { url: 'sfx/sfx_count_end_2.mp3', peak: -4.5 },
  count_end_3: { url: 'sfx/sfx_count_end_3.mp3', peak: -4.6 },
  count_end_4: { url: 'sfx/sfx_count_end_4.mp3', peak: -4.3 },
  pop: { url: 'sfx/sfx_symbol_pop.mp3', peak: -0.3 },
  sprout: { url: 'sfx/sfx_seedling_land.mp3', peak: -12.7 },
  grow: { url: 'sfx/sfx_seedling_grow.mp3', peak: -4.1 },
  harvest: { url: 'sfx/sfx_harvest.mp3', peak: -0.2 },
  wilt: { url: 'sfx/sfx_seedling_lost.mp3', peak: -2.8 },
} satisfies Record<string, { url: string; peak: number }>;
/** The win chime's pitch for each winning cascade in a row, in semitones over the file's: F minor pentatonic. */
const CHAIN_STEPS = [0, 3, 5, 7, 10, 12];
/** A win of at least this many times the bet gets the big-win stinger: every win that brings up a prize sign. */
const BIG_WIN = SIGNS[0].from;
/** The count on a prize sign ticks about this often (ms), an octave up by its end, at this share of an effect's level. */
const COUNT_TICK = { every: 75, gain: 0.5 };
/** What each prize sign's count sounds like, in the order of `SIGNS`: where its ticks start (semitones) and its landing. */
const SIGN_SOUND = [
  { tick: 0, end: 'count_end_1' },
  { tick: 3, end: 'count_end_2' },
  { tick: 5, end: 'count_end_3' },
  { tick: 7, end: 'count_end_4' },
] as const;

/**
 * The picture (Vandal: symbols/<picture>) each symbol shows, by the name the maths gives it. The seedling is three
 * pictures, one per stage. A symbol whose art is not drawn yet is left out: the board shows its name on a plain tile.
 */
// `filter` shows the joint since 2026-12-15 (user: the rolled filter did not convince, nor the pruning shears after it).
const PICTURE: Record<string, string> = {
  golden_bud: 'golden_bud', purple_bud: 'purple_bud', jar: 'jar', grinder: 'grinder', watering_can: 'watering_can',
  papers: 'papers', lighter: 'lighter', leaf: 'leaf', filter: 'joint', [DROP]: 'smoke', [LAMP]: 'scatter', [WILD]: 'wild',
};
/**
 * Grow Room's multiplier symbol is a bong, not a smoke cloud (user, 2026-12-16: clouds made no sense in the bong's
 * bonus): the same cell of the maths, another picture while that bonus runs, with the multiplier on its glass.
 */
const BONG = 'bong';
/** Where the multiplier sits on the bong's chamber, from the middle of the cell, and how wide it may be (px). */
const BONG_FIGURE = { x: 4, y: 25, width: 70 };
/**
 * The bone of the bong's picture that carries its chamber (Vandal's symbols/bong: the long link of its chain) and the
 * slot of its glass. The figure rides on them: it is part of the bong (user, 2026-12-16: "si este se mueve el multi
 * también, son uno"), so it rocks, pops, lands and fades in the smoke with the glass instead of staying put over it.
 */
const BONG_RIDE = { bone: 'bong_2', slot: 'bong' };
let bongs = false;
/** The grown plant by the range of its prize (aura.ts `TIERS`): lime, violet, magenta and gold buds. */
const GROWN = ['plant_3_lima', 'plant_3', 'plant_3_magenta', 'plant_3_oro'];
const ART = [...new Set(Object.values(PICTURE)), BONG, 'plant_1', 'plant_2', ...GROWN];
/** How much the art is shrunk on export (scripts/export-game.ts in Vandal): loadAsset needs the same. */
const EXPORT_SCALE = 0.35;
/** The symbols are drawn on a 1024 canvas with a margin; this fills a cell with it. */
const ART_SCALE = (CELL / 1024) * 0.96;
/** A few pictures came larger or smaller than the rest: evened out so that none looks more or less important than it is (the grinder and the jar, 2026-12-15: they read small on the board). */
const EVEN: Record<string, number> = { purple_bud: 0.94, golden_bud: 1.06, grinder: 1.12, jar: 1.1, scatter: 1.24, bong: 1.14, smoke: 1.18 };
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
/** Amounts count up instead of changing at once: ms for the total on the win plate and for the amount over the symbols. */
const COUNT = { total: 520, prize: 420 };
/**
 * Grow Room's multiplier applied to a prize, as Sinkin' Rich's soap but in smoke (user, 2026-12-15): the prize is
 * written as the symbols pay it, the bong blows a puff with the ×N on it that flies over (`fly` ms) and bursts beside
 * the prize; the × stays a moment (`hold`), goes into the prize (`merge`) and the prize counts up (`count`) and swells.
 * `puff`, `burst` and `ring`: the drawn pieces of smoke of the flying puff, of its burst and of the ring the prize
 * throws off (each with where it heads, in board px, and how wide it gets).
 */
/**
 * The base game's smoke clouds multiplying a spin, as Sinkin' Rich's bubbles do (user, 2026-12-16: the smoke has no
 * win of its own and no `out`; once everything is paid the figure comes up and is multiplied by the clouds): what the
 * spin paid is written big across the board; each cloud in turn gives a hop and sends what it is worth (`fly` ms, one
 * every `every`) to a ×N beside the figure, which adds up; the × is held (`hold`), goes into the figure (`merge`),
 * and the figure counts up (`count`) and stays (`stay`). The clouds are left where they are. `dim`: how far the other
 * symbols are shaded meanwhile.
 */
const CLOUDED = { scale: 1.3, gap: 30, every: 260, fly: 420, arc: 90, hop: 0.16, hold: 380, merge: 170, count: 520, stay: 650, dim: 0.55 };
const SMOKED = {
  gap: 34,
  fly: 480,
  hold: 300,
  merge: 170,
  count: 380,
  stay: 380,
  arc: 150,
  puff: [
    { piece: 'bocanada-2', width: 150, turn: 0.9, x: 0, y: 6 },
    { piece: 'bocanada-6', width: 120, turn: -1.3, x: -22, y: -10 },
    { piece: 'bocanada-4', width: 105, turn: 0.6, x: 24, y: -4 },
  ],
  trail: ['voluta-1', 'bocanada-7', 'voluta-3', 'bocanada-1', 'voluta-2'],
  burst: [
    { piece: 'bocanada-3', x: -78, y: -44, width: 190 },
    { piece: 'bocanada-8', x: 84, y: -30, width: 170 },
    { piece: 'bocanada-1', x: -52, y: 58, width: 160 },
    { piece: 'bocanada-5', x: 66, y: 62, width: 180 },
    { piece: 'voluta-4', x: 6, y: -96, width: 110 },
    { piece: 'voluta-2', x: -118, y: 8, width: 100 },
    { piece: 'voluta-1', x: 122, y: 18, width: 96 },
  ],
  ring: [
    { piece: 'voluta-3', x: -150, y: -30, width: 90 },
    { piece: 'bocanada-7', x: 150, y: -36, width: 120 },
    { piece: 'bocanada-2', x: -110, y: 56, width: 110 },
    { piece: 'voluta-1', x: 118, y: 60, width: 88 },
    { piece: 'bocanada-6', x: 0, y: -84, width: 120 },
  ],
};

/** The picture a cell shows: a seedling by its stage (all layers left: the sprout; none: ready to harvest). */
/** Sacks of fertilizer (the scatter) that start a bonus, at the least. */
/**
 * The board of the spin that brings a bought bonus: exactly the sacks that start it (`math.scatter.starts`), one to a
 * column at most, in columns and rows picked at random, and nothing that wins or stays on: only paying symbols, none
 * of them often enough to pay.
 */
function boughtBoard(bonus: string): Cell[][] {
  const sacks = Math.min(...Object.entries(math.scatter.starts).filter(([, name]) => name === bonus).map(([count]) => Number(count)), COLS);
  const any = <T,>(list: T[]) => list.splice(Math.floor(Math.random() * list.length), 1)[0];
  const open = Array.from({ length: COLS }, (_, c) => c);
  const with_ = new Set(Array.from({ length: sacks }, () => any(open)));
  const symbols = Object.keys(math.pays);
  const dealt = new Map<string, number>();
  return Array.from({ length: COLS }, (_, c) => {
    const sack = with_.has(c) ? Math.floor(Math.random() * ROWS) : -1;
    return Array.from({ length: ROWS }, (_, r) => {
      if (r === sack) return LAMP;
      const few = symbols.filter((name) => (dealt.get(name) ?? 0) < math.minWin - 1);
      const name = few[Math.floor(Math.random() * few.length)];
      dealt.set(name, (dealt.get(name) ?? 0) + 1);
      return name;
    });
  });
}

const NEED = Math.min(...Object.keys(math.scatter.starts).map(Number));
/** Sacks that give more spins inside a bonus (the fewest any bonus asks for). */
const AGAIN = Math.min(...Object.values(math.bonuses).map((b) => b.retrigger.count));
/**
 * Pace of the falls, in ms (user, 2026-12-15: it was all too fast). The old board drops away, then each column falls
 * a step after the one before; the falls speed up as they go, like things dropping, and the symbols' own `land` (made
 * in Vandal) does the impact and the bounce, so the fall itself does not overshoot.
 */
const FALL = { clear: 420, leave: 70, column: 520, stagger: 110, refill: 480 };
/**
 * The tempo of a bonus, in ms: the breath after a free spin with nothing in it (`quiet`) and after one that paid,
 * collected or brought more spins (`after`), and the beat of the count of free spins dropping before the next one
 * (`beat`, with the figure on the spin key swelling to `pulse`). All of it goes by the engine's clock, so turbo
 * shortens it and a skip drops it.
 */
/**
 * Full Power, in ms: how fast the rest of the board goes dark (`up`) and comes back (`down`) and how dark (`dim`), the
 * beat between one lamp and the next (`stagger`), each stage a seedling shoots through (`step`) and how far over its
 * height it stretches, the hold when all are grown. The lamp (Vandal: effects/lampara), `size` times the symbols' scale,
 * hangs `lamp` cells over the middle of its seedling's and comes down from `from` cells over the tray's top; `drop`,
 * `on` are how long it takes to come down and to light, `away` to be pulled back up; `clear` is how fast the symbol
 * over the seedling shrinks out of the lamp's way. Its cable, `cable` cells wide, is carried on from `hook` cells over
 * the lamp (where the rig's own cable ends) to `far` cells up, out of sight.
 */
const POWER = { up: 380, down: 450, step: 320, stretch: 0.42, stagger: 110, hold: 220, dim: 1, lamp: 0.95, size: 1.5, from: 1.3, drop: 750, on: 500, away: 420, clear: 200, cable: 0.02, hook: 1.85, far: 16 };
/**
 * THE HARVEST (user, 2026-12-16): a grown plant swells to two cells before it is cut, so that the growth is seen, and
 * every symbol of its column on that side moves a whole cell out of its way (the last one off the tray; one squashed
 * neighbour looked poor). `big` is how large it gets and `grow` how long that takes (ms); `foot` how far under its
 * cell's middle its pot stands, in cells (what it grows from). It grows in perspective, not evenly: `pot` is how much
 * of that size its pot gets, the plant widening from it up to its full size at the buds. `snip` is when the first bud
 * is cut in Vandal's `harvest` and `sound` when the scissors are heard in their file (ms): the sound is started so
 * that the two fall together. `back` is how long the column takes to come back.
 */
const HARVEST = { big: 1.9, pot: 0.66, grow: 460, hold: 140, foot: 0.4, snip: 340, sound: 190, back: 320 };
/** The grown plant's rig (Vandal: shared/plant.ts): its foot bone, the next one up, and how far apart they are. */
const STEM = { foot: 'planta_1', above: 'planta_2', length: 415 };
/**
 * Two of the Hotbox's clouds fusing, in ms: the breath before (`lean`), the flight of the one that goes (`fly`, turning
 * `turn` radians as it shrinks), and the swell of the one that stays (`swell`, `size` over its own).
 */
const FUSE = { lean: 110, fly: 300, turn: 0.5, swell: 520, size: 0.42 };
const TEMPO = { quiet: 450, after: 950, beat: 320, pulse: 1.3 };
/** Speeding up all the way down: gravity. */
const gravity = (t: number) => t * t;
/** How much longer each column still to come waits, in ms, while one more sack would start a bonus. */
const ANTICIPATION = 700;
/**
 * The camera of the anticipation, as in Sinkin' Rich (user, 2026-12-16): while a column is held back the whole scene
 * (the room, the tray, the leaves; not the keys) zooms in (`zoom`: how close), leaning towards that column (`lean`: 0
 * the board's middle, 1 the column's), getting there at `zoomIn` and going back at `zoomOut` (per second); and every
 * symbol down but the sacks is shaded by `dim`. A column is held back once `from` sacks are down (3, one short of a
 * bonus: user, 2026-12-16, after a day with 2; inside a bonus it is one short of the retrigger), while the bonus is not yet won and can
 * still come with one more sack from that column and from each one after it.
 */
const TEASE = { zoom: 1.12, lean: 0.5, zoomIn: 5, zoomOut: 4, dim: 0.6, from: 3 };
/**
 * The lamps of the anticipation (user, 2026-12-16): ultraviolet light out of the top and the foot of the column being
 * waited for, as from a blacklight tube at each end. It does not run the length of the column: gone `reach` cells in.
 * `wide` is its width in cells (soft at the sides), `on`/`off` how fast it comes and goes (per second), `flicker` how
 * much it wavers.
 */
const UV = { reach: 1.45, wide: 1.5, on: 9, off: 6, flicker: 0.12 };
/** The light of one lamp, painted once: the tube along the top edge, its glow fanning out below. */
const uvTexture = () => {
  const [w, h] = [96, 128];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d')!;
  const image = pen.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = (x / (w - 1) - 0.5) * 2;
      const spread = 0.42 + 0.2 * v;
      const glow = Math.pow(1 - v, 1.9) * Math.exp(-(u * u) / (2 * spread * spread));
      const tube = Math.exp(-v / 0.045) * Math.exp(-(u * u) / (2 * 0.5 * 0.5));
      const edge = Math.min(1, (1 - Math.abs(u)) / 0.15);
      // Deep ultraviolet away from the tube, a pale hot violet right at it.
      const hot = Math.min(1, tube + 0.35 * Math.pow(1 - v, 6));
      const i = (y * w + x) * 4;
      image.data[i] = 118 + (232 - 118) * hot;
      image.data[i + 1] = 38 + (190 - 38) * hot;
      image.data[i + 2] = 255;
      image.data[i + 3] = 255 * Math.min(1, 1.15 * glow + tube) * edge;
    }
  }
  pen.putImageData(image, 0, 0);
  return Texture.from(canvas);
};

/**
 * The beam of Full Power's lamp (user, 2026-12-16: "un haz de luz ultravioleta en cono, como en la otra lámpara"): the
 * same ultraviolet as the anticipation's, in a cone from the mouth of the shade down to the foot of the seedling's
 * cell. `mouth` is how far over the middle of that cell it starts, `top`/`foot` its width there and at the foot (all
 * in cells); `flicker` as in UV.
 */
const BEAM = { mouth: 0.87, top: 0.55, foot: 1.55, flicker: 0.1 };
/** The cone, painted once: narrow and hot at the top, wider and fainter down, soft at the sides and at its end. */
const beamTexture = () => {
  const [w, h] = [128, 160];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d')!;
  const image = pen.createImageData(w, h);
  const narrow = BEAM.top / BEAM.foot;
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    const half = narrow + (1 - narrow) * v;
    for (let x = 0; x < w; x++) {
      const u = Math.abs((x / (w - 1) - 0.5) * 2);
      // Inside the cone, brighter along its middle; its sides soften as it widens.
      const side = Math.max(0, Math.min(1, (half - u) / (0.1 + 0.22 * v)));
      const body = side * side * (3 - 2 * side) * (0.55 + 0.45 * Math.exp(-((u / half) ** 2) * 2.2));
      // It thins out fast on its way down: over the plant it is a veil, not a wash (user, 2026-12-16: it burnt it out).
      const fall = (0.1 + 0.9 * Math.pow(1 - v, 2.1)) * Math.min(1, (1 - v) / 0.16) * Math.min(1, v / 0.03);
      const hot = Math.min(1, 0.9 * Math.pow(1 - v, 5) * Math.exp(-((u / half) ** 2) * 3));
      const i = (y * w + x) * 4;
      image.data[i] = 118 + (232 - 118) * hot;
      image.data[i + 1] = 38 + (190 - 38) * hot;
      image.data[i + 2] = 255;
      image.data[i + 3] = 255 * Math.min(1, 0.85 * body * fall + 0.5 * hot);
    }
  }
  pen.putImageData(image, 0, 0);
  return Texture.from(canvas);
};

const artOf = (cell: Cell) => {
  const name = nameOf(cell)!;
  if (name === DROP && bongs) return BONG;
  if (name !== PLANT) return PICTURE[name] ?? name;
  const plant = cell as Plant;
  const stage = Math.max(1, Math.min(3, math.pan.layers - plant.layers + 1));
  // Grown, its buds are of the colour of its prize's range (user, 2026-12-16), the aura's own.
  return stage === 3 ? GROWN[tierOf(plant.prize)] : `plant_${stage}`;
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

/** Matrices `Tile.follow` works with, shared by every tile. */
const SCRATCH = { inTile: new Matrix(), moved: new Matrix(), bone: new Matrix() };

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
  /** Holds the value: on a bong it is moved every frame as the glass moves (`follow`); otherwise it keeps still. */
  private readonly figure = new Container();
  /** What the figure rides on while a bong is shown: its sprite, the bone and slot, and the bone at rest, undone. */
  private ride: { sprite: AnimSprite; bone: number; slot: number; rest: Matrix } | null = null;
  /** A seedling's light and motes, in the colour of its prize's range (aura.ts). */
  private readonly aura = new Aura();
  cell: Cell | null = null;

  constructor(private readonly t: GameTools<Key>['t'], private readonly art: Map<string, Asset>) {
    super();
    this.figure.addChild(this.value);
    this.addChild(this.aura.back, this.figure);
    this.figure.onRender = () => this.follow();
  }

  /** A bone of a sprite as a matrix in the sprite's own measures (the pose keeps them y up; the screen is y down). */
  private static boneOf(sprite: AnimSprite, bone: number, into: Matrix) {
    const w = sprite.pose.world;
    const o = bone * 6;
    return into.set(w[o], -w[o + 1], -w[o + 2], w[o + 3], w[o + 4], -w[o + 5]);
  }

  /**
   * The figure on a bong goes where the glass goes: whatever its chamber's bone has done since rest (rocked, popped,
   * dropped in, shrunk into the smoke) is done to the figure too, and it fades as the glass fades.
   */
  private follow() {
    const ride = this.shownName === BONG ? this.ride : null;
    if (!ride) return;
    const { sprite } = ride;
    // The sprite inside the tile: scaled about its pivot.
    const inTile = SCRATCH.inTile.set(sprite.scale.x, 0, 0, sprite.scale.y, sprite.x - sprite.scale.x * sprite.pivot.x, sprite.y - sprite.scale.y * sprite.pivot.y);
    const moved = SCRATCH.moved.copyFrom(inTile).append(Tile.boneOf(sprite, ride.bone, SCRATCH.bone)).append(ride.rest).append(inTile.invert());
    this.figure.setFromMatrix(moved);
    this.figure.alpha = sprite.pose.slots[ride.slot]?.a ?? 1;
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
      // Just made, it is still at rest: that is the pose the figure was placed for.
      const bone = name === BONG ? sprite.pose.boneIndexOf(BONG_RIDE.bone) : -1;
      if (bone >= 0) {
        const slot = asset.doc.slots.findIndex((s) => s.name === BONG_RIDE.slot);
        this.ride = { sprite, bone, slot, rest: Tile.boneOf(sprite, bone, new Matrix()).invert() };
      }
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
    // The smoke comes out in a few different ways (Vandal's shared/out.ts: out, out_2, out_3): neighbours get
    // different ones, so a win of many symbols is not the same cloud in every cell.
    const [c, r] = [Math.floor(this.x / CELL), Math.floor(this.y / CELL)];
    const variant = ['out', 'out_2', 'out_3'][(((c + r * 2) % 3) + 3) % 3];
    const name = sprite.animations.includes(variant) ? variant : 'out';
    return new Promise((done) => {
      // Mixed in: it may cut a win short.
      sprite.play(name, { mix: 0.08 });
      sprite.onComplete = () => {
        sprite.onComplete = undefined;
        done();
      };
    });
  }

  /**
   * The grown plant in perspective: its pot `k` times its size (1 lets it be), the rest of it as it was, the stem
   * between the two stretching. Done on its bones, so that the buds stay where the shears look for them.
   */
  taper(k: number) {
    const sprite = this.shown;
    if (!sprite) return;
    if (k === 1) return sprite.nudge(STEM.foot, null), sprite.nudge(STEM.above, null);
    sprite.nudge(STEM.foot, { scaleX: k, scaleY: k });
    sprite.nudge(STEM.above, { scaleX: 1 / k, scaleY: 1 / k, y: STEM.length * (1 / k - 1) });
  }

  /** The grown plant's buds are cut off by the shears (Vandal's `harvest`, shared/plant.ts). Resolves when they are. */
  harvest(): Promise<void> {
    const sprite = this.shown;
    if (!sprite?.animations.includes('harvest')) return Promise.resolve();
    return new Promise((done) => {
      sprite.play('harvest', { mix: 0.08 });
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
      // On a bong it is written on the glass of its chamber, and kept inside it.
      const onBong = this.shownName === BONG;
      this.value.scale.set(1);
      if (onBong) this.value.scale.set(Math.min(1, BONG_FIGURE.width / Math.max(1, this.value.width)));
      this.value.position.set(onBong ? BONG_FIGURE.x : 0, onBong ? BONG_FIGURE.y : 6);
      // Off a bong nothing carries it; on one, placed now and not a frame late.
      this.figure.setFromMatrix(Matrix.IDENTITY);
      this.figure.alpha = 1;
      this.follow();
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
    loadSmokeFall(),
  ]);
  const scene = new Container();
  const board = new Container();
  const [trayArt, logo, bong] = await Promise.all([loadAsset(`assets/frame/${TRAY.name}`, TRAY.name, TRAY.exportScale), Logo.load(), Bong.load()]);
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
  /** The camera of the anticipation (TEASE): the column it leans to, or null; how close it is and where it looks (page px). */
  let teaseCol: number | null = null;
  const cam = { zoom: 1, x: 0, y: 0, last: 0 };
  /** Where the cells are on the page (set as the scene is laid out). */
  const onPage = { x: 0, y: 0, k: 1 };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camera = (time: number) => {
    const dt = Math.min(0.1, time - cam.last);
    cam.last = time;
    const [cx, cy] = [onPage.x + (BOARD_W * onPage.k) / 2, onPage.y + (BOARD_H * onPage.k) / 2];
    const on = teaseCol !== null && !still;
    const to = on ? { zoom: TEASE.zoom, x: cx + ((teaseCol! + 0.5) * CELL * onPage.k - (BOARD_W * onPage.k) / 2) * TEASE.lean } : { zoom: 1, x: cam.x || cx };
    if (!on && cam.zoom === 1) return;
    const k = Math.min(1, dt * (on ? TEASE.zoomIn : TEASE.zoomOut));
    if (cam.zoom === 1) cam.x = cx;
    cam.zoom += (to.zoom - cam.zoom) * k;
    cam.x += (to.x - cam.x) * k;
    cam.y = cy;
    if (!on && Math.abs(cam.zoom - 1) < 0.001) cam.zoom = 1;
    // The page's layers zoom together (theme.css): the stage about a point of its own, the rest about the page's.
    if (cam.zoom === 1) for (const name of ['--cam-zoom', '--cam-x', '--cam-y', '--cam-sx', '--cam-sy']) game?.style.removeProperty(name);
    else {
      game?.style.setProperty('--cam-zoom', cam.zoom.toFixed(4));
      game?.style.setProperty('--cam-x', `${cam.x.toFixed(1)}px`);
      game?.style.setProperty('--cam-y', `${cam.y.toFixed(1)}px`);
      game?.style.setProperty('--cam-sx', `${(cam.x - tools.host.offsetLeft).toFixed(1)}px`);
      game?.style.setProperty('--cam-sy', `${(cam.y - tools.host.offsetTop).toFixed(1)}px`);
    }
  };
  // The anticipation's lamps (UV): one at the top and one at the foot of the column waited for, on the tray's floor.
  const uvLight = new Container();
  const uv = { col: -1, level: 0 };
  {
    const texture = uvTexture();
    for (const foot of [false, true]) {
      const lamp = new Sprite(texture);
      lamp.anchor.set(0.5, 0);
      lamp.width = UV.wide * CELL;
      lamp.height = UV.reach * CELL;
      if (foot) (lamp.scale.y *= -1), (lamp.y = BOARD_H);
      lamp.blendMode = 'add';
      uvLight.addChild(lamp);
    }
    uvLight.visible = false;
  }
  // Full Power's beams: one cone of ultraviolet under each of its lamps (see BEAM), lit by `fullPower`.
  const beams = new Container();
  const beamPool: { cone: Sprite; level: number }[] = [];
  let beamArt: Texture | null = null;
  /** The beam of lamp `n`, over the cell whose middle is (x, y): dark until its `level` is raised. */
  const beamAt = (n: number, x: number, y: number) => {
    const beam = (beamPool[n] ??= (() => {
      const cone = new Sprite((beamArt ??= beamTexture()));
      cone.anchor.set(0.5, 0);
      cone.blendMode = 'add';
      return { cone: beams.addChild(cone), level: 0 };
    })());
    beam.cone.width = BEAM.foot * CELL;
    beam.cone.height = (BEAM.mouth + 0.5) * CELL;
    beam.cone.position.set(x, y - BEAM.mouth * CELL);
    beam.level = 0;
    return beam;
  };
  const lamps = (time: number, dt: number) => {
    // The same uneven hum as the tubes', each beam a little out of step with the next.
    beamPool.forEach((beam, n) => {
      beam.cone.visible = beam.level > 0;
      beam.cone.alpha = beam.level * (1 - BEAM.flicker * (0.5 + 0.3 * Math.sin(time * 7.3 + n * 1.9) + 0.2 * Math.sin(time * 23.1 + 1.7 + n)));
    });
    // On to another column: the light goes out there and comes on here.
    if (teaseCol !== null && teaseCol !== uv.col) (uv.col = teaseCol), (uv.level = 0), (uvLight.x = (teaseCol + 0.5) * CELL);
    const on = teaseCol !== null;
    if (!on && uv.level === 0) return;
    uv.level = on ? Math.min(1, uv.level + dt * UV.on) : Math.max(0, uv.level - dt * UV.off);
    if (!on && uv.level === 0) uv.col = -1;
    uvLight.visible = uv.level > 0;
    // A tube's uneven hum: two slow waves and a quick one, never a clean pulse.
    uvLight.alpha = uv.level * (1 - UV.flicker * (0.5 + 0.3 * Math.sin(time * 7.3) + 0.2 * Math.sin(time * 23.1 + 1.7)));
  };
  let lampsAt = 0;
  /** Set once the overlay exists (it is made further down). */
  let overlayDraw = () => {};
  /** When a bonus sack last landed, in seconds (see THUD). */
  let thudAt = -10;
  const thud = () => (thudAt = performance.now() / 1000);
  const sway = () => {
    const time = performance.now() / 1000;
    camera(time);
    lamps(time, Math.min(0.1, time - lampsAt));
    lampsAt = time;
    overlayDraw();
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
  /** The smoke that brings Grow Room's multiplier to a prize, under the prizes; and the × it carries. */
  const puffs = new Container();
  prizes.addChildAt(puffs, 0);
  const timesPool = Array.from({ length: 3 }, () => {
    const label = new Lettering({ size: PRIZE.size });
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
  // Fan Blast's column of smoke: over the symbols and inside the tray (user, 2026-12-15), so it comes in from under
  // the top rim and gathers against the foot instead of lying over the frame. It is clipped where the rim begins, not
  // at the cells as the symbols are: the floor goes on a little past them, and a cut there showed as a straight edge.
  const smokeFall = new SmokeFall(CELL, ROWS, TRAY_RIM.top);
  cells.mask = mask;
  const smokeMask = new Graphics()
    .roundRect(-FLOOR_MARGIN, -FLOOR_MARGIN, BOARD_W + FLOOR_MARGIN * 2, BOARD_H + FLOOR_MARGIN * 2, GROW_LIGHT_CORNER + FLOOR_MARGIN)
    .fill(0xffffff);
  // The mask is on a box round it, not on the smoke itself, which is hidden between one Fan Blast and the next.
  const smokeBox = new Container();
  smokeBox.addChild(smokeFall);
  smokeBox.mask = smokeMask;
  // Full Power's lamps hang over the symbols, from above the tray: not clipped to its cells.
  const growLamps = new Container();
  let lampArt: Asset | null = null;
  void loadAsset('assets/effects/lampara', 'lampara', EXPORT_SCALE).then((asset) => (lampArt = asset), () => undefined);
  const lampPool: AnimSprite[] = [];
  const lampCables: Graphics[] = [];
  const cables = () => lampPool.forEach((lamp, n) => (lampCables[n].position.copyFrom(lamp.position), (lampCables[n].alpha = lamp.alpha), (lampCables[n].visible = lamp.visible)));
  /** A lamp hung over the cell at (x, y) in the board's units, unlit and still up out of sight (`in` brings it down). */
  const hang = (n: number, x: number, y: number) => {
    if (!lampArt) return null;
    // Its cable goes on up out of sight wherever it hangs (user, 2026-12-16: the rig's own ended in mid air): a
    // length of the same grey from where the rig's hangs, drawn under the lamp and kept with it (`cables`).
    if (!lampPool[n]) {
      const cable = new Graphics().rect(-POWER.cable * CELL * 0.5, -POWER.far * CELL, POWER.cable * CELL, (POWER.far - POWER.hook) * CELL).fill(0x2d2738);
      lampCables[n] = growLamps.addChild(cable);
    }
    const lamp = (lampPool[n] ??= growLamps.addChild(new AnimSprite(lampArt.doc, lampArt.textures)));
    lamp.scale.set(ART_SCALE * POWER.size);
    // The rig's origin is the bottom centre of its 1024 canvas: this puts the canvas' middle on the spot.
    lamp.pivot.set(0, -512);
    lamp.position.set(x, y - POWER.lamp * CELL);
    lamp.visible = true;
    lamp.alpha = 0;
    return lamp;
  };
  board.addChild(shadow, shade, frame, growLight, uvLight, mask, cells, smokeMask, smokeBox, beams, tagLayer);
  // Over the room's fittings (the grow light's bar, the fronds), on a canvas of their own (overlay.ts): the symbols
  // while they win (`winners`, not clipped to the cells either), Full Power's lamps and what is paid.
  const winners = new Container();
  const overlay = new Overlay(board, tools.host, game);
  overlay.root.addChild(winners, growLamps, prizes);
  void overlay.start();
  overlayDraw = () => (cables(), overlay.draw());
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
  // The bong (Grow Room's multiplier) stands on the table right of the tray, in front of its rim (user, 2026-12-15).
  // The prize signs come up over the board, in front of everything in the scene.
  const signs = new Celebration();
  signs.load();
  // The curtain of smoke that crosses the whole game, controls and all, going into a bonus.
  addHaze(tools.host);
  const curtain = new Curtain(game ?? tools.host);
  /** How long the hand takes to set the bong on the table, in ms (the `in` of Vandal's ui/bong). */
  const BONG_IN = bong.arrival;
  curtain.load();
  scene.addChild(logo, board, bong, meter, signs);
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
      // Upright, the bong has the meter's place over the board.
      bong.stand(TALL.width / 2, METER_H - 6, METER_H - 8, false);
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
    signs.place(board.position.x, board.position.y, BOARD_W, BOARD_H);
    const k = scene.scale.x;
    const cellsX = tools.host.offsetLeft + scene.position.x + (board.position.x - BOARD_W / 2) * k;
    const cellsY = tools.host.offsetTop + scene.position.y + (board.position.y - BOARD_H / 2) * k;
    Object.assign(onPage, { x: cellsX, y: cellsY, k });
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
      // The bong on the table right of the tray (user, 2026-12-15), its foot on the table's edge behind the tray's
      // bottom rim: large (user, same day: "hazlo más grande"), most of the room's width there and up to two thirds of
      // the tray's height. The small keys lie over its foot.
      const trayRight = PAD + BOARD_W + TRAY_RIM.side;
      const right = (area.width - scene.position.x) / scene.scale.x - trayRight;
      const tall = Math.min((right * 0.82) / Bong.aspect, (BOARD_H + TRAY_RIM.top + TRAY_RIM.bottom) * 0.66);
      // A little lower and further left than first tried (user, same day): its bowl comes over the tray's rim.
      bong.stand(trayRight + Math.max(right * 0.39, tall * Bong.aspect * 0.46), PAD + BOARD_H + TRAY_RIM.bottom * 1.05, tall);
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
      /** How many cascades in a row have won since the board was last dealt: it sets the win chime's pitch. */
      let chain = 0;
      const cents = (x: number) => Math.round(x * 100);
      // The smallest amount the currency shows, in the RGS's micro-units, read from how the engine writes one unit: a
      // count only passes through amounts the player could be paid, never through extra decimals.
      const coin = 10 ** (6 - (/[.,](\d+)\D*$/.exec(show.money(1_000_000))?.[1].length ?? 0));
      const snap = (micro: number) => Math.round(micro / coin) * coin;
      /** The total on the win plate (in hundredths of the bet) and the count that is taking it to `won`. */
      let plate = 0;
      let count = 0;
      let counting: Promise<void> = Promise.resolve();
      /** A prize of this many bets brings up its sign, if it is worth one, with the amount counting in its window. */
      /**
       * The title a prize of `bets` gets, if it is worth one. With `closing`, the sign that closes a bonus instead
       * (TOTAL), always: it counts as long, and sounds as, the title that total would have had.
       */
      const celebrate = async (bets: number, closing = false) => {
        const title = Celebration.of(bets);
        const sign = closing ? { ...TOTAL, count: bets > 0 ? (title?.count ?? TOTAL.count) : 0 } : title;
        if (!sign || fast || show.skipped()) return false;
        const total = show.bet * Math.min(bets, math.maxWin);
        const ticks = Math.round(sign.count / COUNT_TICK.every);
        const sounds = SIGN_SOUND[Math.min(Math.max(0, title ? SIGNS.indexOf(title) : 0), SIGN_SOUND.length - 1)];
        let [tick, landed] = [0, false];
        const say = (k: number) => {
          // The figure ticks as it climbs, higher and (the count eases out) slower, and lands on its sign's chord.
          if (k >= 1) {
            if (!landed && !show.skipped()) sfx(sounds.end);
            landed = true;
          } else if (Math.floor(k * ticks) > tick) {
            tick = Math.floor(k * ticks);
            sfx('count', { rate: 2 ** (sounds.tick / 12 + k), gain: COUNT_TICK.gain });
          }
          return show.money(k >= 1 ? total : snap(total * k));
        };
        await signs.show(sign, say, { wait, tween: (ms, step) => tween(ms, step), skipped: () => show.skipped() });
        return true;
      };
      const climb = (to: number) => {
        won = Math.min(to, cents(math.maxWin));
        const [from, target, mine] = [plate, won, ++count];
        if (fast || target <= from) {
          plate = target;
          show.win(target / 100);
          return;
        }
        let said = -1;
        counting = show.tween(COUNT.total, (k) => {
          // A later win counts on from wherever this one had reached.
          if (mine !== count) return;
          plate = from + (target - from) * k;
          const micro = k >= 1 ? -1 : snap((show.bet * plate) / 100);
          if (micro === said) return;
          said = micro;
          show.win(k >= 1 ? target / 100 : micro / show.bet);
        }, ease.out);
      };

      const grid = new Grid();
      grid.deal(tiles.map((column) => column.map((tile) => tile.cell!)));
      /** Hotbox keeps its drops from one free spin to the next (not those of the spin that started it). */
      let held = false;
      let bonus: { label: string; total: number } | null = null;
      bongs = false;
      /** Whether this round had a bonus: its end already had its stinger. */
      let hadBonus = false;
      /**
       * Grow Room's multiplier is read on the bong. Hotbox shows no total (user, 2026-12-16: "hay que quitar la suma
       * total de multiplicadores"): each cloud carries its own and the plate that summed them stays hidden.
       */
      const showMeter = (times: number) => {
        meter.visible = false;
        bong.show(!!bonus && !grid.sticky, fast);
        meterValue.text = t('times', { n: times });
        bong.set(times, meterValue.text);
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
        // Written whole first, to be placed by its full width; then it counts up to it as it pops in.
        const amount = Math.round(show.bet * pay);
        label.text = show.money(amount);
        const half = (label.width / 2) || 0;
        const x = list.reduce((sum, [c]) => sum + c * CELL + CELL / 2, 0) / list.length;
        const y = list.reduce((sum, [, r]) => sum + centre(r), 0) / list.length;
        const cx = Math.min(BOARD_W - half - 8, Math.max(half + 8, x));
        const cy = Math.min(BOARD_H - PRIZE.size, Math.max(PRIZE.size, y));
        label.position.set(cx, cy);
        label.alpha = 1;
        label.visible = true;
        void show.tween(COUNT.prize, (k) => label.visible && (label.text = show.money(k >= 1 ? amount : snap(amount * k))), ease.out);
        void (async () => {
          await show.tween(PRIZE.pop, (k) => label.scale.set(0.4 + 0.6 * k), ease.back);
          await show.wait(PRIZE.stay);
          await show.tween(PRIZE.fade, (k) => ((label.alpha = 1 - k), (label.y = cy - PRIZE.rise * k)), ease.linear);
          label.visible = false;
        })();
      }

      /** A drawn piece of smoke on the puffs' layer, this wide, gone by itself when `ms` have run: `step` moves it. */
      const wisp = (piece: string, ms: number, step: (sprite: Sprite, k: number) => void, curve = ease.out) => {
        const sprite = new Sprite(smokePiece(piece));
        sprite.anchor.set(0.5);
        puffs.addChild(sprite);
        step(sprite, 0);
        void show.tween(ms, (k) => step(sprite, k), curve).then(() => sprite.destroy());
      };
      const wide = (sprite: Sprite, px: number, flip = false) => sprite.scale.set(((flip ? -1 : 1) * px) / sprite.texture.width, px / sprite.texture.width);

      /**
       * Grow Room: a prize multiplied before the player's eyes (SMOKED). Written as the symbols pay it; the bong blows
       * a puff of smoke with the ×N riding on it, which flies over in an arc and bursts beside the prize; the × goes
       * into the prize, which counts up to what it pays (`counted` then: the win plate climbs) and throws off a ring
       * of smoke. Done once the prize has its full figure; it floats away by itself.
       */
      let nextTimes = 0;
      async function showSmoked(list: Pos[], pay: number, times: number, counted: () => void) {
        const label = prizePool[nextPrize++ % prizePool.length];
        const by = timesPool[nextTimes++ % timesPool.length];
        const full = Math.round(show.bet * pay);
        const base = snap(full / times);
        // Placed by the full figure and the × side by side, inside the board's edge.
        label.scale.set(1);
        by.scale.set(1);
        label.text = show.money(full);
        by.text = t('times', { n: times });
        const [lw, bw] = [label.width || 0, by.width || 0];
        const all = lw + SMOKED.gap + bw;
        const x = list.reduce((sum, [c]) => sum + c * CELL + CELL / 2, 0) / list.length;
        const y = list.reduce((sum, [, r]) => sum + centre(r), 0) / list.length;
        const cx = Math.min(BOARD_W - all / 2 - 8, Math.max(all / 2 + 8, x));
        const cy = Math.min(BOARD_H - PRIZE.size, Math.max(PRIZE.size, y));
        const [lx, bx] = [cx - all / 2 + lw / 2, cx + all / 2 - bw / 2];
        label.text = show.money(base);
        label.position.set(lx, cy);
        label.alpha = 1;
        label.visible = true;
        void show.tween(PRIZE.pop, (k) => label.scale.set(0.4 + 0.6 * k), ease.back);

        // The bong blows: the puff leaves its mouth with the × on it.
        bong.gulp();
        sfx('pop', { rate: 0.8, gain: 0.7 });
        const from = prizes.toLocal(bong.mouth());
        const top = { x: (from.x + bx) / 2, y: Math.min(from.y, cy) - SMOKED.arc };
        const puff = SMOKED.puff.map((part, i) => {
          const sprite = new Sprite(smokePiece(part.piece));
          sprite.anchor.set(0.5);
          puffs.addChild(sprite);
          return { sprite, part, i };
        });
        by.alpha = 1;
        by.visible = true;
        let shed = 0;
        await show.tween(SMOKED.fly, (k) => {
          const v = 1 - k;
          const px = v * v * from.x + 2 * v * k * top.x + k * k * bx;
          const py = v * v * from.y + 2 * v * k * top.y + k * k * cy;
          const grow = 0.35 + 0.65 * Math.min(1, k / 0.4);
          for (const { sprite, part, i } of puff) {
            sprite.position.set(px + part.x * grow, py + part.y * grow);
            wide(sprite, part.width * grow * (1 + 0.08 * Math.sin(k * 9 + i * 2)), i % 2 === 1);
            sprite.rotation = part.turn * k * 2.2;
            sprite.alpha = Math.min(1, k * 8) * 0.95;
          }
          by.position.set(px, py);
          by.scale.set(grow * 0.85);
          // It sheds smoke on its way: a different wisp each time, left behind, swelling and thinning away.
          while (shed < SMOKED.trail.length && k > (shed + 1) / (SMOKED.trail.length + 1.5)) {
            const n = shed++;
            const turn = (n % 2 ? -1 : 1) * (0.4 + 0.2 * n);
            wisp(SMOKED.trail[n], 520, (sprite, q) => {
              sprite.position.set(px, py - 14 * q);
              wide(sprite, (50 + 14 * n) * grow * (1 + 0.9 * q), n % 2 === 1);
              sprite.rotation = turn * q;
              sprite.alpha = 0.6 * (1 - q);
            });
          }
        }, ease.inOut);
        for (const { sprite } of puff) sprite.destroy();

        // It bursts beside the prize, behind the ×, which lands with a swell.
        SMOKED.burst.forEach((part, i) =>
          wisp(part.piece, 620 + 60 * i, (sprite, k) => {
            sprite.position.set(bx + part.x * k, cy + part.y * k - 10 * k * k);
            wide(sprite, part.width * (0.45 + 0.55 * k), i % 2 === 1);
            sprite.rotation = (i % 2 ? -1 : 1) * 0.5 * k;
            sprite.alpha = 0.9 * (1 - k ** 1.6);
          }),
        );
        sfx('pop', { rate: 1.25 });
        by.position.set(bx, cy);
        await show.tween(240, (k) => by.scale.set(k < 0.5 ? 0.4 + 2.1 * k : 1.45 - 0.9 * (k - 0.5)), ease.out);
        await show.wait(SMOKED.hold);

        // The × goes into the prize, and the prize counts up to what it pays.
        await show.tween(SMOKED.merge, (k) => (by.position.set(bx + (lx - bx) * 0.7 * k, cy), by.scale.set(1 - 0.7 * k), (by.alpha = 1 - k)), ease.linear);
        by.visible = false;
        counted();
        const [fromX, toX] = [lx, cx];
        await show.tween(SMOKED.count, (k) => ((label.text = show.money(k >= 1 ? full : snap(base + (full - base) * k))), (label.x = fromX + (toX - fromX) * k)), ease.out);
        tone(1320, 0.16, 0.1, 'sine');
        SMOKED.ring.forEach((part, i) =>
          wisp(part.piece, 560 + 50 * i, (sprite, k) => {
            sprite.position.set(cx + part.x * (0.35 + 0.65 * k), cy + part.y * (0.35 + 0.65 * k));
            wide(sprite, part.width * (0.5 + 0.5 * k), i % 2 === 0);
            sprite.rotation = (i % 2 ? 1 : -1) * 0.6 * k;
            sprite.alpha = 0.75 * (1 - k);
          }),
        );
        void (async () => {
          await show.tween(220, (k) => label.scale.set(1 + 0.35 * Math.sin(Math.PI * k)), ease.linear);
          await show.wait(SMOKED.stay);
          await show.tween(PRIZE.fade, (k) => ((label.alpha = 1 - k), (label.y = cy - PRIZE.rise * k)), ease.linear);
          label.visible = false;
        })();
      }
      /**
       * The base game's clouds multiply what the spin paid (CLOUDED): `before` and `after` in bets. `counted` runs as
       * the figure starts counting up (the win plate climbs with it). The clouds stay on the board.
       */
      async function showClouded(list: Pos[], before: number, after: number, counted: () => void) {
        const label = prizePool[nextPrize++ % prizePool.length];
        const by = timesPool[nextTimes++ % timesPool.length];
        const [base, full] = [Math.round(show.bet * before), Math.round(show.bet * after)];
        const clouds = [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const total = clouds.reduce((sum, pos) => sum + (grid.get(pos) as Drop).v, 0);
        // Across the middle of the board, unless a cloud is in that row: then the row nearest the middle with none.
        const taken = new Set(clouds.map(([, r]) => r));
        const rows = Array.from({ length: ROWS }, (_, r) => r).sort((a, b) => Math.abs(a - (ROWS - 1) / 2) - Math.abs(b - (ROWS - 1) / 2) || b - a);
        const cy = centre(rows.find((r) => !taken.has(r)) ?? rows[0]);
        // Placed by the widest it gets: the full figure and the whole × side by side.
        label.scale.set(CLOUDED.scale);
        by.scale.set(CLOUDED.scale);
        label.text = show.money(full);
        by.text = t('times', { n: total });
        const [lw, bw] = [label.width || 0, by.width || 0];
        const span = lw + CLOUDED.gap + bw;
        const cx = BOARD_W / 2;
        const [lx, bx] = [cx - span / 2 + lw / 2, cx + span / 2 - bw / 2];
        label.text = show.money(base);
        label.position.set(lx, cy);
        label.alpha = 1;
        label.visible = true;
        by.visible = false;
        const others = all().filter((tile) => !clouds.some((pos) => at(pos) === tile));
        void show.tween(200, (k) => others.forEach((tile) => (tile.tint = shade(CLOUDED.dim * k))), ease.out);
        await show.tween(PRIZE.pop, (k) => label.scale.set(CLOUDED.scale * (0.4 + 0.6 * k)), ease.back);
        await show.wait(160);

        // Each cloud in turn: a hop, and what it is worth flies over on a wisp of smoke into the ×.
        let sum = 0;
        await Promise.all(clouds.map(async (pos, i) => {
          await show.wait(i * CLOUDED.every);
          const tile = at(pos);
          const value = (grid.get(pos) as Drop).v;
          void show.tween(260, (k) => tile.scale.set(1 + CLOUDED.hop * Math.sin(Math.PI * k)), ease.linear);
          sfx('pop', { rate: 0.9 + 0.08 * i, gain: 0.7 });
          const flyer = new Lettering({ size: 44 });
          flyer.text = t('times', { n: value });
          prizes.addChild(flyer);
          const from = { x: tile.x, y: tile.y };
          const top = { x: (from.x + bx) / 2, y: Math.min(from.y, cy) - CLOUDED.arc };
          let shed = 0;
          await show.tween(CLOUDED.fly, (k) => {
            const v = 1 - k;
            const [px, py] = [v * v * from.x + 2 * v * k * top.x + k * k * bx, v * v * from.y + 2 * v * k * top.y + k * k * cy];
            flyer.position.set(px, py);
            flyer.scale.set(0.8 + 0.5 * Math.sin(Math.PI * k));
            while (shed < 3 && k > (shed + 1) / 4.5) {
              const n = shed++;
              wisp(SMOKED.trail[(n + i) % SMOKED.trail.length], 480, (sprite, q) => {
                sprite.position.set(px, py - 12 * q);
                wide(sprite, (46 + 12 * n) * (1 + 0.9 * q), (n + i) % 2 === 1);
                sprite.rotation = (n % 2 ? -1 : 1) * 0.5 * q;
                sprite.alpha = 0.55 * (1 - q);
              });
            }
          }, ease.inOut);
          flyer.destroy();
          sum += value;
          by.text = t('times', { n: sum });
          by.position.set(bx, cy);
          by.alpha = 1;
          by.visible = true;
          tone(660 + 90 * i, 0.12, 0.08, 'sine');
          await show.tween(220, (k) => by.scale.set(CLOUDED.scale * (1 + 0.45 * Math.sin(Math.PI * k))), ease.linear);
        }));
        by.text = t('times', { n: total });
        await show.wait(CLOUDED.hold);

        // The × goes into the figure, and the figure counts up to what the spin pays now.
        await show.tween(CLOUDED.merge, (k) => (by.position.set(bx + (lx - bx) * 0.7 * k, cy), by.scale.set(CLOUDED.scale * (1 - 0.7 * k)), (by.alpha = 1 - k)), ease.linear);
        by.visible = false;
        counted();
        // As the × goes in, a cloud of smoke bursts out from behind the figure and thins away while it counts up.
        sfx('pop', { rate: 0.7 });
        SMOKED.burst.forEach((part, n) =>
          wisp(part.piece, 700 + 70 * n, (sprite, k) => {
            sprite.position.set(cx + part.x * 1.9 * k, cy + part.y * 1.5 * k - 14 * k * k);
            wide(sprite, part.width * 1.7 * (0.5 + 0.5 * k), n % 2 === 1);
            sprite.rotation = (n % 2 ? -1 : 1) * 0.6 * k;
            sprite.alpha = 0.95 * (1 - k ** 1.8);
          }),
        );
        await show.tween(CLOUDED.count, (k) => ((label.text = show.money(k >= 1 ? full : snap(base + (full - base) * k))), (label.x = lx + (cx - lx) * k)), ease.out);
        tone(1320, 0.16, 0.1, 'sine');
        SMOKED.ring.forEach((part, i) =>
          wisp(part.piece, 560 + 50 * i, (sprite, k) => {
            sprite.position.set(cx + part.x * 1.3 * (0.35 + 0.65 * k), cy + part.y * 1.3 * (0.35 + 0.65 * k));
            wide(sprite, part.width * 1.2 * (0.5 + 0.5 * k), i % 2 === 0);
            sprite.rotation = (i % 2 ? 1 : -1) * 0.6 * k;
            sprite.alpha = 0.75 * (1 - k);
          }),
        );
        await show.tween(240, (k) => label.scale.set(CLOUDED.scale * (1 + 0.3 * Math.sin(Math.PI * k))), ease.linear);
        await show.wait(CLOUDED.stay);
        void show.tween(220, (k) => others.forEach((tile) => (tile.tint = shade(CLOUDED.dim * (1 - k)))), ease.out).then(() => others.forEach((tile) => (tile.tint = 0xffffff)));
        await show.tween(PRIZE.fade, (k) => ((label.alpha = 1 - k), (label.y = cy - PRIZE.rise * k)), ease.linear);
        label.visible = false;
        label.scale.set(1);
        by.scale.set(1);
      }
      /** What Grow Room's bong multiplies this step's prizes by, when that is to be shown (0 if not). */
      const smoked = (times?: number) => (bonus && !grid.sticky && !fast && !show.skipped() && times && times > 1 ? times : 0);

      /** The tint of a symbol shaded by `k` (0 to 1) towards the room's dusk violet. */
      const shade = (k: number) => {
        const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
        const [r, g, b] = [(WIN_LIGHT.dim >> 16) & 255, (WIN_LIGHT.dim >> 8) & 255, WIN_LIGHT.dim & 255];
        return (mix(255, r) << 16) | (mix(255, g) << 8) | mix(255, b);
      };

      /**
       * A win, as in Sinkin' Rich: the winners come to the front, light up with a glow of their own colour behind them
       * and play their win animation; the rest are shaded (tinted, not faded: a symbol is many pieces) the whole time.
       * It lasts as long as the longest win animation among them, `ms` at least.
       */
      async function highlight(list: Pos[], ms = 480) {
        const lit = new Set(list.map(at));
        if (!fast) lit.forEach((tile) => tile.win());
        // In front of everything while they win: over the frame and the room's fittings (user, 2026-12-16).
        for (const tile of lit) winners.addChild(tile);
        const length = Math.min(WIN_LIGHT.most, Math.max(ms, ...[...lit].map((tile) => tile.winLength)));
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
        for (const tile of lit) if (tile.parent === winners) cells.addChild(tile);
      }

      /** A whole new board drops in, column after column. A drop held in Hotbox does not move. */
      async function deal(next: Cell[][]) {
        const staying = (c: number, r: number) => held && nameOf(grid.cells[c][r]) === DROP;
        const stays = tiles.map((column, c) => column.map((_, r) => staying(c, r)));
        sfx('spin');
        // A seedling left from the last spin was not harvested: it wilts as the board clears.
        if (tiles.some((column, c) => column.some((tile, r) => !stays[c][r] && isPlant(tile.cell)))) sfx('wilt');
        // They fall all the way out under the tray's rim, solid to the end (user, 2026-12-16: they used to fade away
        // half way down), column after column like the new ones come (user, same day). The new board starts coming
        // once the first column is out: each new column waits for its own old one.
        const outs = tiles.map(async (column, c) => {
          await wait(c * FALL.leave);
          await tween(FALL.clear, (k) => column.forEach((tile, r) => !stays[c][r] && (tile.y = centre(r) + k * (BOARD_H + CELL))), gravity);
        });
        await outs[0];
        grid.deal(next);
        held = grid.sticky;
        // Anticipation (TEASE): once enough sacks are down and the bonus can still come, every column still to come
        // waits a little longer, and those sacks play their teaser until the board is full.
        const sacks = (upTo: number) => next.slice(0, upTo).flat().filter((cell) => nameOf(cell) === LAMP).length;
        let extra = 0;
        /** Whether column `c` is held back for the anticipation. */
        // Inside a bonus the sacks wanted are the retrigger's, fewer than the ones that start it.
        const need = bonus ? AGAIN : NEED;
        const heldBack = (c: number) => !fast && c > 0 && c < COLS && sacks(c) >= Math.min(TEASE.from, need - 1) && sacks(c) < need && sacks(c) + (COLS - c) >= need;
        const delays = tiles.map((_, c) => (heldBack(c) ? (extra += ANTICIPATION) : extra) + c * FALL.stagger);
        const teasing: Tile[] = [];
        /** The anticipation's shade: every symbol down but the sacks, while a column is held back. */
        const shadeDown = (upTo: number) => {
          for (let d = 0; d <= upTo; d++) tiles[d].forEach((tile) => (tile.tint = teaseCol !== null && nameOf(tile.cell) !== LAMP ? shade(TEASE.dim) : 0xffffff));
        };
        await Promise.all(tiles.map(async (column, c) => {
          await Promise.all([wait(delays[c]), outs[c]]);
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
          if (heldBack(c + 1)) {
            for (let d = 0; d <= c; d++) tiles[d].forEach((tile) => nameOf(tile.cell) === LAMP && !teasing.includes(tile) && (tile.tease(true), teasing.push(tile)));
          }
          // The camera goes to the next column if it is held back, and back out once none is.
          teaseCol = heldBack(c + 1) && !show.skipped() ? c + 1 : null;
          shadeDown(c);
        }));
        teaseCol = null;
        shadeDown(COLS - 1);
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

      /**
       * Fan Blast: a column of smoke pours down `col` and hides it (smokefall.ts); under it the cells of `list` turn
       * into smoke clouds, which come out of the smoke as it clears. The other columns are shaded meanwhile.
       */
      /** A seedling shoots up a stage: thin and tall from its foot, over its height, and back with a wobble. */
      async function shootUp(tile: Tile) {
        if (fast || show.skipped()) return;
        const home = tile.y;
        await tween(POWER.step, (k) => {
          const up = k < 0.35 ? k / 0.35 : 1;
          const back = k < 0.35 ? 0 : (k - 0.35) / 0.65;
          const tall = 0.55 + 0.45 * up + POWER.stretch * Math.sin(Math.PI * Math.min(1, k / 0.6)) * (1 - back) - 0.06 * Math.sin(Math.PI * 2 * back) * (1 - back);
          tile.scale.set(1 - 0.45 * (tall - 1), tall);
          // Rooted: it grows from the foot of its cell.
          tile.y = home + (1 - tall) * CELL * HARVEST.foot;
        }, ease.linear);
        tile.scale.set(1);
        tile.y = home;
      }

      /**
       * THE HARVEST of grown plants, the last thing a step pays (user, 2026-12-16: the growth was hardly seen): each
       * swells to two cells, up into the cell over it (down, in the top row), shoving the symbol there out of its way;
       * the shears cut its buds, with their sound (Vandal's `harvest`), and what it pays comes up once cut (`paid`);
       * then it leaves in its smoke and the neighbour springs back. `before` is called as the plants start to swell.
       */
      async function harvest(list: Pos[], paid: () => void | Promise<void>, before?: () => void) {
        if (!list.length) return;
        if (fast || show.skipped()) {
          await paid();
          await remove(list);
          return;
        }
        const cut = new Set(list.map(at));
        /** Every symbol moved out of a plant's way: where it was and which way it goes. */
        const moved = new Map<Tile, { home: number; way: number }>();
        const grown = list.map((pos) => {
          const [c, r] = pos;
          const tile = at(pos);
          // Up, unless it stands in the top row.
          const way = r > 0 ? -1 : 1;
          for (let row = r + way; row >= 0 && row < ROWS; row += way) {
            const beside = tiles[c][row];
            if (beside.cell !== null && !cut.has(beside) && !moved.has(beside)) moved.set(beside, { home: beside.y, way });
          }
          cells.addChild(tile);
          return { tile, way, home: tile.y };
        });
        const shift = (k: number) => moved.forEach(({ home, way }, tile) => (tile.y = home + way * CELL * k));
        before?.();
        sfx('grow', { rate: 2 ** (10 / 12) });
        // Past its size and back: it swells with a bounce.
        const swell = (k: number) => 1 - (1 - k) ** 3 + 0.12 * Math.sin(Math.PI * k) * (1 - k);
        await tween(HARVEST.grow, (k) => {
          const e = swell(k);
          for (const { tile, way, home } of grown) {
            const size = 1 + (HARVEST.big - 1) * e;
            tile.scale.set(size);
            tile.taper(1 + (HARVEST.pot - 1) * Math.min(1, e));
            tile.y = home + way * (size - 1) * CELL * HARVEST.foot;
          }
          shift(e);
        }, ease.linear);
        await wait(HARVEST.hold);
        // The cut: the scissors are heard as the first bud comes off.
        const cutting = Promise.all(grown.map(({ tile }) => tile.harvest()));
        await wait(Math.max(0, HARVEST.snip - HARVEST.sound));
        sfx('harvest');
        // What it pays comes up when the buds are off: over the cut it hid it.
        await cutting;
        await paid();
        // Gone in its smoke; the column comes back into its place.
        void tween(HARVEST.back, (k) => shift(1 - (1 - (1 - k) ** 2 + 0.1 * Math.sin(Math.PI * k))), ease.linear).then(() => shift(0));
        await remove(list);
        for (const { tile, home } of grown) (tile.y = home), tile.taper(1);
      }

      /**
       * FULL POWER (user, 2026-12-16: "que caiga la luz, se encienda y crezca la planta"): the rest of the board falls
       * into shadow, a grow lamp drops on its cable over every seedling (Vandal: effects/lampara), one a beat after
       * the other, stutters on, and in its light the seedling shoots up stage after stage until it is grown, its buds
       * in the colour of its prize. The lamps are pulled away as the plants swell and are harvested together, each
       * with its prize.
       */
      async function fullPower(list: Pos[], prizes: number[], pay: number) {
        const paid = () => {
          climb(won + cents(pay));
          if (list.length <= 6) list.forEach((pos, i) => showPrize([pos], prizes[i]));
          else showPrize(list, pay);
        };
        if (fast || show.skipped()) return harvest(list, paid);
        const plants = new Set(list.map(at));
        const others = tiles.flat().filter((tile) => !plants.has(tile));
        const dim = (k: number) => others.forEach((tile) => (tile.tint = shade(POWER.dim * k)));
        for (const tile of plants) cells.addChild(tile);
        void tween(POWER.up, dim, ease.linear);
        const hung: AnimSprite[] = [];
        // The symbol over a seedling makes room for its lamp (user, 2026-12-16: the lamp over another icon looked
        // odd): it shrinks away as the lamp comes down and pops back when it is pulled up.
        const cleared = new Set<Tile>();
        const room = (k: number) => cleared.forEach((tile) => tile.scale.set(k));
        await Promise.all(list.map(async (pos, i) => {
          await wait(i * POWER.stagger);
          const tile = at(pos);
          const lamp = hang(i, tile.x, tile.y);
          if (lamp) {
            hung.push(lamp);
            const over = pos[1] > 0 ? tiles[pos[0]][pos[1] - 1] : null;
            if (over && over.cell !== null && !plants.has(over) && !cleared.has(over)) {
              cleared.add(over);
              void tween(POWER.clear, (k) => over.scale.set(1 - k * k), ease.linear);
            }
            lamp.play('in');
            // Down from over the tray (the rig's own fall is a cell long), past its place and back.
            const [home, top] = [lamp.y, -POWER.from * CELL];
            await tween(POWER.drop, (k) => {
              const e = 1 - (1 - k) ** 3 + 0.25 * Math.sin(Math.PI * k) * (1 - k);
              lamp.y = top + (home - top) * e;
              lamp.alpha = Math.min(1, k * 5);
            }, ease.linear);
            lamp.play('on');
            tone(1400, 0.04, 0.05, 'square');
            // Its beam stutters on with it: two flickers, then lit.
            const beam = beamAt(i, tile.x, tile.y);
            await tween(POWER.on, (k) => (beam.level = k < 0.12 ? 0.8 : k < 0.26 ? 0.1 : k < 0.4 ? 0.9 : k < 0.52 ? 0.25 : Math.min(1, 0.6 + (k - 0.52) * 2)), ease.linear);
            beam.level = 1;
            lamp.play('lit', { loop: true });
          }
          let step = 0;
          while ((grid.get(pos) as Plant).layers > 0) {
            const plant = grid.get(pos) as Plant;
            grid.set(pos, { ...plant, layers: plant.layers - 1 });
            draw([pos]);
            cells.addChild(tile);
            sfx('grow', { rate: 2 ** ([0, 3, 5, 7, 10][Math.min(step++, 4)] / 12), gain: 0.8 });
            await shootUp(tile);
          }
        }));
        await wait(POWER.hold);
        void tween(120, (k) => beamPool.forEach((beam) => (beam.level = Math.min(beam.level, 1 - k))), ease.linear);
        hung.forEach((lamp) => {
          lamp.play('off');
          const home = lamp.y;
          void tween(POWER.away, (k) => {
            lamp.y = home + (-POWER.from * CELL - home) * k * k;
            lamp.alpha = Math.min(1, (1 - k) * 4);
          }, ease.linear);
        });
        // Back in its place before the plant under it swells and shoves it.
        await wait(POWER.away * 0.45);
        await tween(POWER.clear, (k) => room(k + 0.18 * Math.sin(Math.PI * k)), ease.linear);
        room(1);
        await harvest(list, paid);
        hung.forEach((lamp) => (lamp.visible = false));
        await tween(POWER.down, (k) => dim(1 - k), ease.linear);
        others.forEach((tile) => (tile.tint = 0xffffff));
      }

      async function fanBlast(col: number, list: Pos[], values: number[]) {
        const column = tiles[col];
        let turned = false;
        const turn = () => {
          if (turned) return;
          turned = true;
          list.forEach((pos, i) => grid.set(pos, { s: DROP, v: values[i] }));
          draw(list);
        };
        if (fast) return turn();
        const out = new Set<Tile>();
        tone(180, 0.7, 0.1, 'sine');
        smokeFall.start(col * CELL + CELL / 2, list.map(([, r]) => r), col === 0 ? -1 : col === COLS - 1 ? 1 : 0);
        await tween(smokeFall.length, (k) => {
          const ms = k * smokeFall.length;
          smokeFall.pose(ms);
          const dim = 0.75 * Math.min(1, ms / 260) * Math.min(1, (smokeFall.length - ms) / 300);
          for (const tile of all()) if (!column.includes(tile)) tile.tint = shade(dim);
          // Each symbol gives a little as the head of the smoke reaches it.
          column.forEach((tile, r) => (tile.y = centre(r) + CELL * 0.06 * smokeFall.push(r, ms)));
          if (ms >= smokeFall.coveredAt) turn();
          for (const [, r] of list) {
            const tile = column[r];
            const shown = smokeFall.reveal(r, ms);
            // The new cloud swells out of the smoke that gathered into it.
            tile.scale.set(turned && shown < 1 ? 0.5 + 0.5 * ease.back(shown) : 1);
            if (shown > 0 && !out.has(tile)) {
              out.add(tile);
              tile.land();
              tone(880 * 2 ** (out.size / 12), 0.18, 0.1, 'sine');
            }
          }
        }, ease.linear);
        turn();
        smokeFall.stop();
        for (const tile of all()) (tile.tint = 0xffffff), tile.scale.set(1);
        column.forEach((tile, r) => (tile.y = centre(r)));
        await wait(260);
      }

      /** Whether the free spin being shown had anything to look at (a win, a feature, clouds collected, more spins). */
      let eventful = false;
      /** A breath after a free spin, longer when it left something to read. */
      const breathe = () => wait(eventful ? TEMPO.after : TEMPO.quiet);
      for (const event of round.events) {
        if (fast && event.type === 'freespin' && event.played >= resumeAt) fast = false;
        if (!['reveal', 'freespin', 'bonus', 'bonusEnd', 'end'].includes(event.type)) eventful = true;
        switch (event.type) {
          case 'reveal': {
            chain = 0;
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
              await fanBlast(event.col, event.cells, event.values);
            } else {
              await fullPower(event.cells, event.prizes, event.pay);
            }
            break;
          }
          case 'cascade': {
            if (bonus && event.times) showMeter(event.times);
            // Each cascade that wins in a row plays the chime a step higher, up the F minor pentatonic so it stays in
            // the music's key, to an octave at most; the wins of one cascade share the step.
            const chime = 2 ** (CHAIN_STEPS[Math.min(chain, CHAIN_STEPS.length - 1)] / 12);
            if (event.wins.length) chain++;
            for (const win of event.wins) {
              const by = smoked(event.times);
              if (by) {
                sfx('win', { rate: chime });
                await Promise.all([highlight(win.cells), showSmoked(win.cells, win.pay, by, () => climb(won + cents(win.pay)))]);
                continue;
              }
              climb(won + cents(win.pay));
              showPrize(win.cells, win.pay);
              sfx('win', { rate: chime });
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
              // It is seen to grow: it shoots up from its foot as its picture changes (user, 2026-12-16).
              await Promise.all([highlight(event.scrapes, 360), ...event.scrapes.map((pos) => shootUp(at(pos)))]);
            }
            // What won leaves first; the grown plants are paid last, with the board to themselves (user, 2026-12-16).
            await remove(event.wins.flatMap((win) => win.cells));
            await harvest(event.cleaned.map(({ cell }) => cell), async () => {
              const by = smoked(event.times);
              await Promise.all(event.cleaned.map(({ cell, prize, pay }) => {
                if (by && pay) return showSmoked([cell], pay, by, () => climb(won + cents(pay)));
                climb(won + cents(pay ?? prize));
                showPrize([cell], pay ?? prize);
                return null;
              }));
            });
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
            // The clouds have no win of their own and do not leave (user, 2026-12-16): the spin's figure comes up
            // and they multiply it, as Sinkin' Rich's bubbles do.
            if (fast || show.skipped()) climb(cents(event.after));
            else await showClouded(event.cells, event.before, event.after, () => climb(cents(event.after)));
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
            // A BOUGHT BONUS has no base spin in its book (math/engine.js: it starts at `bonus`). The spin that brings
            // it is dealt here, as in Sinkin' Rich (user, 2026-12-16): the board spins, the sacks of that bonus are
            // seen to land, with the anticipation that goes with them, and they cheer; then the curtain.
            if (event === round.events[0] && !fast && !show.skipped()) {
              const board = boughtBoard(event.name);
              swingTags(0.35);
              await deal(board);
              swingTags(0.45);
              tone(760, 0.4, 0.14, 'sine');
              await highlight(grid.find(LAMP), 900);
              await wait(400);
            }
            grid.sticky = !!math.bonuses[event.name as keyof typeof math.bonuses]?.sticky;
            held = false;
            bongs = !grid.sticky;
            const label = t(event.name === 'hotbox' ? 'bonusHotbox' : 'bonusGrowRoom');
            bonus = { label, total: event.spins };
            hadBonus = true;
            /**
             * The game is dressed for the bonus: its music, its tag lit with the free spins. Not its meter: the hand
             * that sets the bong on the table is part of the bonus, and is seen (`arrive`).
             */
            const dress = () => {
              // Also when resuming into a bonus: the music is the bonus's from the first free spin shown.
              music.play(event.name === 'hotbox' ? 'hotbox' : 'grow_room');
              // The Hotbox is played in a room full of smoke (haze.ts).
              game?.toggleAttribute('data-hotbox', event.name === 'hotbox');
              const tag = tagOf(event.name);
              for (const other of [tags.grow_room, tags.hotbox]) other.light(other === tag, true);
              tag.spins(event.spins);
              show.spins(event.spins);
              tag.swing(0.6);
            };
            const arrive = () => showMeter(grid.sticky ? 0 : event.times);
            if (!fast) logo.win();
            tone(523, 0.2, 0.12, 'sine');
            await wait(300);
            tone(784, 0.4, 0.12, 'sine');
            // ITS SIGN: which bonus it is and how many free spins, read before anything changes (as Sinkin' Rich's popup).
            const entry = ENTRY[event.name];
            if (entry && !fast) await signs.show(entry, () => t('bonusSpins', { n: event.spins }), { wait, tween: (ms, step) => tween(ms, step), skipped: () => show.skipped() });
            if (fast || show.skipped() || !curtain.ready) {
              dress();
              arrive();
              await wait(1400);
              break;
            }
            // THE CURTAIN OF SMOKE crosses the whole screen, and all of that changes behind it while it is shut.
            await wait(250);
            let dressed = false;
            const seconds = curtain.length / 1000;
            await tween(curtain.length, (k) => {
              if (!dressed && k * seconds >= CURTAIN.change) ((dressed = true), dress());
              curtain.at(k * seconds);
            }, ease.linear);
            curtain.hide();
            // Skipped before it shut.
            if (!dressed) dress();
            // Nothing of the bonus moves until the smoke is gone (user, 2026-12-16: the hand was seen setting the
            // bong down through the thinning smoke): only then does the hand bring the bong in, and the first free
            // spin waits for it.
            arrive();
            await wait(grid.sticky ? 400 : BONG_IN);
            break;
          }
          case 'freespin': {
            if (!bonus) break;
            show.checkpoint(`fs:${event.played}`);
            // THE BONUS'S TEMPO (user, 2026-12-16: the bonuses went by far too fast): the spin before is left to be
            // read, then the count of free spins drops with a beat of its own, and only then does the board spin.
            if (event.played > 1) await breathe();
            eventful = false;
            for (const tag of [tags.grow_room, tags.hotbox]) if (tag.scale.x > 1) tag.spins(event.left);
            show.spins(event.left);
            showMeter(grid.sticky ? grid.dropSum() : event.times);
            if (!fast && !show.skipped()) {
              tone(660, 0.07, 0.06, 'sine');
              game?.querySelector('.key.spin .left')?.animate([{ scale: 1 }, { scale: TEMPO.pulse }, { scale: 1 }], { duration: TEMPO.beat, easing: 'ease-out' });
            }
            await wait(TEMPO.beat);
            break;
          }
          case 'collect': {
            tone(880, 0.25, 0.1, 'sine');
            await highlight(event.cells, 520);
            // Grow Room: each cloud leaves its cell as smoke and is drawn into the bong's bowl; then the bong takes
            // the hit and its figure goes up.
            const toBong = !!bonus && !grid.sticky && !fast;
            if (toBong) bong.inhale(event.cells.map((pos) => ({ x: at(pos).x, y: at(pos).y })), cells);
            await Promise.all([remove(event.cells), toBong ? tween(620, (k) => bong.pull(k), ease.inOut) : null]);
            if (toBong) bong.gulp();
            showMeter(event.times);
            break;
          }
          case 'fuse': {
            // Two clouds become one (user, 2026-12-16: it wanted an animation): the one that goes is drawn in,
            // shrinking, and the one that stays swallows it, swells with its new multiplier in a ring of smoke and
            // settles with a wobble.
            for (const { stays, goes, value } of event.pairs) {
              const [keep, gone] = [at(stays), at(goes)];
              const [x, y] = [gone.x, gone.y];
              cells.addChild(keep, gone);
              if (!fast && !show.skipped()) {
                // A breath before it goes: both lean in.
                await tween(FUSE.lean, (k) => (gone.scale.set(1 + 0.12 * k), keep.scale.set(1 + 0.06 * k)), ease.out);
                await tween(FUSE.fly, (k) => {
                  const e = k * k;
                  gone.position.set(x + (keep.x - x) * e, y + (keep.y - y) * e);
                  gone.scale.set(1.12 - 0.62 * e);
                  gone.rotation = FUSE.turn * e * Math.sign(keep.x - x || 1);
                }, ease.linear);
              }
              gone.position.set(x, y);
              gone.scale.set(1);
              gone.rotation = 0;
              grid.set(stays, { s: DROP, v: value });
              grid.set(goes, null);
              draw([stays, goes]);
              sfx('pop', { rate: 0.8 });
              tone(520, 0.1, 0.1, 'sine');
              tone(784, 0.22, 0.09, 'sine');
              if (fast || show.skipped()) continue;
              const ring = board.addChild(new Graphics().circle(0, 0, CELL * 0.5).stroke({ color: 0xf1ecf8, width: CELL * 0.16 }));
              ring.filters = [new BlurFilter({ strength: 10, quality: 3 })];
              ring.position.set(keep.x, keep.y);
              await tween(FUSE.swell, (k) => {
                // Up fast, then down through a wobble that dies away.
                const up = Math.min(1, k / 0.22);
                const down = Math.max(0, (k - 0.22) / 0.78);
                keep.scale.set(1 + FUSE.size * (up * (1 - down) ** 2 * Math.cos(down * Math.PI * 3)));
                keep.light(Math.max(0, 1 - k * 1.4));
                ring.scale.set(0.5 + 1.5 * (1 - (1 - k) ** 2));
                ring.alpha = 0.75 * (1 - k) ** 1.5;
              }, ease.linear);
              keep.scale.set(1);
              keep.light(0);
              ring.destroy();
            }
            showMeter(grid.dropSum());
            await wait(200);
            break;
          }
          case 'retrigger': {
            if (bonus) bonus.total += event.spins;
            show.spins(event.left);
            for (const tag of [tags.grow_room, tags.hotbox]) if (tag.scale.x > 1) (tag.spins(event.left), tag.swing(0.4));
            tone(988, 0.4, 0.12, 'sine');
            await wait(1100);
            break;
          }
          case 'bonusEnd': {
            // The last free spin is read like the others before the bonus is over.
            await breathe();
            if (!fast) music.sting(event.win >= BIG_WIN ? 'big_win' : 'bonus_end');
            if (!fast && event.win >= BIG_WIN) logo.win();
            // All the round has paid, what set the bonus off included, on its own sign (user, 2026-12-16): the same
            // figure as the win plate's, so the two never disagree.
            if (!(await celebrate(Math.max(event.win, won / 100), true))) await wait(fast ? 0 : 600);
            music.play('base');
            game?.removeAttribute('data-hotbox');
            bonus = null;
            show.spins(null);
            grid.sticky = false;
            bongs = false;
            held = false;
            meter.visible = false;
            bong.show(false, fast);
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
            if (!hadBonus) await celebrate(event.win);
            // The round does not end with its total half counted.
            await counting;
            break;
          }
        }
      }
      fast = false;
      await wait(200);
    },
  };
}
