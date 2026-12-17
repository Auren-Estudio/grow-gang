/**
 * The bong: Grow Room's multiplier (user, 2026-12-15: "un bong de hierba o una pipa de agua donde se irá acumulando
 * ahí el multiplicador"). In that bonus the smoke clouds do not stay on the board: what they are worth adds up for
 * the whole bonus, and the total is read on the bong's chamber. It stands on the table right of the tray.
 *
 * Alive (user, same day: "ahora vamos a animarlo"):
 *   - a hand brings it in from the right and sets it on the table when the bonus starts, and comes back for it when
 *     it ends (user, same day). That motion is Vandal's: asset ui/bong, animations `in`, `idle` and `out`;
 *   - the smoke it has taken churns inside the glass: the higher the multiplier, the more of it and the higher it
 *     stands, up into the neck. It is the game's drawn smoke (smokefall.ts' pieces), each billow at its own pace;
 *   - the water bubbles now and then, and the ember in the bowl breathes;
 *   - a cloud collected on the board flies to the bowl as smoke and is drawn in (`pull`); then it takes the hit
 *     (`gulp`): the ember flares, the water boils, a billow bursts up inside and the figure jumps.
 *
 * The glass and the hand are Vandal's rig (public/assets/ui/bong, two layers: the glass, and the hand over it).
 * What the game draws goes in between them and follows the rig's bone `bong`: the smoke behind the glass, the
 * bubbles, the ember's light and the figure over it and under the hand. The
 * loose pieces asked for in prompts/slot-cogollos/bong-chatgpt.md (water, front glass, a mask of the inside) never
 * came; with them the water could move and the bubbles sit inside the glass.
 */
import { BlurFilter, Container, Graphics, Matrix, Sprite, Texture, Ticker } from 'pixi.js';
import { AnimSprite, loadAsset } from '../engine/vandal';
import { Lettering } from './font';
import { smokePiece } from './smokefall';

/** Measures on the picture (px): its size, the middle of its foot, its chamber, its neck, its water, the ember and where the figure goes. */
const PICTURE = {
  width: 443,
  height: 588,
  foot: { x: 235, y: 586 },
  chamber: { x: 239, y: 372, radius: 176 },
  neck: { left: 186, right: 292, top: 64, bottom: 240 },
  water: { top: 436, bottom: 548 },
  ember: { x: 50, y: 122 },
  bowl: { x: 50, y: 126 },
  figure: { x: 239, y: 338, width: 250, size: 92 },
};
/** The multiplier at which the glass is full of smoke. */
const FULL = 60;
/** The smoke inside: which drawn billow, where across the chamber (−1 to 1), how far up it stands when the glass is full (0 the water, 1 the mouth), its width and its pace. */
const INSIDE = [
  { piece: 'bocanada-7', across: -0.1, up: 0.04, width: 330, pace: 0.21 },
  { piece: 'bocanada-1', across: 0.34, up: 0.14, width: 250, pace: 0.33 },
  { piece: 'bocanada-4', across: -0.42, up: 0.2, width: 230, pace: 0.27 },
  { piece: 'bocanada-3', across: 0.08, up: 0.33, width: 270, pace: 0.38 },
  { piece: 'bocanada-8', across: -0.22, up: 0.47, width: 220, pace: 0.3 },
  { piece: 'bocanada-5', across: 0.3, up: 0.52, width: 190, pace: 0.42 },
  { piece: 'bocanada-2', across: 0.0, up: 0.7, width: 120, pace: 0.36 },
  { piece: 'bocanada-6', across: 0.0, up: 0.9, width: 110, pace: 0.45 },
];
/** The smoke that spills out of the mouth when the glass is nearly full: which drawn billow, how long it takes to rise and thin away (s), how far it leans, how wide it gets. */
const SPILL = [
  { piece: 'bocanada-3', life: 2.9, lean: -34, width: 150 },
  { piece: 'bocanada-6', life: 3.6, lean: 30, width: 130 },
  { piece: 'bocanada-1', life: 3.2, lean: 8, width: 165 },
  { piece: 'bocanada-8', life: 4.1, lean: -14, width: 140 },
  { piece: 'bocanada-5', life: 2.6, lean: 44, width: 120 },
];
/** The cloud blown out of the mouth with a hit: which drawn billow, where it heads (px), how wide it gets, how late it leaves (s). */
const BLAST = [
  { piece: 'bocanada-4', x: -10, y: -250, width: 250, late: 0.0 },
  { piece: 'bocanada-2', x: -120, y: -190, width: 190, late: 0.05 },
  { piece: 'bocanada-7', x: 115, y: -200, width: 210, late: 0.09 },
  { piece: 'bocanada-5', x: 40, y: -330, width: 170, late: 0.14 },
  { piece: 'voluta-1', x: -170, y: -300, width: 110, late: 0.1 },
  { piece: 'voluta-3', x: 180, y: -310, width: 120, late: 0.16 },
];
/** Vandal's rig: its measures are twice the picture's, its images exported at half size. */
const RIG = { scale: 0.5, exportScale: 0.5, bone: 'bong', hands: ['mano'] };
/** How full (0–1) it has to be for smoke to start spilling out of the mouth; it spills freely when full. */
const SPILLS_FROM = 0.62;
/** The smoke that flies in from the board: a different drawn piece for each cloud, in turn. */
const FLYING = ['bocanada-2', 'bocanada-5', 'bocanada-3', 'bocanada-6', 'bocanada-8'];
const BUBBLES = 9;
/** Live coals among the charred herb round the ember (px on the picture): each glows and dims on its own. */
const COALS = [
  { x: 32, y: 144, size: 0.2 },
  { x: 47, y: 151, size: 0.24 },
  { x: 66, y: 144, size: 0.22 },
  { x: 79, y: 134, size: 0.18 },
  { x: 24, y: 136, size: 0.16 },
];
/** The smoke that rises off the bowl all the time: which drawn curl, how long it takes to rise and fade (s), how far it leans. */
const RISING = [
  { piece: 'voluta-1', life: 2.6, lean: -16 },
  { piece: 'voluta-3', life: 3.4, lean: 20 },
  { piece: 'voluta-2', life: 3.0, lean: 6 },
  { piece: 'voluta-4', life: 3.9, lean: -8 },
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};
/** A fixed "random" number in 0–1. */
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** A soft round of light, for the ember's glow. */
function glowTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const paint = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  paint.addColorStop(0, 'rgba(255,214,120,1)');
  paint.addColorStop(0.3, 'rgba(255,140,40,0.7)');
  paint.addColorStop(1, 'rgba(255,90,0,0)');
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, 128, 128);
  return Texture.from(canvas);
}

