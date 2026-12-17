/**
 * THE LAYER OVER THE ROOM'S FITTINGS (user, 2026-12-16: "la lámpara que cae debe quedar por encima del marco y la
 * lámpara del marco; igual los símbolos cuando ganan, no deben quedar por debajo de elementos").
 *
 * The grow light's bar, the fronds and the neons are HTML laid over the game's canvas, so nothing drawn in that canvas
 * can ever be in front of them. What must be (the symbols while they win, what they pay, Full Power's lamps) is drawn
 * here instead: a second canvas of the same size, over those fittings and under the keys, with a renderer of its own.
 * `root` is kept where the board is in the first canvas, so what is put in it uses the board's own measures.
 *
 * Until its renderer is ready, and if it cannot be had (no second graphics context), `root` simply stays in the board.
 */
import { autoDetectRenderer, Container, Matrix, type Renderer } from 'pixi.js';

export class Overlay {
  readonly root = new Container();
  private renderer: Renderer | null = null;
  private readonly matrix = new Matrix();
  private size = '';
  private drawn = false;

  /** `board` is what `root` follows; `host` holds the game's canvas; the new one goes in `page`, over its fittings. */
  constructor(private readonly board: Container, private readonly host: HTMLElement, private readonly page: HTMLElement | null) {
    board.addChild(this.root);
  }

  async start() {
    const main = this.host.querySelector('canvas');
    if (!main || !this.page) return;
    try {
      const renderer = await autoDetectRenderer({ preference: 'webgl', backgroundAlpha: 0, antialias: true, width: 1, height: 1, autoDensity: true });
      const canvas = renderer.canvas as HTMLCanvasElement;
      canvas.className = 'over-stage';
      canvas.setAttribute('aria-hidden', 'true');
      // Among the fittings (z-index 1) and after them all, so over them; under the keys (z-index 2).
      canvas.style.cssText = 'position:absolute;z-index:1;pointer-events:none';
      this.page.append(canvas);
      canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
      this.board.removeChild(this.root);
      this.root.isRenderGroup = true;
      this.renderer = renderer;
    } catch {
      // No second renderer: everything stays in the board, drawn as before.
    }
  }

  /** Whether anything in it is to be seen. */
  private busy() {
    return this.root.children.some((layer) => layer.visible && layer.children.some((child) => child.visible && child.alpha > 0));
  }

  /** Every frame: follows the board and draws what there is (nothing to draw costs nothing). */
  draw() {
    const renderer = this.renderer;
    const main = this.host.querySelector('canvas');
    if (!renderer || !main) return;
    const busy = this.busy();
    if (!busy && !this.drawn) return;
    // The same box and the same pixels as the game's canvas.
    const [width, height] = [this.host.clientWidth, this.host.clientHeight];
    const resolution = main.width / Math.max(1, width);
    const size = `${this.host.offsetLeft},${this.host.offsetTop},${width},${height},${resolution}`;
    if (size !== this.size) {
      this.size = size;
      renderer.resolution = resolution;
      renderer.resize(width, height);
      const canvas = renderer.canvas as HTMLCanvasElement;
      canvas.style.left = `${this.host.offsetLeft}px`;
      canvas.style.top = `${this.host.offsetTop}px`;
    }
    this.root.setFromMatrix(this.board.getGlobalTransform(this.matrix, false));
    renderer.render({ container: this.root });
    this.drawn = busy;
  }
}
