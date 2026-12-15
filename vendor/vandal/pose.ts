// @ts-nocheck
import type { AnimDoc, Animation, Curve, RgbaKey } from './format';

/** Pure animation sampling: no rendering, no browser APIs. */

const DEG = Math.PI / 180;

export interface BonePose {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  shearX: number;
  shearY: number;
}

export interface SlotPose {
  r: number;
  g: number;
  b: number;
  a: number;
  attachment: string | null;
}

/** Index of the key whose segment contains `time`; -1 before the first key. */
function findSegment(keys: { time: number }[], time: number): number {
  let i = -1;
  while (i + 1 < keys.length && keys[i + 1].time <= time) i++;
  return i;
}

/** Value at `time` between two keys, honouring the segment's easing. */
function ease(
  curve: Curve | undefined,
  channel: number,
  t0: number,
  t1: number,
  time: number,
  v0: number,
  v1: number,
): number {
  if (curve === 'stepped') return v0;
  const u = (time - t0) / (t1 - t0);
  if (!curve) return v0 + (v1 - v0) * u;

  const o = channel * 4;
  const x1 = (curve[o] - t0) / (t1 - t0);
  const x2 = (curve[o + 2] - t0) / (t1 - t0);
  // The bezier is monotonic in time, so bisect for the parameter that hits `u`.
  let lo = 0;
  let hi = 1;
  let s = u;
  for (let i = 0; i < 24; i++) {
    const inv = 1 - s;
    const x = 3 * inv * inv * s * x1 + 3 * inv * s * s * x2 + s * s * s;
    if (Math.abs(x - u) < 1e-6) break;
    if (x < u) lo = s;
    else hi = s;
    s = (lo + hi) / 2;
  }
  const inv = 1 - s;
  return (
    inv * inv * inv * v0 +
    3 * inv * inv * s * curve[o + 1] +
    3 * inv * s * s * curve[o + 3] +
    s * s * s * v1
  );
}

type NumericKey = { time: number; curve?: Curve } & Record<string, unknown>;

function sample(keys: NumericKey[], time: number, field: string, channel: number): number {
  const i = findSegment(keys, time);
  if (i < 0) return keys[0][field] as number;
  const k0 = keys[i];
  if (i === keys.length - 1) return k0[field] as number;
  const k1 = keys[i + 1];
  return ease(k0.curve, channel, k0.time, k1.time, time, k0[field] as number, k1[field] as number);
}

const colorCache = new Map<string, [number, number, number, number]>();

export function parseColor(hex: string): [number, number, number, number] {
  let color = colorCache.get(hex);
  if (!color) {
    const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
    color = [channel(0), channel(2), channel(4), hex.length >= 8 ? channel(6) : 1];
    colorCache.set(hex, color);
  }
  return color;
}

function sampleColor(keys: RgbaKey[], time: number, out: SlotPose) {
  const i = findSegment(keys, time);
  const k0 = keys[Math.max(i, 0)];
  const c0 = parseColor(k0.color);
  let c: number[] = c0;
  if (i >= 0 && i < keys.length - 1) {
    const k1 = keys[i + 1];
    const c1 = parseColor(k1.color);
    c = c0.map((v, ch) => ease(k0.curve, ch, k0.time, k1.time, time, v, c1[ch]));
  }
  [out.r, out.g, out.b, out.a] = c;
}

/**
 * Evaluates a document at a point in time: local bone transforms, slot colours
 * and world matrices. World matrices are y-up, 6 numbers per bone:
 * x' = a·x + c·y + tx, y' = b·x + d·y + ty.
 */
export class Pose {
  readonly bones: BonePose[];
  readonly slots: SlotPose[];
  /** [a, b, c, d, tx, ty] per bone. */
  readonly world: Float64Array;
  private readonly boneIndex = new Map<string, number>();
  private readonly slotIndex = new Map<string, number>();
  private readonly parents: number[];

