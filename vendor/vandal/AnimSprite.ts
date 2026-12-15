// @ts-nocheck
import { Container, Graphics, Matrix, Mesh, MeshGeometry, Rectangle, Sprite, Text, Texture, Ticker } from 'pixi.js';
import { assertAnimDoc, type AnimDoc, type Animation, type BlendMode, type MeshAttachment } from './format';
import { ClipFilter } from './ClipFilter';
import { Pose, type BonePose } from './pose';

const BLEND: Record<BlendMode, 'normal' | 'add' | 'multiply' | 'screen'> = {
  normal: 'normal',
  additive: 'add',
  multiply: 'multiply',
  screen: 'screen',
};

export interface PlayOptions {
  /** Defaults to the animation's own `loop` flag. */
  loop?: boolean;
  /** Seconds to hold the first frame before starting. */
  delay?: number;
  /**
   * Seconds over which to blend from the pose on screen into the new animation, instead of cutting to it.
   * For switching at a moment the animations were not made to meet (an exit played when the player taps).
   */
  mix?: number;
}

/**
 * Plays an Auren animation document in PixiJS. The root bone sits at this
 * container's origin, so place it at the bottom centre of the symbol's cell.
 */
/** Extra motion for one bone, over its animation: see `AnimSprite.nudge`. */
export interface Nudge {
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  /** Times the opacity of the images on the bone. */
  alpha?: number;
}

export class AnimSprite extends Container {
  readonly doc: AnimDoc;
  readonly pose: Pose;
  /** Playback speed multiplier. */
  timeScale = 1;
  /** Freezes playback on the current frame. */
  paused = false;
  /** Line-width multiplier for the debug overlays; set it to 1 / display scale. */
  overlayScale = 1;
  /** Called when a non-looping animation reaches its end. */
  onComplete?: (animation: string) => void;

  /** One per slot: a sprite, or a mesh when the slot shows a deformable image. */
  private readonly sprites: (Sprite | Mesh<MeshGeometry>)[] = [];
  private readonly pageUvs = new Map<string, { texture: Texture; u: number; v: number; w: number; h: number }>();
  private readonly slotBones: number[];
  /** By slot: the index of the slot whose image clips it (see AnimSlot.clip), or -1. */
  private readonly clips: number[];
  /** By slot: its clipping filter, if it is clipped. */
  private readonly clipFilters: (ClipFilter | null)[] = [];
  /**
   * By slot: for a mesh that clips, an unseen sprite of its image laid where the mesh is now (see `fitProxy`).
   * The clipping filter reads a sprite: this is the mesh's stand-in.
   */
  private readonly clipProxies: (Sprite | null)[] = [];
  private readonly regionTextures = new Map<string, Texture>();
  private readonly matrix = new Matrix();
  private overlay: Graphics | null = null;
  private bonesOn = false;
  private xray = false;
  private labels: Container | null = null;
  private selectedBones: string[] = [];
  private current: Animation | null = null;
  private currentName: string | null = null;
  private loop = false;
  private clock = 0;
  private finished = false;
  /** The pose that was on screen when a mixed `play` began, and how far the blend out of it has gone. */
  private mixFrom: { bones: BonePose[]; slots: { r: number; g: number; b: number; a: number }[] } | null = null;
  private mixLength = 0;
  private mixTime = 0;
  private readonly ticker: Ticker | null;
  /** The clock has moved on without the pose being worked out, because the sprite could not be seen. */
  private stale = false;
  /** Extra motion laid over the animation, by bone index (see `nudge`). */
  private readonly nudges = new Map<number, Nudge>();

