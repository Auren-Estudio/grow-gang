/**
 * The light behind a winning symbol (as in Sinkin' Rich): a copy of the symbol that follows it frame by frame, turned
 * into its silhouette in the symbol's own colour, a little larger and blurred, so the light rims the body and not the
 * whole cell. Added under the symbol by its tile; `alpha` brings it up and down.
 */
import { BlurFilter, ColorMatrixFilter, Container, Ticker } from 'pixi.js';
import { AnimSprite, type Asset } from '../engine/vandal';

/** How much larger than the symbol, how soft (blur, in screen pixels) and how strong. */
// Softer on 2026-12-15 (user: too strong): it was grow 1.12, alpha 0.9.
const GLOW = { grow: 1.06, blur: 8, alpha: 0.45 };

const colours = new Map<Asset, number>();

/**
 * The colour a symbol glows in: the hue that covers most of its art (by twelfths of the colour wheel, each counted
 * with its two neighbours), the mean of those pixels made brighter. A symbol with no colour gets the mean of its
 * light parts; white when its art cannot be read.
 */
export function glowColour(asset: Asset): number {
  const known = colours.get(asset);
  if (known !== undefined) return known;
  let colour = 0xffffff;
  try {
    const images = [...new Set([...asset.textures.values()].map((t) => t.source.resource as CanvasImageSource).filter(Boolean))];
    const side = 96;
    const canvas = document.createElement('canvas');
    canvas.width = side * images.length;
    canvas.height = side;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    images.forEach((image, i) => g.drawImage(image, i * side, 0, side, side));
    const data = g.getImageData(0, 0, canvas.width, side).data;
    const BINS = 12;
    const bins = Array.from({ length: BINS }, () => [0, 0, 0, 0]);
    const plain = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [r, gr, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3] / 255];
      const max = Math.max(r, gr, b);
      const min = Math.min(r, gr, b);
      if (a < 0.5 || max < 70) continue;
      if ((max - min) / max < 0.25) {
        plain[0] += r; plain[1] += gr; plain[2] += b; plain[3] += 1;
        continue;
      }
      const d = max - min;
      const hue = ((max === r ? ((gr - b) / d) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4) + 6) % 6;
      const bin = bins[Math.floor((hue / 6) * BINS) % BINS];
      bin[0] += r; bin[1] += gr; bin[2] += b; bin[3] += 1;
    }
    const around = (k: number) => [-1, 0, 1].map((j) => bins[(k + j + BINS) % BINS]);
    const count = (k: number) => around(k).reduce((sum, bin) => sum + bin[3], 0);
    const best = [...bins.keys()].reduce((x, y) => (count(y) > count(x) ? y : x));
    const hue = around(best).reduce((sum, bin) => sum.map((c, i) => c + bin[i]), [0, 0, 0, 0]);
    const pick = hue[3] ? hue : plain;
    if (pick[3]) {
      const mean = pick.slice(0, 3).map((c) => c / pick[3]);
      const lift = Math.min(1.6, 235 / (Math.max(...mean) || 1));
      const [R, G, B] = mean.map((c) => Math.round(Math.min(255, c * lift)));
      colour = (R << 16) | (G << 8) | B;
    }
  } catch {
    // Left white.
  }
  colours.set(asset, colour);
  return colour;
}

/** The glow of one symbol picture, made once per tile and picture and reused. */
export class Halo extends Container {
  private readonly copy: AnimSprite;
  private following = false;

  constructor(asset: Asset, private readonly of: AnimSprite) {
    super();
    this.copy = new AnimSprite(asset.doc, asset.textures, false);
    const colour = glowColour(asset);
    const [r, g, b] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255].map((c) => c / 255);
    const flat = new ColorMatrixFilter();
    flat.matrix = [0, 0, 0, 0, r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, 0, 0, 0, GLOW.alpha, 0];
    this.copy.filters = [flat, new BlurFilter({ strength: GLOW.blur, quality: 3 })];
    this.copy.blendMode = 'add';
    this.addChild(this.copy);
    this.alpha = 0;
    this.visible = false;
  }

  /** Lit (0 to 1). While it shows it follows the symbol's pose. */
  set level(k: number) {
    this.alpha = k;
    this.visible = k > 0.001;
    if (this.visible && !this.following) {
      this.following = true;
      Ticker.shared.add(this.follow, this);
    } else if (!this.visible && this.following) {
      this.following = false;
      Ticker.shared.remove(this.follow, this);
    }
    if (this.visible) this.follow();
  }

  private follow() {
    const { of, copy } = this;
    copy.pivot.copyFrom(of.pivot);
    copy.scale.set(of.scale.x * GLOW.grow, of.scale.y * GLOW.grow);
    copy.position.copyFrom(of.position);
    copy.rotation = of.rotation;
    const name = of.animation;
    if (name && copy.animation !== name) copy.play(name, { loop: false });
    if (name) copy.seek(of.time);
  }
}
