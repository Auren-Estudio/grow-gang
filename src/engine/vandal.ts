/**
 * Art animated in Vandal, in a game.
 *
 * Vandal's "export for the game" writes, for every asset,
 *   <category>/<asset>/<asset>.json   the animation
 *   <category>/<asset>/<page>.png     its images (or .webp)
 * Put that folder in public/assets and load each one with `loadAsset`:
 *
 *   const diamond = await loadAsset('assets/symbols/diamond', 'diamond', 0.5);
 *   const sprite = new AnimSprite(diamond.doc, diamond.textures);
 *   sprite.play('idle');
 *
 * The player itself is a copy kept in vendor/vandal (`npm run sync-runtime`).
 */
import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { AnimSprite, type AnimDoc, type PlayOptions } from '../../vendor/vandal';

export { AnimSprite, type AnimDoc, type PlayOptions };

export interface Asset {
  doc: AnimDoc;
  textures: Map<string, Texture>;
}

async function image(url: string, scale: number): Promise<ImageSource> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Asset ${url} (${response.status})`);
  // Decoded off the main thread and straight to premultiplied alpha: no hitch when it first shows.
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' });
  return new ImageSource({ resource: bitmap, alphaMode: 'premultiplied-alpha', resolution: scale });
}

/**
 * Loads an exported asset: `<base>/<name>.json` and the images next to it.
 * `scale` is how much the images were shrunk on export (0.5 = half size, the
 * export's default): the animation keeps its measures.
 */
export async function loadAsset(base: string, name: string, scale = 1): Promise<Asset> {
  const response = await fetch(`${base}/${name}.json`);
  if (!response.ok) throw new Error(`Asset ${name}.json (${response.status})`);
  const doc = (await response.json()) as AnimDoc;
  const textures = new Map<string, Texture>();
  await Promise.all(doc.atlas.pages.map(async (page) => void textures.set(page.image, new Texture({ source: await image(`${base}/${page.image}`, scale) }))));
  return { doc, textures };
}

/** A `land` animation starts with the symbol falling. A game that does the falling itself joins it where the symbol touches down. */
export function touchdown(doc: AnimDoc): number {
  const keys = doc.animations.land?.bones?.root?.translate ?? [];
  for (let i = 1; i < keys.length; i++) if (Math.abs(keys[i].y) < 1 && Math.abs(keys[i - 1].y) >= 1) return keys[i].time;
  return 0;
}

/** Cuts loose pieces out of one image (the figures of a number, say). `boxes` are [x, y, width, height] in the pixels of the original image. */
export async function loadSheet(url: string, boxes: Record<string, [number, number, number, number]>, scale = 1): Promise<Map<string, Texture>> {
  const source = await image(url, scale);
  return new Map(Object.entries(boxes).map(([name, [x, y, width, height]]) => [name, new Texture({ source, frame: new Rectangle(x, y, width, height) })]));
}
