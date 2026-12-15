// @ts-nocheck
/**
 * The Auren animation document: a self-contained JSON describing a skeleton,
 * its atlas and its animations. Coordinates are y-up with the origin on the
 * root bone; rotations are in degrees, counter-clockwise.
 */

export const FORMAT = 'auren-anim';
export const FORMAT_VERSION = 1;

export type BlendMode = 'normal' | 'additive' | 'multiply' | 'screen';

/**
 * Easing of the segment that starts at a key. Omitted = linear. A bezier is
 * [cx1, cy1, cx2, cy2] per animated value, in absolute time/value units.
 */
export type Curve = 'stepped' | number[];

export interface AnimBone {
  name: string;
  /** Parents are always listed before their children. */
  parent?: string;
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  length?: number;
}

export interface AnimSlot {
  name: string;
  bone: string;
  /** Attachment shown in the setup pose; omitted = nothing. */
  attachment?: string;
  /** Setup tint, rrggbbaa. Defaults to ffffffff. */
  color?: string;
  blend?: BlendMode;
  /**
   * Name of an earlier slot whose image clips this one: it only shows where that image is painted, with its
   * soft edge (its alpha is the mask). For light that must stay on an object, such as a glint crossing a plate.
   * The clipping slot must show a region (not a mesh); while it is not drawn, neither is this one.
   */
  clip?: string;
  /** Shrinks the clipping image by this many pixels before it clips: keeps the light off its outline and halo. */
  clipInset?: number;
  /** Deleted by hand in the editor: never drawn. Exports leave these slots out. */
  hidden?: boolean;
}

export interface RegionAttachment {
  type: 'region';
  /** Atlas region name. */
  region: string;
  /** Centre of the image relative to the bone. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MeshAttachment {
  type: 'mesh';
  region: string;
  width: number;
  height: number;
  uvs: number[];
  triangles: number[];
  hull: number;
  /** Unweighted: [x, y, ...]. Weighted: [boneCount, boneIndex, x, y, weight, ...]. */
  vertices: number[];
  weighted?: boolean;
}

export type Attachment = RegionAttachment | MeshAttachment;

export interface AtlasRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AtlasPage {
  /** Image file name, next to the JSON. */
  image: string;
  width: number;
  height: number;
  regions: Record<string, AtlasRegion>;
}

export interface RotateKey {
  time: number;
  value: number;
  curve?: Curve;
}

export interface XYKey {
  time: number;
  x: number;
  y: number;
  curve?: Curve;
}

export interface RgbaKey {
  time: number;
  color: string;
  curve?: Curve;
}

export interface AttachmentKey {
  time: number;
  name: string | null;
}

export interface DeformKey {
  time: number;
  /** Per-vertex [dx, dy, ...] offsets added to the mesh vertices. */
  vertices: number[];
  curve?: Curve;
}

export interface BoneTimelines {
  /** Added to the setup rotation. */
  rotate?: RotateKey[];
  /** Added to the setup position. */
  translate?: XYKey[];
  /** Multiplies the setup scale. */
  scale?: XYKey[];
  shear?: XYKey[];
}

export interface SlotTimelines {
  rgba?: RgbaKey[];
  attachment?: AttachmentKey[];
}

/** What a preset produces. */
export interface AnimationTracks {
  bones?: Record<string, BoneTimelines>;
  slots?: Record<string, SlotTimelines>;
  /** Keyed by slot name. */
  deform?: Record<string, DeformKey[]>;
}

export interface Animation extends AnimationTracks {
  /** Seconds. */
  duration: number;
  /** Whether the animation is meant to be played in a loop. */
  loop: boolean;
}

export interface AnimDoc {
  format: typeof FORMAT;
  version: number;
  name: string;
  /** Size of the symbol; the root bone sits at its bottom centre. */
  width: number;
  height: number;
  fps: number;
  atlas: { pages: AtlasPage[] };
  bones: AnimBone[];
  /** In draw order, back to front. */
  slots: AnimSlot[];
  /** Keyed by attachment name. */
  attachments: Record<string, Attachment>;
  animations: Record<string, Animation>;
}

/** Throws a readable error when `value` is not a document this runtime can play. */
export function assertAnimDoc(value: unknown): asserts value is AnimDoc {
  const doc = value as Partial<AnimDoc> | null;
  if (!doc || typeof doc !== 'object' || doc.format !== FORMAT) {
    throw new Error(`Not an Auren animation file (expected "format": "${FORMAT}")`);
  }
  if (doc.version !== FORMAT_VERSION) {
    throw new Error(`Unsupported file version ${doc.version}; this runtime reads version ${FORMAT_VERSION}`);
  }
  if (!Array.isArray(doc.bones) || !Array.isArray(doc.slots) || !doc.atlas || !doc.attachments) {
    throw new Error('The animation file is incomplete (bones, slots, atlas or attachments missing)');
  }
}