/** A bubble in the set's low-poly way: an eight-sided ring with a light facet. Three sizes are drawn. */
function bubble(size: number): Graphics {
  const ring = Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2 + 0.39) * size, Math.sin((i / 8) * Math.PI * 2 + 0.39) * size]).flat();
  return new Graphics()
    .poly(ring)
    .fill({ color: 0xbff7f2, alpha: 0.22 })
    .stroke({ color: 0xe6fffb, width: Math.max(1.5, size * 0.2), alpha: 0.9 })
    .poly([-size * 0.5, -size * 0.1, -size * 0.15, -size * 0.55, size * 0.1, -size * 0.35, -size * 0.3, size * 0.05])
    .fill({ color: 0xffffff, alpha: 0.85 });
}

type Flight = { sprite: Sprite; from: { x: number; y: number }; delay: number; bend: number; spin: number };

export class Bong extends Container {
  static async load(): Promise<Bong> {
    const asset = await loadAsset('assets/ui/bong', 'bong', RIG.exportScale);
    // Its clock is run from here, so that what follows the bone is never a frame behind it.
    return new Bong(new AnimSprite(asset.doc, asset.textures, false));
  }

  /** How wide it is for how tall. */
  static readonly aspect = PICTURE.width / PICTURE.height;

  private readonly figure = new Lettering({ size: PICTURE.figure.size });
  private readonly smoke: { sprite: Sprite; part: (typeof INSIDE)[number]; i: number }[] = [];
  private readonly bubbles: { shape: Graphics; born: number; life: number; x: number; i: number }[] = [];
  private readonly glow: Sprite;
  private readonly coals: Sprite[] = [];
  private readonly rising: { sprite: Sprite; part: (typeof RISING)[number]; i: number }[] = [];
  private readonly spill: { sprite: Sprite; part: (typeof SPILL)[number]; i: number }[] = [];
  private readonly blast: { sprite: Sprite; part: (typeof BLAST)[number]; i: number }[] = [];
  private readonly flights = new Container();
  private flying: Flight[] = [];
  /** How full of smoke it is (0–1), and how full it is drawn: that one follows slowly. */
  private level = 0;
  private drawn = 0;
  /** When it last took a hit, and when it came up or began to go (ms on the shared clock; 0 = never). */
  private hit = -1e9;
  private standing = false;
  private readonly rig: AnimSprite;
  private readonly bone: number;
  /** What the game draws behind the glass and over it: both follow the rig's bone. */
  private readonly layers: Container[] = [];
  private readonly matrix = new Matrix();
  private seq = 0;

