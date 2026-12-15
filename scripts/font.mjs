/**
 * THE GAME'S LETTERING, READY FOR THE GAME: from the four generated sheets (numbers and letters, white and gold; their
 * prompt is auren-animator/prompts/slot-cogollos/fuente-chatgpt.md) to one atlas per colour in public/ui/.
 *
 *   node scripts/font.mjs [folder with the sheets]
 *
 * Each sign is found in its cell of the sheet (the sheets are an invisible grid, one sign per cell), cut by its
 * outline, scaled so that the digits and the capitals are all HEIGHT tall, and packed into
 *   public/ui/font-white.webp, public/ui/font-gold.webp   the same places in both
 *   src/game/font.json                                   where each sign is, and how far below the top of the line
 *
 * Plain node, no dependencies (cwebp from the system for the WebP).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = process.argv[2] ?? join(homedir(), 'Developer/auren-animator/prompts/slot-cogollos/fuente/low-poly');
/** How tall a digit or a capital is in the atlas, in pixels. */
const HEIGHT = 96;
/** Air round each sign in the atlas, so that no neighbour bleeds into it when it is drawn smaller. */
const PAD = 3;
const ATLAS = 1024;

const NUMBERS = { cols: 6, rows: 4, signs: ['012345', '6789.,', '$€¥£×+', '-%/:()'] };
const LETTERS = { cols: 6, rows: 5, signs: ['ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', "YZ!?'&"] };
/** The signs as tall as a digit: they give each sheet its size. */
const TALL = /[0-9A-Z]/;
/** The signs that stand on the line: they give each row its line. */
const STANDING = /[0-9A-Z$€¥£%&?!]/;

function readPng(file) {
  const data = readFileSync(file);
  let at = 8;
  let width = 0, height = 0, type = 0;
  const idat = [];
  while (at < data.length) {
    const length = data.readUInt32BE(at);
    const kind = data.toString('latin1', at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0) throw new Error(`${file}: only 8-bit, non-interlaced PNG`);
      type = body[9];
    } else if (kind === 'IDAT') idat.push(body);
    at += 12 + length;
  }
  const bpp = { 6: 4, 2: 3 }[type];
  if (!bpp) throw new Error(`${file}: colour type ${type}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const px = Buffer.alloc(width * height * 4);
  const prev = Buffer.alloc(stride);
  const line = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    raw.copy(line, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const add = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      line[i] = (line[i] + add) & 255;
    }
    line.copy(prev);
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      line.copy(px, o, x * bpp, x * bpp + bpp);
      if (bpp === 3) px[o + 3] = 255;
    }
  }
  return { width, height, px };
}

function writePng(file, { width, height, px }) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (kind, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(kind, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) px.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

/** Where the sign in each cell is: the box round every pixel solid enough to be part of it. */
function measure(sheet, layout) {
  const { width, height, px } = sheet;
  const cw = width / layout.cols, ch = height / layout.rows;
  const found = [];
  layout.signs.forEach((row, r) => [...row].forEach((sign, c) => {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = Math.round(r * ch); y < Math.round((r + 1) * ch); y++) {
      for (let x = Math.round(c * cw); x < Math.round((c + 1) * cw); x++) {
        if (px[(y * width + x) * 4 + 3] < 24) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    if (x1 < 0) throw new Error(`"${sign}" not found in its cell`);
    // Its box must not run into the cell's edge: a sign cut off there (or touching a neighbour) is a bad sheet.
    if (x0 <= c * cw + 1 || x1 >= (c + 1) * cw - 2 || y0 <= r * ch + 1 || y1 >= (r + 1) * ch - 2) console.warn(`warning: "${sign}" touches its cell's edge`);
    found.push({ sign, row: r, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] });
  }));
  // Each row's line: where its tall signs stand. Each sheet's size: how tall they are.
  const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  const lines = layout.signs.map((_, r) => median(found.filter((f) => f.row === r && STANDING.test(f.sign)).map((f) => f.box[1] + f.box[3])));
  const tall = median(found.filter((f) => TALL.test(f.sign)).map((f) => f.box[3]));
  for (const f of found) f.line = lines[f.row];
  return { found, tall };
}