  constructor(readonly doc: AnimDoc) {
    doc.bones.forEach((b, i) => this.boneIndex.set(b.name, i));
    doc.slots.forEach((s, i) => this.slotIndex.set(s.name, i));
    this.parents = doc.bones.map((b, i) => {
      if (!b.parent) return -1;
      const parent = this.boneIndex.get(b.parent);
      if (parent === undefined || parent >= i) {
        throw new Error(`Bone "${b.name}": parent "${b.parent}" must be defined before it`);
      }
      return parent;
    });
    this.bones = doc.bones.map(() => ({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 }));
    this.slots = doc.slots.map(() => ({ r: 1, g: 1, b: 1, a: 1, attachment: null }));
    this.world = new Float64Array(doc.bones.length * 6);
    this.setToSetup();
    this.updateWorld();
  }

  boneIndexOf(name: string): number {
    return this.boneIndex.get(name) ?? -1;
  }

  setToSetup() {
    this.doc.bones.forEach((b, i) => {
      const p = this.bones[i];
      p.x = b.x ?? 0;
      p.y = b.y ?? 0;
      p.rotation = b.rotation ?? 0;
      p.scaleX = b.scaleX ?? 1;
      p.scaleY = b.scaleY ?? 1;
      p.shearX = 0;
      p.shearY = 0;
    });
    this.doc.slots.forEach((s, i) => {
      const p = this.slots[i];
      [p.r, p.g, p.b, p.a] = parseColor(s.color ?? 'ffffffff');
      p.attachment = s.attachment ?? null;
    });
  }

  /** Setup pose plus `animation` evaluated at `time` (clamped to its keys). */
  apply(animation: Animation, time: number) {
    this.setToSetup();
    for (const [name, tl] of Object.entries(animation.bones ?? {})) {
      const p = this.bones[this.boneIndex.get(name) ?? -1];
      if (!p) continue;
      if (tl.rotate?.length) p.rotation += sample(tl.rotate as any, time, 'value', 0);
      if (tl.translate?.length) {
        p.x += sample(tl.translate as any, time, 'x', 0);
        p.y += sample(tl.translate as any, time, 'y', 1);
      }
      if (tl.scale?.length) {
        p.scaleX *= sample(tl.scale as any, time, 'x', 0);
        p.scaleY *= sample(tl.scale as any, time, 'y', 1);
      }
      if (tl.shear?.length) {
        p.shearX += sample(tl.shear as any, time, 'x', 0);
        p.shearY += sample(tl.shear as any, time, 'y', 1);
      }
    }
    for (const [name, tl] of Object.entries(animation.slots ?? {})) {
      const p = this.slots[this.slotIndex.get(name) ?? -1];
      if (!p) continue;
      if (tl.rgba?.length) sampleColor(tl.rgba, time, p);
      if (tl.attachment?.length) {
        const i = findSegment(tl.attachment, time);
        if (i >= 0) p.attachment = tl.attachment[i].name;
      }
    }
    this.updateWorld();
  }

  updateWorld() {
    const w = this.world;
    this.bones.forEach((p, i) => {
      const rx = (p.rotation + p.shearX) * DEG;
      const ry = (p.rotation + p.shearY) * DEG;
      const a = Math.cos(rx) * p.scaleX;
      const b = Math.sin(rx) * p.scaleX;
      const c = -Math.sin(ry) * p.scaleY;
      const d = Math.cos(ry) * p.scaleY;
      const o = i * 6;
      const parent = this.parents[i];
      if (parent < 0) {
        w.set([a, b, c, d, p.x, p.y], o);
        return;
      }
      const q = parent * 6;
      const pa = w[q], pb = w[q + 1], pc = w[q + 2], pd = w[q + 3];
      w[o] = pa * a + pc * b;
      w[o + 1] = pb * a + pd * b;
      w[o + 2] = pa * c + pc * d;
      w[o + 3] = pb * c + pd * d;
      w[o + 4] = pa * p.x + pc * p.y + w[q + 4];
      w[o + 5] = pb * p.x + pd * p.y + w[q + 5];
    });
  }
}