  private constructor(rig: AnimSprite) {
    super();
    this.rig = rig;
    this.bone = rig.doc.bones.findIndex((bone) => bone.name === RIG.bone);
    const { chamber, neck, water } = PICTURE;
    // A dark haze inside the chamber: the glass is clear, and the figure has to read over the room behind it.
    const haze = new Graphics().circle(chamber.x, chamber.y, chamber.radius * 0.82).fill({ color: 0x1c1230, alpha: 0.5 });
    haze.filters = [new BlurFilter({ strength: 16, quality: 3 })];
    // The smoke, kept inside the glass: the chamber over the water, and the neck.
    const inside = new Container();
    const hole = new Graphics()
      .circle(chamber.x, chamber.y, chamber.radius * 0.93)
      .fill(0xffffff)
      .rect(neck.left, neck.top, neck.right - neck.left, neck.bottom - neck.top)
      .fill(0xffffff);
    const overWater = new Graphics().rect(0, 0, PICTURE.width, water.top + 6).fill(0xffffff);
    const kept = new Container();
    kept.addChild(overWater);
    kept.mask = overWater;
    inside.addChild(hole);
    inside.mask = hole;
    inside.addChild(kept);
    INSIDE.forEach((part, i) => {
      const sprite = new Sprite(smokePiece(part.piece));
      sprite.anchor.set(0.5);
      sprite.scale.set(part.width / sprite.texture.width);
      if (i % 2) sprite.scale.x *= -1;
      sprite.alpha = 0;
      kept.addChild(sprite);
      this.smoke.push({ sprite, part, i });
    });
    const bubbles = new Container();
    for (let i = 0; i < BUBBLES; i++) {
      const shape = bubble([5, 8, 11][i % 3]);
      shape.visible = false;
      bubbles.addChild(shape);
      this.bubbles.push({ shape, born: -1e9, life: 1, x: 0, i });
    }
    this.glow = new Sprite(glowTexture());
    this.glow.anchor.set(0.5);
    this.glow.blendMode = 'add';
    this.glow.position.set(PICTURE.ember.x, PICTURE.ember.y);
    const light = this.glow.texture;
    const burning = new Container();
    for (const coal of COALS) {
      const sprite = new Sprite(light);
      sprite.anchor.set(0.5);
      sprite.blendMode = 'add';
      sprite.position.set(coal.x, coal.y);
      burning.addChild(sprite);
      this.coals.push(sprite);
    }
    RISING.forEach((part, i) => {
      const sprite = new Sprite(smokePiece(part.piece));
      sprite.anchor.set(0.5, 0.8);
      sprite.alpha = 0;
      burning.addChild(sprite);
      this.rising.push({ sprite, part, i });
    });
    // The smoke out of the mouth: behind the glass, so it comes up from inside the rim.
    const above = new Container();
    const puff = <P extends { piece: string }>(part: P, i: number, list: { sprite: Sprite; part: P; i: number }[]) => {
      const sprite = new Sprite(smokePiece(part.piece));
      sprite.anchor.set(0.5, 0.6);
      sprite.alpha = 0;
      above.addChild(sprite);
      list.push({ sprite, part, i });
    };
    SPILL.forEach((part, i) => puff(part, i, this.spill));
    BLAST.forEach((part, i) => puff(part, i, this.blast));
    this.figure.position.set(PICTURE.figure.x, PICTURE.figure.y);
    // Between the rig's layers: the smoke behind the glass; the rest over it and under the hand. Each is in the
    // picture's measures, hung from the middle of the foot, where the bone is.
    const glassAt = rig.doc.slots.findIndex((slot) => slot.name === RIG.bone);
    const hang = (at: number, ...parts: Container[]) => {
      const picture = new Container();
      picture.addChild(...parts);
      picture.position.set(-PICTURE.foot.x / RIG.scale, -PICTURE.foot.y / RIG.scale);
      picture.scale.set(1 / RIG.scale);
      const layer = new Container();
      layer.addChild(picture);
      rig.addChildAt(layer, at);
      this.layers.push(layer);
    };
    hang(glassAt + 1, bubbles, burning, this.glow, this.figure, this.flights);
    hang(glassAt, haze, above, inside);
    rig.scale.set(RIG.scale);
    rig.onComplete = (name) => {
      if (name === 'in') rig.play('idle', { loop: true });
      else if (name === 'out') this.visible = false;
    };
    this.addChild(rig);
    this.visible = false;
    Ticker.shared.add(this.live, this);
  }