  /**
   * @param textures Atlas page textures, keyed by the page's `image` name.
   * @param autoUpdate Advance with the shared ticker. Pass false to call `update()` yourself.
   */
  constructor(doc: AnimDoc, textures: Map<string, Texture> | Record<string, Texture>, autoUpdate = true) {
    super();
    assertAnimDoc(doc);
    this.doc = doc;
    this.pose = new Pose(doc);

    const pages = textures instanceof Map ? textures : new Map(Object.entries(textures));
    for (const page of doc.atlas.pages) {
      const texture = pages.get(page.image);
      if (!texture) throw new Error(`Missing texture for atlas page "${page.image}"`);
      for (const [name, r] of Object.entries(page.regions)) {
        this.pageUvs.set(name, { texture, u: r.x / page.width, v: r.y / page.height, w: r.width / page.width, h: r.height / page.height });
        this.regionTextures.set(
          name,
          new Texture({ source: texture.source, frame: new Rectangle(r.x, r.y, r.width, r.height) }),
        );
      }
    }

    this.slotBones = doc.slots.map((slot) => {
      const bone = this.pose.boneIndexOf(slot.bone);
      if (bone < 0) throw new Error(`Slot "${slot.name}" uses unknown bone "${slot.bone}"`);
      // A slot is a mesh or a sprite for good, decided by the image it shows at rest; one hidden at rest, by the
      // image of its own name, the one it shows when it appears (a stream of water bent on a chain, shown only as it pours).
      const own = slot.attachment ?? slot.name;
      const attachment = own ? doc.attachments[own] : undefined;
      const sprite = attachment?.type === 'mesh' ? this.meshFor(attachment) : new Sprite();
      if (sprite instanceof Sprite) sprite.anchor.set(0.5);
      sprite.blendMode = BLEND[slot.blend ?? 'normal'];
      this.sprites.push(sprite);
      this.addChild(sprite);
      return bone;
    });

    // Clipping: the clipped image goes through a mask filter that reads the clipping sprite itself, where it
    // is drawn, so the mask follows it with no copy. The filter, not the sprite, carries the blend: an
    // additive light inside a filter would otherwise come out blended as normal.
    this.clips = doc.slots.map((slot, i) => {
      if (!slot.clip) return -1;
      const by = doc.slots.findIndex((s) => s.name === slot.clip);
      if (by < 0 || by >= i) throw new Error(`Slot "${slot.name}" is clipped by "${slot.clip}", which is not a slot before it`);
      let mask = this.sprites[by];
      if (!(mask instanceof Sprite)) {
        if (!this.clipProxies[by]) {
          const region = doc.slots[by].attachment ? doc.attachments[doc.slots[by].attachment!]?.region : undefined;
          const proxy = new Sprite(region ? this.regionTextures.get(region) : Texture.EMPTY);
          // Never seen: only its place and picture are read. Still on the stage, so its transform is kept up.
          proxy.alpha = 0;
          this.addChildAt(proxy, 0);
          this.clipProxies[by] = proxy;
        }
        mask = this.clipProxies[by]!;
      }
      const filter = new ClipFilter(mask);
      filter.blendMode = BLEND[slot.blend ?? 'normal'];
      this.sprites[i].blendMode = 'normal';
      this.sprites[i].filters = [filter];
      this.clipFilters[i] = filter;
      return by;
    });

    this.render();
    this.ticker = autoUpdate ? Ticker.shared : null;
    this.ticker?.add(this.tick, this);
    // A sprite that comes back into view is posed as it is about to be drawn, never a frame late.
    if (this.ticker) this.onRender = () => {
      if (this.stale && this.inView()) this.render();
    };
  }

  get animations(): string[] {
    return Object.keys(this.doc.animations);
  }

  get animation(): string | null {
    return this.currentName;
  }

  /** Draws bone pivots and parent links on top, for debugging rigs. */
  set showBones(on: boolean) {
    this.skeleton = on ? 'bones' : 'off';
  }

  /**
   * The skeleton view: 'bones' draws it over the picture; 'xray' also fades the picture and names
   * every bone, to study the rig itself.
   */
  set skeleton(mode: 'off' | 'bones' | 'xray') {
    this.bonesOn = mode !== 'off';
    this.xray = mode === 'xray';
    if (this.labels && !this.xray) {
      this.labels.destroy({ children: true });
      this.labels = null;
    }
    this.syncOverlay();
  }

  /** Outlines the image and pivot of one bone or several (by name), or nothing. */
  set selected(bone: string | string[] | null) {
    this.selectedBones = bone === null ? [] : typeof bone === 'string' ? [bone] : [...bone];
    this.syncOverlay();
  }

