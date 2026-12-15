/**
 * THE LOGO (Vandal: logo/grow_gang, approved 2026-12-15): in the wide layout it stands in the room left of the tray,
 * centred on it (user, 2026-12-15). It comes in with `intro` and then loops `idle`; a big win or a bonus plays `win`
 * once and it goes back to `idle`.
 */
import { Container } from 'pixi.js';
import { AnimSprite, loadAsset } from '../engine/vandal';

/** The logo's canvas (1536 × 1024) and the box its art fills there, smoke and leaf included. */
const ART = { x: 219, y: 102, width: 1098, height: 820 };
const CANVAS = { width: 1536, height: 1024 };
const EXPORT_SCALE = 0.6;

export class Logo extends Container {
  private readonly sprite: AnimSprite;
  readonly width0 = ART.width;
  readonly height0 = ART.height;

  private constructor(sprite: AnimSprite) {
    super();
    this.sprite = sprite;
    // The rig's origin is the canvas' bottom centre: the art's middle is this far from it.
    sprite.pivot.set(ART.x + ART.width / 2 - CANVAS.width / 2, ART.y + ART.height / 2 - CANVAS.height);
    sprite.onComplete = (name) => {
      if (name !== 'idle') sprite.play('idle', { loop: true, mix: 0.2 });
    };
    this.addChild(sprite);
  }

  static async load(): Promise<Logo> {
    const asset = await loadAsset('assets/logo/grow_gang', 'grow_gang', EXPORT_SCALE);
    return new Logo(new AnimSprite(asset.doc, asset.textures));
  }

  intro() {
    this.sprite.play('intro');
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