  /** How long it takes to be brought in (`in`), in ms. */
  get arrival() {
    return (this.rig.doc.animations.in?.duration ?? 0) * 1000;
  }

  /** Shown (the bonus is on) or put away. It comes up with a bounce and sinks away. */
  show(on: boolean, at_once = false) {
    if (on === this.standing) return;
    this.standing = on;
    if (on) {
      this.visible = true;
      this.drawn = this.level;
      this.rig.play(at_once ? 'idle' : 'in', { loop: at_once });
    } else if (at_once) this.visible = false;
    else this.rig.play('out');
    this.rig.update(0);
    this.follow();
  }

  /** The multiplier: the figure written on it, and how much smoke that is. */
  set(times: number, text: string) {
    this.level = clamp(Math.log1p(Math.max(0, times - 1)) / Math.log1p(FULL - 1));
    if (text === this.figure.text) return;
    this.figure.text = text;
    this.figure.size = PICTURE.figure.size;
    // Long figures are made smaller to stay inside the chamber.
    if (this.figure.width > PICTURE.figure.width) this.figure.size = (PICTURE.figure.size * PICTURE.figure.width) / this.figure.width;
  }

  /** Stood with the middle of its foot at (x, y), this tall. */
  stand(x: number, y: number, height: number, handed = true) {
    // Where it stands small over the board there is no room for an arm: it comes and goes by itself.
    for (const hand of RIG.hands) this.rig.nudge(hand, handed ? null : { alpha: 0 });
    this.position.set(x, y);
    this.scale.set(height / PICTURE.height);
  }

  /**
   * Clouds leave the board for the bowl: `from` is where each is, measured from that container's origin. Drive the
   * flight with `pull(0…1)`, then `gulp()`.
   */
  inhale(from: { x: number; y: number }[], origin: Container) {
    this.land();
    this.flying = from.map((point, n) => {
      const sprite = new Sprite(smokePiece(FLYING[(this.seq + n) % FLYING.length]));
      sprite.anchor.set(0.5);
      this.flights.addChild(sprite);
      const start = this.flights.toLocal(point, origin);
      return { sprite, from: { x: start.x, y: start.y }, delay: Math.min(0.3, n * 0.08), bend: 90 + 70 * rnd(this.seq + n, 3), spin: (rnd(this.seq + n, 5) - 0.5) * 2.4 };
    });
    this.seq += from.length;
    this.pull(0);
  }

  /** The flight at `k` (0 on the board, 1 in the bowl): each cloud arcs over, thinning and shrinking into the bowl. */
  pull(k: number) {
    const to = PICTURE.bowl;
    for (const f of this.flying) {
      const q = smooth(clamp((k - f.delay) / (1 - f.delay)));
      // Slow off the board, fast into the bowl.
      const way = q * q * (3 - 2 * q) ** 0.5;
      f.sprite.position.set(lerp(f.from.x, to.x, way), lerp(f.from.y, to.y, way) - f.bend * Math.sin(Math.PI * way) * (1 - way * 0.4));
      const size = lerp(150, 26, way ** 1.6) * (1 + 0.08 * Math.sin(way * 9 + f.spin));
      f.sprite.scale.set(size / f.sprite.texture.width);
      f.sprite.rotation = f.spin * way;
      f.sprite.alpha = clamp(q * 6) * (1 - clamp((way - 0.9) / 0.1)) * 0.95;
    }
  }

  /** The middle of its mouth, on the screen: where the smoke it blows at a prize leaves from. */
  mouth() {
    const { neck } = PICTURE;
    return this.layers[0].children[0].toGlobal({ x: (neck.left + neck.right) / 2, y: neck.top });
  }

  /** It takes the hit: the ember flares, the water boils, the smoke inside leaps and the figure jumps. */
  gulp() {
    this.land();
    this.hit = performance.now();
  }

