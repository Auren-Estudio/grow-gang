/**
 * A seedling's aura (user, 2026-12-15): its prize is not written on it any more, but its range is told by a soft
 * light round the plant and motes rising through it, in a colour and a liveliness of their own for each range.
 * All of it is behind the plant (user: the motes in front looked cheap): `back` goes under the plant's picture.
 * The motes are soft points of light, blurred at the edge, and the richer ranges add slim four-pointed glints.
 */
import { BlurFilter, Container, Graphics, Sprite, Texture, Ticker } from 'pixi.js';

export interface Tier {
  /** The highest prize (× the bet) of the range. */
  upTo: number;
  colour: number;
  /** How strong the light is at its fullest (0 to 1). */
  glow: number;
  /** Motes in the air at once, how fast they rise (board units a second) and how big they are. */
  motes: number;
  speed: number;
  size: number;
  /** Some of the motes are slim four-pointed glints. */
  sparkle: boolean;
}

/** Lime, violet, magenta, gold: from the plainest range to the richest, in the room's own colours. */
export const TIERS: Tier[] = [
  { upTo: 20, colour: 0xb8f060, glow: 0.5, motes: 5, speed: 10, size: 1, sparkle: false },
  { upTo: 40, colour: 0xb77bff, glow: 0.65, motes: 7, speed: 12, size: 1.1, sparkle: false },
  { upTo: 100, colour: 0xff5fd2, glow: 0.8, motes: 9, speed: 15, size: 1.2, sparkle: true },
  { upTo: Infinity, colour: 0xffc23a, glow: 0.95, motes: 12, speed: 18, size: 1.3, sparkle: true },
];

export const tierOf = (prize: number) => TIERS.findIndex((tier) => prize <= tier.upTo);

/** How wide and tall the light is round the cell's middle, in board units (a cell is 150). */
const SPREAD = { x: 52, y: 58 };

/** A point of light: white in the middle, fading out round it (drawn once, tinted per range). */
function softDot(): Texture {
  const side = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const g = canvas.getContext('2d')!;
  const fall = g.createRadialGradient(side / 2, side / 2, 0, side / 2, side / 2, side / 2);
  fall.addColorStop(0, 'rgba(255,255,255,1)');
  fall.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  fall.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  fall.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fall;
  g.fillRect(0, 0, side, side);
  return Texture.from(canvas);
}

/** A slim glint: a soft point with two thin beams across it that taper to nothing. */
function softGlint(): Texture {
  const side = 128;
  const c = side / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const g = canvas.getContext('2d')!;
  const glow = g.createRadialGradient(c, c, 0, c, c, side * 0.22);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, side, side);
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const beam = g.createLinearGradient(c - dx * c, c - dy * c, c + dx * c, c + dy * c);
    beam.addColorStop(0, 'rgba(255,255,255,0)');
    beam.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    beam.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = beam;
    // Thin, and thinner still towards the tips: a narrow diamond.
    g.beginPath();
    const w = 2.2;
    if (dx) g.moveTo(0, c), g.lineTo(c, c - w), g.lineTo(side, c), g.lineTo(c, c + w);
    else g.moveTo(c, 0), g.lineTo(c + w, c), g.lineTo(c, side), g.lineTo(c - w, c);
    g.closePath();
    g.fill();
  }
  return Texture.from(canvas);
}

let textures: { dot: Texture; glint: Texture } | null = null;

interface Mote {
  sprite: Sprite;
  glint: boolean;
  x: number;
  y: number;
  /** Its size in board units. */
  size: number;
  age: number;
  life: number;
  phase: number;
}

export class Aura {
  readonly back = new Container();
  private readonly light = new Graphics();
  private readonly air = new Container();
  private readonly motes: Mote[] = [];
  private tier: Tier | null = null;
  private readonly seed = Math.random() * 10;
  private readonly tick = () => this.update(Ticker.shared.deltaMS / 1000);

  constructor() {
    this.light.filters = [new BlurFilter({ strength: 14, quality: 3 })];
    this.light.blendMode = 'add';
    this.air.blendMode = 'add';
    this.back.addChild(this.light, this.air);
    this.back.visible = false;
  }

  /** Shown for a seedling of this range; null hides it. */
  show(index: number | null) {
    const tier = index === null || index < 0 ? null : TIERS[index];
    if (tier === this.tier) return;
    this.tier = tier;
    this.back.visible = !!tier;
    Ticker.shared.remove(this.tick);
    if (!tier) return;
    textures ??= { dot: softDot(), glint: softGlint() };
    this.light.clear().ellipse(0, 6, SPREAD.x, SPREAD.y).fill({ color: tier.colour, alpha: 1 });
    // The same sprites, reused for every range and every life.
    while (this.motes.length < tier.motes) {
      const sprite = new Sprite(textures.dot);
      sprite.anchor.set(0.5);
      this.air.addChild(sprite);
      this.motes.push({ sprite, glint: false, x: 0, y: 0, size: 0, age: 0, life: 1, phase: 0 });
    }
    this.motes.forEach((mote, i) => {
      mote.sprite.visible = i < tier.motes;
      if (i < tier.motes) this.renew(mote, tier, Math.random());
    });
    Ticker.shared.add(this.tick);
  }

  /** A mote starts again, low round the plant; `startAge` (0 to 1) is how far into its life. */
  private renew(mote: Mote, tier: Tier, startAge = 0) {
    mote.glint = tier.sparkle && Math.random() < 0.35;
    mote.sprite.texture = mote.glint ? textures!.glint : textures!.dot;
    mote.sprite.tint = tier.colour;
    mote.size = (mote.glint ? 26 : 11) * tier.size * (0.7 + Math.random() * 0.5);
    mote.life = 2.2 + Math.random() * 1.8;
    mote.age = startAge * mote.life;
    mote.phase = Math.random() * Math.PI * 2;
    // Round the plant's sides and behind its leaves, from the pot's rim up.
    mote.x = (Math.random() * 2 - 1) * SPREAD.x * 0.85;
    mote.y = SPREAD.y * (0.1 + Math.random() * 0.45);
  }

  private update(dt: number) {
    const tier = this.tier;
    if (!tier) return;
    const time = performance.now() / 1000 + this.seed;
    // The light breathes, a little quicker for the richer ranges.
    this.light.alpha = tier.glow * (0.78 + 0.22 * Math.sin(time * (1.4 + tier.speed / 20)));
    for (let i = 0; i < tier.motes; i++) {
      const mote = this.motes[i];
      mote.age += dt;
      if (mote.age >= mote.life) this.renew(mote, tier);
      const k = mote.age / mote.life;
      mote.sprite.position.set(mote.x + Math.sin(time * 1.3 + mote.phase) * 4, mote.y - tier.speed * mote.age);
      // In and out softly; a glint swells and shrinks once in its life, a dot just twinkles a little.
      const fade = Math.min(1, k / 0.25, (1 - k) / 0.35);
      const pulse = mote.glint ? Math.sin(Math.PI * k) : 0.85 + 0.15 * Math.sin(time * 5 + mote.phase);
      mote.sprite.alpha = fade * (mote.glint ? 0.9 : 0.75);
      mote.sprite.width = mote.sprite.height = mote.size * pulse;
      mote.sprite.rotation = mote.glint ? 0.3 * Math.sin(time * 0.7 + mote.phase) : 0;
    }
  }

  destroy() {
    Ticker.shared.remove(this.tick);
    this.back.destroy({ children: true });
  }
}