  private syncOverlay() {
    const needed = this.bonesOn || this.selectedBones.length > 0;
    if (needed && !this.overlay) {
      this.overlay = this.addChild(new Graphics());
    } else if (!needed && this.overlay) {
      this.overlay.destroy();
      this.overlay = null;
    }
    this.render();
  }

  play(name: string, options: PlayOptions = {}) {
    const animation = this.doc.animations[name];
    if (!animation) throw new Error(`Unknown animation "${name}"`);
    const mix = options.mix ?? 0;
    this.mixFrom =
      mix > 0
        ? { bones: this.pose.bones.map((b) => ({ ...b })), slots: this.pose.slots.map(({ r, g, b, a }) => ({ r, g, b, a })) }
        : null;
    this.mixLength = mix;
    this.mixTime = 0;
    this.current = animation;
    this.currentName = name;
    this.loop = options.loop ?? animation.loop;
    this.clock = -(options.delay ?? 0);
    this.finished = false;
    this.render();
  }

  /** Position inside the current animation, in seconds. */
  get time(): number {
    if (!this.current) return 0;
    const { duration } = this.current;
    const t = Math.max(0, this.clock);
    return this.loop && duration > 0 ? t % duration : Math.min(t, duration);
  }

  /** Jumps to a point in the current animation, in seconds. */
  seek(time: number) {
    this.clock = time;
    this.finished = false;
    this.render();
  }

  /**
   * Bone of the topmost visible image under a point, in global (stage)
   * coordinates. Images are tested by their bounding box; light layers only
   * count when nothing solid is there.
   */
  boneAt(x: number, y: number, skip?: (bone: string) => boolean): string | null {
    for (const additive of [false, true]) {
      for (let i = this.sprites.length - 1; i >= 0; i--) {
        const sprite = this.sprites[i];
        if (!sprite.visible || this.pose.slots[i].a < 0.02) continue;
        if (((this.doc.slots[i].blend ?? 'normal') === 'additive') !== additive) continue;
        if (skip?.(this.doc.slots[i].bone)) continue;
        if (sprite.getBounds().rectangle.contains(x, y)) return this.doc.slots[i].bone;
      }
    }
    return null;
  }

  /**
   * Moves a bone on top of whatever the animation does with it: an offset in
   * the bone's own measures (x, y in pixels, y up; rotation in degrees; scale
   * as a factor; alpha times its images' opacity). For things the game does live, like a prop that hops when
   * tapped. Pass null to let the bone go back to the animation alone.
   */
  nudge(bone: string, by: Nudge | null) {
    const i = this.pose.boneIndexOf(bone);
    if (i < 0) return;
    if (by) this.nudges.set(i, by);
    else this.nudges.delete(i);
    this.render();
  }

  /** Stops and returns to the setup pose. */
  stop() {
    this.current = null;
    this.currentName = null;
    this.render();
  }