  /** Puts the game's layers where the rig's bone is (bone space is y-up, the stage y-down). */
  private follow() {
    const w = this.rig.pose.world;
    const o = this.bone * 6;
    this.matrix.set(w[o], -w[o + 1], -w[o + 2], w[o + 3], w[o + 4], -w[o + 5]);
    for (const layer of this.layers) layer.setFromMatrix(this.matrix);
  }

  private land() {
    for (const f of this.flying) f.sprite.destroy();
    this.flying = [];
  }

  private live() {
    if (!this.visible) return;
    const now = performance.now();
    const t = now / 1000;
    // The hit: a quick swell that settles.
    const h = (now - this.hit) / 1000;
    const kick = h < 0.6 ? Math.sin(Math.PI * clamp(h / 0.6)) * Math.exp(-3 * h) : 0;
    this.rig.nudge(RIG.bone, kick ? { scaleX: 1 + 0.1 * kick, scaleY: 1 + 0.14 * kick } : null);
    // Vandal's animation moves it; what the game draws goes with it.
    this.rig.update(Ticker.shared.deltaMS / 1000);
    if (!this.visible) return;
    this.follow();
    this.figure.scale.set(1 + 0.6 * kick);

    /** Stirred by the hit: 1 at once, gone in a second and a half. */
    const stir = h < 1.5 ? (1 - h / 1.5) ** 2 : 0;
    // The smoke inside follows the level slowly, and leaps with a hit.
    this.drawn += (this.level - this.drawn) * 0.035;
    const { chamber, neck, water } = PICTURE;
    const tall = water.top - neck.top;
    for (const { sprite, part, i } of this.smoke) {
      // A billow is there once the smoke stands as high as its place.
      const there = smooth((this.drawn - part.up * 0.85) / 0.16 + 0.15 * (i === 0 && this.drawn > 0.01 ? 1 : 0));
      const phase = i * 1.9;
      const up = part.up * (0.55 + 0.45 * this.drawn);
      // After a hit it is stirred hard: every billow is thrown round and settles (user, 2026-12-15: more motion,
      // above all with a hit).
      const y = water.top - 30 - up * tall - 16 * kick * (1 + i * 0.4) + 11 * Math.sin(t * part.pace * 2.6 + phase) + 26 * stir * Math.cos(t * 7.5 + phase * 1.3);
      // Narrower up in the neck.
      const reach = y < neck.bottom ? 18 : chamber.radius * 0.62;
      const x = chamber.x + part.across * reach + (y < neck.bottom ? 9 : 26) * Math.sin(t * part.pace * 1.7 + phase * 0.7) + (y < neck.bottom ? 8 : 40) * stir * Math.sin(t * 6.2 + phase);
      sprite.position.set(x, y);
      const breath = 1 + 0.09 * Math.sin(t * part.pace * 3.1 + phase) + 0.2 * kick + 0.1 * stir * Math.sin(t * 9 + phase);
      const s = (part.width / sprite.texture.width) * (0.8 + 0.2 * there) * breath;
      sprite.scale.set(s * (i % 2 ? -1 : 1), s * (2 - breath));
      sprite.rotation = 0.24 * Math.sin(t * part.pace * 1.4 + phase) + 0.9 * stir * Math.sin(t * 5.1 + phase * 2);
      sprite.alpha = there * (0.5 + 0.4 * this.drawn);
    }

    // Nearly full, it spills: smoke comes up out of the mouth, rises, leans and thins away, more of it the fuller.
    const mouth = { x: (neck.left + neck.right) / 2, y: neck.top + 8 };
    const spilling = smooth((this.drawn - SPILLS_FROM) / (1 - SPILLS_FROM));
    for (const { sprite, part, i } of this.spill) {
      const q = (t / part.life + i * 0.43) % 1;
      const rise = 1 - (1 - q) ** 1.5;
      sprite.position.set(mouth.x + part.lean * rise + 12 * Math.sin(q * 6 + i * 1.7), mouth.y - 185 * rise);
      const wide = lerp(60, part.width, rise) * (0.75 + 0.25 * spilling);
      const sc = wide / sprite.texture.width;
      const soft = 1 + 0.07 * Math.sin(q * 11 + i);
      sprite.scale.set(sc * soft * (i % 2 ? -1 : 1), sc * (2 - soft));
      sprite.rotation = 0.3 * Math.sin(q * 4 + i * 2);
      sprite.alpha = spilling * smooth(q / 0.12) * (1 - smooth((q - 0.35) / 0.65)) * 0.85;
    }
    // A hit blows a cloud out of the mouth: small when there is little smoke in it, huge when it is full.
    const force = 0.25 + 0.75 * this.drawn;
    for (const { sprite, part, i } of this.blast) {
      const q = clamp((h - part.late) / (1.5 - part.late));
      if (h < part.late || q >= 1 || this.drawn < 0.08) {
        sprite.alpha = 0;
        continue;
      }
      const out = 1 - (1 - q) ** 2.6;
      sprite.position.set(mouth.x + part.x * out * force + 14 * Math.sin(q * 5 + i), mouth.y + part.y * out * force);
      const wide = lerp(50, part.width, out) * (0.5 + 0.6 * force);
      const sc = wide / sprite.texture.width;
      const soft = 1 + 0.1 * Math.sin(q * 10 + i * 2);
      sprite.scale.set(sc * soft * (i % 2 ? -1 : 1), sc * (2 - soft));
      sprite.rotation = (i % 2 ? -1 : 1) * 0.7 * out;
      sprite.alpha = smooth(q / 0.08) * (1 - smooth((q - 0.3) / 0.7)) * (0.55 + 0.4 * force);
    }

    // The water: a bubble now and then, a boil after a hit.
    const boiling = h < 0.9;
    for (const b of this.bubbles) {
      const lived = (now - b.born) / 1000;
      if (lived > b.life) {
        b.shape.visible = false;
        const due = boiling ? rnd(b.i, Math.floor(now / 90)) < 0.5 : b.i < 3 && rnd(b.i, Math.floor(now / 700)) < 0.22;
        if (!due) continue;
        b.born = now;
        b.life = boiling ? 0.35 + 0.3 * rnd(b.i, now) : 0.9 + 0.8 * rnd(b.i, now);
        b.x = (rnd(b.i, now * 0.37) - 0.5) * 2;
        continue;
      }
      const q = lived / b.life;
      const y = lerp(water.bottom - 8, water.top + 6, q ** 0.8);
      const half = Math.sqrt(Math.max(0, (chamber.radius * 0.86) ** 2 - (y - chamber.y) ** 2));
      b.shape.visible = true;
      b.shape.position.set(chamber.x + b.x * half * 0.8 + 5 * Math.sin(q * 9 + b.i), y);
      b.shape.scale.set(0.6 + 0.5 * q);
      b.shape.alpha = clamp(q * 5) * (1 - clamp((q - 0.85) / 0.15));
    }

    // The ember breathes, and flares with a hit.
    const flare = h < 0.8 ? 1 - h / 0.8 : 0;
    const breath = 0.5 + 0.5 * Math.sin(t * 2.1) * Math.sin(t * 0.63);
    this.glow.alpha = 0.5 + 0.3 * breath + 0.5 * flare;
    this.glow.scale.set(0.62 + 0.12 * breath + 0.8 * flare);
    // The herb burns: live coals in the char, each on its own, all of them hot after a hit.
    this.coals.forEach((coal, i) => {
      const own = 0.5 + 0.5 * Math.sin(t * (1.7 + i * 0.53) + i * 2.3) * Math.sin(t * (0.9 + i * 0.31) + i);
      const flicker = 0.85 + 0.15 * Math.sin(t * 23 + i * 4.1);
      coal.alpha = clamp((0.15 + 0.6 * own + 0.7 * flare) * flicker);
      coal.scale.set(COALS[i].size * (0.8 + 0.4 * own + 0.6 * flare));
    });
    // And it smokes, only a little: it is not what the eye should go to (user, 2026-12-15). Thin curls leave the bowl one after the other, lean, widen and thin away; thicker after a hit.
    for (const { sprite, part, i } of this.rising) {
      const q = (t / part.life + i * 0.37) % 1;
      const rise = 1 - (1 - q) ** 1.6;
      sprite.position.set(PICTURE.ember.x + part.lean * 0.7 * rise + 5 * Math.sin(q * 7 + i * 2), PICTURE.ember.y - 14 - 105 * rise);
      const wide = lerp(12, 46, rise) * (1 + 0.4 * flare);
      const s = wide / sprite.texture.width;
      sprite.scale.set(s * (i % 2 ? -1 : 1), s * (1.1 + 0.5 * rise));
      sprite.rotation = 0.25 * Math.sin(q * 5 + i);
      sprite.alpha = smooth(q / 0.15) * (1 - smooth((q - 0.45) / 0.55)) * (0.2 + 0.22 * flare);
    }
  }
}
