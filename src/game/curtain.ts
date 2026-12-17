/**
 * THE CURTAIN OF SMOKE (Vandal: grow_slot transitions/humo, shared/curtain.ts; 2026-12-16): going into a bonus, smoke
 * rolls up from below and down from above until nothing else is seen, the game changes what is behind it, and the smoke
 * parts and thins away. As Sinkin' Rich's curtain of foam, it goes over everything, the interface too.
 *
 * So it is not drawn in the game's canvas, which lies under the keys and plates: it has a canvas of its own over the
 * whole game, there only while the curtain crosses, and it poses the animation itself (`at(seconds)`), image by image.
 * The board drives it with one tween, so turbo and skipping are the engine's. It is only seen: a tap goes through.
 *
 * Its art is fetched behind the game's back: a bonus that comes before it is here simply has no curtain.
 */
import { Pose, type AnimDoc } from '../../vendor/vandal';

const BASE = 'assets/transitions/humo';
const NAME = 'humo';
/** The seconds of `play` between which the screen is fully covered (Vandal's `SHUT` and `OPEN`), and when the game changes the scene. */
export const CURTAIN = { shut: 0.6, open: 1.4, change: 0.9 };
/** The curtain's canvas is drawn with this many pixels to a CSS pixel at most: it is smoke, and it fills the screen. */
const SHARP = 1.5;

interface Piece {
  image: ImageBitmap;
  /** The box of the image that is this piece, in the image's own pixels. */
  box: [number, number, number, number];
}

export class Curtain {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d');
  private pose: Pose | null = null;
  private readonly pieces = new Map<string, Piece>();

  /** `over` is what it covers: the whole game, controls included. */
  constructor(private readonly over: HTMLElement) {
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:5;pointer-events:none';
    this.canvas.hidden = true;
    this.canvas.setAttribute('aria-hidden', 'true');
  }

  /** Fetches the art. Until it is here, and if it never comes, there is no curtain. */
  load() {
    void (async () => {
      const response = await fetch(`${BASE}/${NAME}.json`);
      if (!response.ok) return;
      const doc = (await response.json()) as AnimDoc;
      if (!doc.animations.play) return;
      for (const page of doc.atlas.pages) {
        const image = await createImageBitmap(await (await fetch(`${BASE}/${page.image}`)).blob());
        // The image may have fewer pixels than the page says (an export at a smaller size).
        const px = image.width / page.width;
        for (const [name, r] of Object.entries(page.regions)) this.pieces.set(name, { image, box: [r.x * px, r.y * px, r.width * px, r.height * px] });
      }
      this.pose = new Pose(doc);
    })().catch(() => undefined);
  }

  get ready() {
    return !!this.pose && !!this.ctx;
  }

  /** How long it takes to cross, in ms. */
  get length() {
    return (this.pose?.doc.animations.play.duration ?? 0) * 1000;
  }

  /** Draws the curtain as it is `seconds` into its crossing. */
  at(seconds: number) {
    const { pose, ctx, canvas } = this;
    if (!pose || !ctx) return;
    if (canvas.hidden) {
      this.over.append(canvas);
      canvas.hidden = false;
    }
    const sharp = Math.min(window.devicePixelRatio || 1, SHARP);
    const [width, height] = [Math.round(this.over.clientWidth * sharp), Math.round(this.over.clientHeight * sharp)];
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    const doc = pose.doc;
    pose.apply(doc.animations.play, seconds);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    // The curtain's own canvas covers the screen, centred. Its bones are measured from the middle of its bottom edge, y up.
    const k = Math.max(width / doc.width, height / doc.height);
    doc.slots.forEach((slot, i) => {
      const now = pose.slots[i];
      const attachment = now.attachment ? doc.attachments[now.attachment] : undefined;
      const piece = attachment?.type === 'region' ? this.pieces.get(attachment.region) : undefined;
      if (!attachment || attachment.type !== 'region' || !piece || now.a <= 0.003) return;
      const o = pose.boneIndexOf(slot.bone) * 6;
      const [a, b, c, d, tx, ty] = [pose.world[o], pose.world[o + 1], pose.world[o + 2], pose.world[o + 3], pose.world[o + 4], pose.world[o + 5]];
      // The image's top left corner, from the bone.
      const [x, y] = [attachment.x - attachment.width / 2, attachment.y + attachment.height / 2];
      ctx.setTransform(k * a, -k * b, -k * c, k * d, width / 2 + k * (a * x + c * y + tx), height / 2 + k * (doc.height / 2 - b * x - d * y - ty));
      ctx.globalAlpha = now.a;
      ctx.drawImage(piece.image, ...piece.box, 0, 0, attachment.width, attachment.height);
    });
    ctx.globalAlpha = 1;
  }

  /** Takes it away. Nothing is kept meanwhile: its canvas is as large as the screen. */
  hide() {
    this.canvas.hidden = true;
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 0;
  }
}
