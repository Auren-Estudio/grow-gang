/**
 * THE LOGO (Vandal: logo/grow_gang, approved 2026-12-15): in the wide layout it stands in the room left of the tray,
 * centred on it (user, 2026-12-15). It comes in with `intro` and then loops `idle`; a big win or a bonus plays `win`
 * once and it goes back to `idle`.
 *
 * It casts a shadow on the room behind it (user, 2026-12-16: more depth over the background): the silhouette of its
 * solid pieces at rest, dark and soft, a little under it. It is drawn once and kept as a picture, so its blur costs
 * nothing per frame, and it stays still while the logo floats over it.
 */
import { BlurFilter, ColorMatrixFilter, Container, Graphics, Ticker } from 'pixi.js';
import { AnimSprite, loadAsset, type Asset } from '../engine/vandal';

/** The logo's canvas (1536 × 1024) and the box its art fills there, smoke and leaf included. */
const ART = { x: 219, y: 102, width: 1098, height: 820 };
const CANVAS = { width: 1536, height: 1024 };
const EXPORT_SCALE = 0.6;
/**
 * The shadow, in the canvas' units: which pieces cast it (not the smoke, the neon or the glints), its colour (the
 * tray's shadow's) and strength, how soft, how far down it falls, and the share of the logo's size it is kept at.
 */
const SHADOW = { of: ['hoja', 'grow', 'gang'], colour: 0x05020a, alpha: 0.85, blur: 64, x: 0, y: 56, resolution: 0.4 };
/** It comes up with the letters as the logo comes in: from this second of `intro`, for this long. */
const RISE = { from: 0.15, time: 0.7 };

export class Logo extends Container {
  private readonly sprite: AnimSprite;
  readonly width0 = ART.width;
  readonly height0 = ART.height;

  private readonly shadow = new Container();

  private constructor(sprite: AnimSprite, asset: Asset) {
    super();
    this.sprite = sprite;
    // The shadow: the solid pieces alone, as they rest, flat in one colour and blurred, kept as one picture.
    const solid = new AnimSprite({ ...asset.doc, slots: asset.doc.slots.filter((slot) => SHADOW.of.includes(slot.name)) }, asset.textures, false);
    const [r, g, b] = [(SHADOW.colour >> 16) & 255, (SHADOW.colour >> 8) & 255, SHADOW.colour & 255].map((c) => c / 255);
    const flat = new ColorMatrixFilter();
    flat.matrix = [0, 0, 0, 0, r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, 0, 0, 0, SHADOW.alpha, 0];
    solid.filters = [flat, new BlurFilter({ strength: SHADOW.blur * SHADOW.resolution, quality: 4 })];
    // Room for the blur all round: an unseen box the size of the canvas, so the picture is not cut at the art's edge.
    const room = new Graphics().rect(-CANVAS.width / 2, -CANVAS.height, CANVAS.width, CANVAS.height).fill({ color: 0, alpha: 0 });
    this.shadow.addChild(room, solid);
    this.shadow.cacheAsTexture({ resolution: SHADOW.resolution, antialias: false });
    this.shadow.pivot.set(ART.x + ART.width / 2 - CANVAS.width / 2 - SHADOW.x, ART.y + ART.height / 2 - CANVAS.height - SHADOW.y);
    this.addChild(this.shadow);
    // The rig's origin is the canvas' bottom centre: the art's middle is this far from it.
    sprite.pivot.set(ART.x + ART.width / 2 - CANVAS.width / 2, ART.y + ART.height / 2 - CANVAS.height);
    sprite.onComplete = (name) => {
      if (name !== 'idle') sprite.play('idle', { loop: true, mix: 0.2 });
    };
    this.addChild(sprite);
  }

  static async load(): Promise<Logo> {
    const asset = await loadAsset('assets/logo/grow_gang', 'grow_gang', EXPORT_SCALE);
    return new Logo(new AnimSprite(asset.doc, asset.textures), asset);
  }

  intro() {
    this.sprite.play('intro');
    this.shadow.alpha = 0;
    Ticker.shared.add(this.rise, this);
  }

  /** The shadow comes up by the intro's own clock, and is left alone once it is whole. */
  private rise() {
    const k = this.sprite.animation === 'intro' ? Math.min(1, Math.max(0, (this.sprite.time - RISE.from) / RISE.time)) : 1;
    this.shadow.alpha = k;
    if (k === 1) Ticker.shared.remove(this.rise, this);
  }

  win() {
    this.sprite.play('win', { mix: 0.1 });
  }

  /** Fits the art's box into `width` × `height` around (x, y). */
  fit(x: number, y: number, width: number, height: number) {
    const s = Math.min(width / ART.width, height / ART.height);
    this.scale.set(s);
    this.position.set(x, y);
  }
}