/** A box of the sheet, scaled by `k` with every pixel of the source averaged in (premultiplied, so edges stay clean). */
function shrink(sheet, [bx, by, bw, bh], k) {
  const w = Math.max(1, Math.round(bw * k)), h = Math.max(1, Math.round(bh * k));
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy0 = by + y / k, sy1 = by + (y + 1) / k;
    for (let x = 0; x < w; x++) {
      const sx0 = bx + x / k, sx1 = bx + (x + 1) / k;
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          const wgt = wx * wy;
          const i = (sy * sheet.width + sx) * 4;
          const al = sheet.px[i + 3] / 255;
          r += sheet.px[i] * al * wgt; g += sheet.px[i + 1] * al * wgt; b += sheet.px[i + 2] * al * wgt; a += al * wgt;
          area += wgt;
        }
      }
      const o = (y * w + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a);
        out[o + 3] = Math.round((a / area) * 255);
      }
    }
  }
  return { width: w, height: h, px: out };
}

const glyphs = {};
const atlases = { white: Buffer.alloc(ATLAS * ATLAS * 4), gold: Buffer.alloc(ATLAS * ATLAS * 4) };
let cx = 0, cy = 0, rowH = 0, used = 0;
for (const [name, layout] of [['numeros', NUMBERS], ['letras', LETTERS]]) {
  const sheets = { white: readPng(join(SOURCES, `${name}-blanca.png`)), gold: readPng(join(SOURCES, `${name}-dorada.png`)) };
  // Cut by the white sheet; the gold one has its signs in the same places, but each is measured on its own and the
  // two boxes joined, so neither colour loses an edge.
  const white = measure(sheets.white, layout);
  const gold = measure(sheets.gold, layout);
  const k = HEIGHT / white.tall;
  for (let i = 0; i < white.found.length; i++) {
    const a = white.found[i], b = gold.found[i];
    const x0 = Math.min(a.box[0], b.box[0]), y0 = Math.min(a.box[1], b.box[1]);
    const x1 = Math.max(a.box[0] + a.box[2], b.box[0] + b.box[2]), y1 = Math.max(a.box[1] + a.box[3], b.box[1] + b.box[3]);
    const box = [x0, y0, x1 - x0, y1 - y0];
    const pieces = { white: shrink(sheets.white, box, k), gold: shrink(sheets.gold, box, k) };
    const { width: w, height: h } = pieces.white;
    if (cx + w + PAD * 2 > ATLAS) (cx = 0), (cy += rowH), (rowH = 0);
    if (cy + h + PAD * 2 > ATLAS) throw new Error('the atlas is full');
    for (const colour of ['white', 'gold']) {
      const piece = pieces[colour];
      for (let y = 0; y < h; y++) piece.px.copy(atlases[colour], ((cy + PAD + y) * ATLAS + cx + PAD) * 4, y * w * 4, (y + 1) * w * 4);
    }
    // top: how far below the top of the line (a digit's top) the sign's box starts, in atlas pixels.
    glyphs[a.sign] = [cx + PAD, cy + PAD, w, h, Math.round((y0 - (a.line - white.tall)) * k)];
    cx += w + PAD * 2;
    rowH = Math.max(rowH, h + PAD * 2);
    used = cy + rowH;
  }
}

// Only as tall as it needs, rounded up to a power of two (mipmaps on any GPU).
let height = 1;
while (height < used) height *= 2;
const out = join(root, 'public/ui');
mkdirSync(out, { recursive: true });
for (const colour of ['white', 'gold']) {
  const png = join(root, `.font-${colour}.png`);
  writePng(png, { width: ATLAS, height, px: atlases[colour].subarray(0, ATLAS * height * 4) });
  execFileSync('cwebp', ['-quiet', '-q', '92', '-alpha_q', '100', '-exact', png, '-o', join(out, `font-${colour}.webp`)]);
  execFileSync('rm', [png]);
}
writeFileSync(join(root, 'src/game/font.json'), `${JSON.stringify({ height: HEIGHT, atlas: [ATLAS, height], glyphs })}\n`);
console.log(`${Object.keys(glyphs).length} signs, atlas ${ATLAS} × ${height}`);