  /** Advances the animation by `seconds` (before `timeScale`). */
  update(seconds: number) {
    if (!this.current || this.finished || this.paused) return;
    this.clock += seconds * this.timeScale;
    if (this.mixFrom) this.mixTime += seconds * this.timeScale;
    const { duration } = this.current;
    if (!this.loop && this.clock >= duration) {
      this.clock = duration;
      this.finished = true;
    }
    // Hidden, only the clock runs: the pose of something nobody sees is not worth working out sixty times a
    // second. It is worked out again the moment the sprite is drawn (see the constructor).
    if (this.ticker && !this.inView()) this.stale = true;
    else this.render();
    if (this.finished && this.currentName) this.onComplete?.(this.currentName);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]) {
    this.ticker?.remove(this.tick, this);
    for (const texture of this.regionTextures.values()) texture.destroy(false);
    super.destroy(options);
  }

  private tick(ticker: Ticker) {
    this.update(ticker.deltaMS / 1000);
  }

  /** Blends the pose just evaluated with the one a mixed `play` started from, easing out of it. */
  private blendFromMix() {
    const from = this.mixFrom!;
    const q = Math.min(1, this.mixTime / this.mixLength);
    if (q >= 1) {
      this.mixFrom = null;
      return;
    }
    const k = q * q * (3 - 2 * q);
    const mixIn = (a: number, b: number) => a + (b - a) * k;
    this.pose.bones.forEach((bone, i) => {
      const old = from.bones[i];
      bone.x = mixIn(old.x, bone.x);
      bone.y = mixIn(old.y, bone.y);
      bone.rotation = mixIn(old.rotation, bone.rotation);
      bone.scaleX = mixIn(old.scaleX, bone.scaleX);
      bone.scaleY = mixIn(old.scaleY, bone.scaleY);
      bone.shearX = mixIn(old.shearX, bone.shearX);
      bone.shearY = mixIn(old.shearY, bone.shearY);
    });
    this.pose.slots.forEach((slot, i) => {
      const old = from.slots[i];
      slot.r = mixIn(old.r, slot.r);
      slot.g = mixIn(old.g, slot.g);
      slot.b = mixIn(old.b, slot.b);
      slot.a = mixIn(old.a, slot.a);
    });
    this.pose.updateWorld();
  }

  /** Whether the sprite can be drawn at all: neither it nor anything it hangs from is hidden. */
  private inView(): boolean {
    for (let node: Container | null = this; node; node = node.parent) {
      if (!node.visible || !node.renderable || node.alpha <= 0) return false;
    }
    return true;
  }

  private render() {
    this.stale = false;
    const { pose, doc } = this;
    if (this.current) {
      const { duration } = this.current;
      let t = Math.max(0, this.clock);
      if (this.loop && duration > 0) t %= duration;
      pose.apply(this.current, Math.min(t, duration));
      if (this.mixFrom) this.blendFromMix();
    } else {
      pose.setToSetup();
      pose.updateWorld();
    }
    if (this.nudges.size) {
      for (const [i, by] of this.nudges) {
        const bone = pose.bones[i];
        bone.x += by.x ?? 0;
        bone.y += by.y ?? 0;
        bone.rotation += by.rotation ?? 0;
        bone.scaleX *= by.scaleX ?? 1;
        bone.scaleY *= by.scaleY ?? 1;
      }
      pose.updateWorld();
      this.slotBones.forEach((bone, i) => {
        const alpha = this.nudges.get(bone)?.alpha;
        if (alpha !== undefined) pose.slots[i].a *= alpha;
      });
    }

    const w = pose.world;
    this.sprites.forEach((sprite, i) => {
      const slot = pose.slots[i];
      const attachment = slot.attachment ? doc.attachments[slot.attachment] : undefined;
      const texture = attachment && this.regionTextures.get(attachment.region);
      const isMesh = sprite instanceof Mesh;
      const clip = this.clips[i];
      if (
        doc.slots[i].hidden ||
        !attachment ||
        !texture ||
        (attachment.type === 'mesh') !== isMesh ||
        // Nothing to clip to where the mask is not drawn; and a filter pass is not worth it for nothing to see.
        (clip >= 0 && (!this.sprites[clip].visible || slot.a <= 0.004))
      ) {
        sprite.visible = false;
        return;
      }
      sprite.visible = true;
      const filter = this.clipFilters[i];
      if (filter) {
        // The inset is in pixels of the symbol; the mask's texture may be drawn at another scale (a shrunk atlas).
        const shown = pose.slots[clip].attachment ? doc.attachments[pose.slots[clip].attachment!] : undefined;
        const frame = filter.sprite.texture.frame;
        filter.texels = shown && shown.width > 0 ? ((doc.slots[i].clipInset ?? 0) * frame.width) / shown.width : 0;
      }
      sprite.tint = (Math.round(slot.r * 255) << 16) | (Math.round(slot.g * 255) << 8) | Math.round(slot.b * 255);
      sprite.alpha = this.xray ? slot.a * 0.25 : slot.a;
      if (isMesh) {
        // Nothing to place when it cannot be seen: the points are only worth moving for a drawing on screen.
        if (attachment.type === 'mesh' && slot.a > 0.004) this.bend(sprite, attachment, this.slotBones[i]);
        const proxy = this.clipProxies[i];
        if (proxy && attachment.type === 'mesh') this.fitProxy(proxy, sprite, attachment, texture);
        return;
      }
      if (attachment.type !== 'region') return;
      if (sprite.texture !== texture) sprite.texture = texture;

      // Bone space is y-up and the image is y-down: flip on both sides of the bone matrix.
      const o = this.slotBones[i] * 6;
      // The image may have more pixels than it is drawn at (a piece enlarged in the editor is kept sharper on the
      // atlas): it is drawn at the attachment's size whatever its own.
      const kx = attachment.width / texture.orig.width, ky = attachment.height / texture.orig.height;
      const a = w[o], b = w[o + 1], c = w[o + 2], d = w[o + 3];
      this.matrix.set(
        a * kx,
        -b * kx,
        -c * ky,
        d * ky,
        a * attachment.x + c * attachment.y + w[o + 4],
        -(b * attachment.x + d * attachment.y + w[o + 5]),
      );
      sprite.setFromMatrix(this.matrix);
    });

    if (this.overlay) {
      this.overlay.clear();
      if (this.bonesOn) this.drawBones(this.overlay);
      for (const bone of this.selectedBones) this.drawSelection(this.overlay, bone);
    }
  }

  /**
   * Lays the stand-in sprite of a clipping mesh over the mesh as it is now: the affine map from the image to the
   * stage that best fits the mesh's points (least squares). Exact for a mesh moved, turned or stretched; for one
   * bent, the closest straight version of it.
   */
  private fitProxy(proxy: Sprite, mesh: Mesh<MeshGeometry>, attachment: MeshAttachment, texture: Texture) {
    if (proxy.texture !== texture) proxy.texture = texture;
    const { width: w, height: h } = texture.frame;
    const uv = attachment.uvs;
    const p = mesh.geometry.positions;
    // Normal equations for x = a·u + c·v + tx (and the same for y), with u, v in texture pixels.
    let suu = 0, suv = 0, svv = 0, su = 0, sv = 0, n = 0;
    let sxu = 0, sxv = 0, sx = 0, syu = 0, syv = 0, sy = 0;
    for (let i = 0; i < uv.length; i += 2) {
      const u = uv[i] * w, v = uv[i + 1] * h, x = p[i], y = p[i + 1];
      suu += u * u; suv += u * v; svv += v * v; su += u; sv += v; n++;
      sxu += x * u; sxv += x * v; sx += x;
      syu += y * u; syv += y * v; sy += y;
    }
    // Solve [[suu suv su] [suv svv sv] [su sv n]] · k = r by Cramer's rule.
    const det = suu * (svv * n - sv * sv) - suv * (suv * n - sv * su) + su * (suv * sv - svv * su);
    if (Math.abs(det) < 1e-9) return;
    const solve = (r0: number, r1: number, r2: number) => [
      (r0 * (svv * n - sv * sv) - suv * (r1 * n - sv * r2) + su * (r1 * sv - svv * r2)) / det,
      (suu * (r1 * n - sv * r2) - r0 * (suv * n - sv * su) + su * (suv * r2 - r1 * su)) / det,
      (suu * (svv * r2 - r1 * sv) - suv * (suv * r2 - r1 * su) + r0 * (suv * sv - svv * su)) / det,
    ];
    const [a, c, tx] = solve(sxu, sxv, sx);
    const [b, d, ty] = solve(syu, syv, sy);
    this.matrix.set(a, b, c, d, tx, ty);
    proxy.setFromMatrix(this.matrix);
  }

  /** The drawable of a mesh attachment: its points are placed every frame by `bend`. */
  private meshFor(attachment: MeshAttachment): Mesh<MeshGeometry> {
    const page = this.pageUvs.get(attachment.region);
    if (!page) throw new Error(`Missing atlas region "${attachment.region}"`);
    const uvs = new Float32Array(attachment.uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      uvs[i] = page.u + attachment.uvs[i] * page.w;
      uvs[i + 1] = page.v + attachment.uvs[i + 1] * page.h;
    }
    const geometry = new MeshGeometry({ positions: new Float32Array(attachment.uvs.length), uvs, indices: new Uint32Array(attachment.triangles) });
    return new Mesh({ geometry, texture: page.texture });
  }

  /** Moves every point of a mesh to where its bones take it. */
  private bend(mesh: Mesh<MeshGeometry>, attachment: MeshAttachment, slotBone: number) {
    const w = this.pose.world;
    const v = attachment.vertices;
    const out = mesh.geometry.positions;
    if (attachment.weighted) {
      for (let i = 0, p = 0; i < v.length; p += 2) {
        let x = 0, y = 0;
        for (let n = v[i++]; n > 0; n--, i += 4) {
          const o = v[i] * 6, lx = v[i + 1], ly = v[i + 2], weight = v[i + 3];
          x += (w[o] * lx + w[o + 2] * ly + w[o + 4]) * weight;
          y += (w[o + 1] * lx + w[o + 3] * ly + w[o + 5]) * weight;
        }
        out[p] = x;
        out[p + 1] = -y;
      }
    } else {
      const o = slotBone * 6;
      for (let p = 0; p < v.length; p += 2) {
        out[p] = w[o] * v[p] + w[o + 2] * v[p + 1] + w[o + 4];
        out[p + 1] = -(w[o + 1] * v[p] + w[o + 3] * v[p + 1] + w[o + 5]);
      }
    }
    mesh.geometry.getBuffer('aPosition').update();
  }

  /**
   * The skeleton, the way an animation tool shows it: every bone as a wedge from its joint to each of
   * its children, the meshes as wireframes, and (in x-ray) the bones' names. Bones that carry nothing
   * on screen right now (a parked effect) are left out, so what shows is what is moving the picture.
   */
  private drawBones(g: Graphics) {
    const w = this.pose.world;
    const k = this.overlayScale;
    const bones = this.doc.bones;
    const at = (i: number): [number, number] => [w[i * 6 + 4], -w[i * 6 + 5]];
    const parents = bones.map((bone) => (bone.parent ? this.pose.boneIndexOf(bone.parent) : -1));

    // One colour per limb: an arm, a leg, the head, the cape… each with everything that hangs from it.
    const COLOURS = [0xffb347, 0x7ee787, 0xff7b9c, 0xb18cff, 0x5fd6ff, 0xffe66d, 0xff9f6e, 0x9be7c4];
    const depth = bones.map(() => 0);
    const limb = bones.map(() => 0);
    let limbs = 0;
    const children = bones.map(() => 0);
    parents.forEach((parent) => parent >= 0 && children[parent]++);
    bones.forEach((_, i) => {
      const parent = parents[i];
      if (parent < 0) return;
      depth[i] = depth[parent] + 1;
      // A new limb starts wherever the skeleton branches; a chain keeps the colour of its first link.
      limb[i] = depth[i] <= 2 || children[parent] > 1 ? limbs++ : limb[parent];
    });

    // Alive: a bone with something to show, or that a mesh on screen hangs from, and all its ancestors.
    const alive = bones.map(() => false);
    this.sprites.forEach((sprite, i) => {
      if (!sprite.visible || this.pose.slots[i].a < 0.02) return;
      alive[this.slotBones[i]] = true;
      const name = this.pose.slots[i].attachment;
      const attachment = name ? this.doc.attachments[name] : undefined;
      if (attachment?.type !== 'mesh' || !(sprite instanceof Mesh)) return;
      if (attachment.weighted) {
        const v = attachment.vertices;
        for (let n = 0; n < v.length; ) for (let count = v[n++]; count > 0; count--, n += 4) alive[v[n]] = true;
      }
      // The mesh itself, in x-ray: over the picture its triangles would bury both picture and bones.
      if (!this.xray) return;
      const p = sprite.geometry.positions;
      const t = attachment.triangles;
      for (let n = 0; n < t.length; n += 3) {
        const a = t[n] * 2, b = t[n + 1] * 2, c = t[n + 2] * 2;
        g.moveTo(p[a], p[a + 1]).lineTo(p[b], p[b + 1]).lineTo(p[c], p[c + 1]).lineTo(p[a], p[a + 1]);
      }
      // Each mesh in the colour of the bone it belongs to, so one can be told from the next.
      g.stroke({ color: COLOURS[limb[this.slotBones[i]] % COLOURS.length], width: 0.6 * k, alpha: 0.38 });
    });
    for (let i = bones.length - 1; i > 0; i--) if (alive[i] && parents[i] >= 0) alive[parents[i]] = true;

    const wedge = (px: number, py: number, x: number, y: number, colour: number) => {
      const length = Math.hypot(x - px, y - py);
      if (length < 0.5) return;
      const ux = (x - px) / length, uy = (y - py) / length;
      const half = Math.min(9 * k, Math.max(2.5 * k, length * 0.09));
      const neck = Math.min(length * 0.22, 16 * k);
      g.poly([px, py, px + ux * neck - uy * half, py + uy * neck + ux * half, x, y, px + ux * neck + uy * half, py + uy * neck - ux * half])
        .fill({ color: colour, alpha: 0.8 })
        .stroke({ color: 0x101014, width: k, alpha: 0.9 });
    };
    const parentOfSome = bones.map(() => false);
    bones.forEach((_, i) => {
      const parent = parents[i];
      if (!alive[i] || parent < 0) return;
      parentOfSome[parent] = true;
      const [px, py] = at(parent);
      const [x, y] = at(i);
      if (parents[parent] < 0) {
        // From the root, only a thread: it is where the figure stands, not a limb.
        g.moveTo(px, py).lineTo(x, y).stroke({ color: 0xffffff, width: k, alpha: 0.22 });
        return;
      }
      wedge(px, py, x, y, COLOURS[limb[i] % COLOURS.length]);
    });
    // The last bone of a limb has no joint to point at: it points through the middle of what it
    // carries (a forearm to its fist, a shin to its boot, the neck's last link to the top of the head).
    this.sprites.forEach((sprite, i) => {
      const bone = this.slotBones[i];
      if (!sprite.visible || this.pose.slots[i].a < 0.02 || parentOfSome[bone] || parents[bone] < 0) return;
      if ((this.doc.slots[i].blend ?? 'normal') !== 'normal') return;
      const name = this.pose.slots[i].attachment;
      const attachment = name ? this.doc.attachments[name] : undefined;
      const [x, y] = at(bone);
      let cx = x, cy = y;
      if (attachment?.type === 'region') {
        const o = bone * 6;
        cx = w[o] * attachment.x + w[o + 2] * attachment.y + w[o + 4];
        cy = -(w[o + 1] * attachment.x + w[o + 3] * attachment.y + w[o + 5]);
      } else if (attachment?.type === 'mesh' && sprite instanceof Mesh) {
        const p = sprite.geometry.positions;
        cx = cy = 0;
        for (let n = 0; n < p.length; n += 2) { cx += p[n]; cy += p[n + 1]; }
        cx /= p.length / 2; cy /= p.length / 2;
      } else return;
      if (Math.hypot(cx - x, cy - y) < 14 * k) return;
      wedge(x, y, x + (cx - x) * 1.7, y + (cy - y) * 1.7, COLOURS[limb[bone] % COLOURS.length]);
      parentOfSome[bone] = true;
    });
    bones.forEach((_, i) => {
      if (!alive[i]) return;
      const [x, y] = at(i);
      g.circle(x, y, (parents[i] < 0 ? 5 : 3.2) * k).fill(parents[i] < 0 ? 0xffffff : COLOURS[limb[i] % COLOURS.length]).stroke({ color: 0x101014, width: 1.1 * k });
    });

    // Names, in x-ray only: over the picture they would be unreadable.
    const named = this.xray ? bones.map((bone, i) => (alive[i] && parents[i] >= 0 ? i : -1)).filter((i) => i >= 0) : [];
    if (named.length && !this.labels) {
      this.labels = this.addChild(new Container());
    }
    if (this.labels) {
      while (this.labels.children.length < named.length) {
        const text = new Text({ text: '', style: { fontFamily: 'system-ui, sans-serif', fontSize: 22, fill: 0xffffff, stroke: { color: 0x101014, width: 5 } } });
        this.labels.addChild(text);
      }
      this.labels.children.forEach((child, n) => {
        const text = child as Text;
        text.visible = n < named.length;
        if (!text.visible) return;
        const i = named[n];
        if (text.text !== bones[i].name) text.text = bones[i].name;
        const [x, y] = at(i);
        text.scale.set(0.42 * k);
        text.position.set(x + 6 * k, y - 6 * k);
      });
    }
  }

  /** Corners of a bone's image (empty when it has none) and its pivot, in this sprite's space. */
  private outline(boneName: string): { corners: [number, number][]; pivot: [number, number] } | null {
    const bone = this.pose.boneIndexOf(boneName);
    if (bone < 0) return null;
    const w = this.pose.world;
    const o = bone * 6;
    const toView = (x: number, y: number): [number, number] => [
      w[o] * x + w[o + 2] * y + w[o + 4],
      -(w[o + 1] * x + w[o + 3] * y + w[o + 5]),
    ];
    const slot = this.slotBones.indexOf(bone);
    const name = slot >= 0 ? this.pose.slots[slot].attachment ?? this.doc.slots[slot].attachment : undefined;
    const attachment = name ? this.doc.attachments[name] : undefined;
    let corners: [number, number][] = [];
    const view = slot >= 0 ? this.sprites[slot] : undefined;
    if (attachment?.type === 'mesh' && view instanceof Mesh) {
      // A mesh has no card to outline: frame the points where they are now.
      const p = view.geometry.positions;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) {
        x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
        y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
      }
      corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    } else if (attachment) {
      const cx = attachment.type === 'region' ? attachment.x : 0;
      const cy = attachment.type === 'region' ? attachment.y : 0;
      const hw = attachment.width / 2;
      const hh = attachment.height / 2;
      corners = [toView(cx - hw, cy + hh), toView(cx + hw, cy + hh), toView(cx + hw, cy - hh), toView(cx - hw, cy - hh)];
    }
    return { corners, pivot: toView(0, 0) };
  }

  /**
   * The selection handles of a bone in global (stage) coordinates: the four
   * corners of its image, its pivot and the knob that turns it (null when it
   * has no image). Null for an unknown bone.
   */
  handlesOf(boneName: string): { corners: [number, number][]; pivot: [number, number]; rotate: [number, number] | null } | null {
    const shape = this.outline(boneName);
    if (!shape) return null;
    const global = ([x, y]: [number, number]): [number, number] => {
      const p = this.toGlobal({ x, y });
      return [p.x, p.y];
    };
    const knob = this.rotateKnob(shape.corners);
    return { corners: shape.corners.map(global), pivot: global(shape.pivot), rotate: knob && global(knob.at) };
  }

  /** The knob that turns a layer: off the middle of its top edge, a fixed distance on screen. */
  private rotateKnob(corners: [number, number][]): { from: [number, number]; at: [number, number] } | null {
    if (corners.length < 4) return null;
    const from: [number, number] = [(corners[0][0] + corners[1][0]) / 2, (corners[0][1] + corners[1][1]) / 2];
    const cx = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4;
    const cy = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4;
    const length = Math.hypot(from[0] - cx, from[1] - cy);
    if (length < 1e-6) return null;
    const reach = 22 * this.overlayScale;
    return { from, at: [from[0] + ((from[0] - cx) / length) * reach, from[1] + ((from[1] - cy) / length) * reach] };
  }

  private drawSelection(g: Graphics, boneName: string) {
    const shape = this.outline(boneName);
    if (!shape) return;
    const k = this.overlayScale;
    const blue = 0x4c8dff;
    if (shape.corners.length) {
      g.poly(shape.corners.flat()).stroke({ color: blue, width: 1.5 * k });
      const knob = this.rotateKnob(shape.corners);
      if (knob) {
        g.moveTo(knob.from[0], knob.from[1]).lineTo(knob.at[0], knob.at[1]).stroke({ color: blue, width: 1.25 * k });
        g.circle(knob.at[0], knob.at[1], 4 * k).fill(0xffffff).stroke({ color: blue, width: 1.5 * k });
      }
      for (const [x, y] of shape.corners) {
        g.rect(x - 3 * k, y - 3 * k, 6 * k, 6 * k).fill(0xffffff).stroke({ color: blue, width: 1.25 * k });
      }
    }
    // The pivot: where the bone rotates and scales from.
    const [px, py] = shape.pivot;
    g.circle(px, py, 4.5 * k).fill(0xffffff).stroke({ color: blue, width: 1.5 * k });
    g.circle(px, py, 1.5 * k).fill(blue);
  }
}
