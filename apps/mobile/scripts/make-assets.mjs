// Generates icon, adaptive icon, splash mark and favicon with the true brand mark: two rounded panes, 34 : 8 : 58, height 74/118, corner 14/118
// (packages/design-tokens `mark`), gold + warm white on the canvas. No third-party assets.
// Run: node scripts/make-assets.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CANVAS = [0x09, 0x09, 0x09], GOLD = [0xf2, 0xb5, 0x44], LIGHT = [0xf3, 0xef, 0xe8];
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");
mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([l, t, data, c]); };
const png = (w, h, rgba) => {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};

/** Signed distance to a rounded rectangle centred at (cx, cy). Negative inside. */
const rrect = (x, y, cx, cy, hw, hh, r) => { const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };

// The mark in a 118 x 74 box (tokens `mark`).
const M = { w: 118, h: 74, gold: { x: 0, w: 40.12 }, pane: { x: 49.56, w: 68.44 }, r: 14 };
/** Which pane covers unit point (u, v) when the mark is `width` of the canvas wide and centred: 0 none, 1 gold, 2 light. */
function mark(u, v, width) {
  const k = (width) / M.w, x = (u - 0.5) / k * 1 + M.w / 2, y = (v - 0.5) / k + M.h / 2; // back to mark units
  const test = (p) => rrect(x, y, p.x + p.w / 2, M.h / 2, p.w / 2, M.h / 2, M.r) < 0;
  return test(M.gold) ? 1 : test(M.pane) ? 2 : 0;
}

function render(size, { width, background }) {
  const ss = 3, buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let g = 0, l = 0;
    for (let a = 0; a < ss; a++) for (let b = 0; b < ss; b++) { const c = mark((px + (a + 0.5) / ss) / size, (py + (b + 0.5) / ss) / size, width); if (c === 1) g++; else if (c === 2) l++; }
    const n = ss * ss, cov = (g + l) / n, o = (py * size + px) * 4;
    for (let c = 0; c < 3; c++) {
      const ink = cov ? (GOLD[c] * g + LIGHT[c] * l) / (g + l) : 0;
      buf[o + c] = background ? Math.round(CANVAS[c] * (1 - cov) + ink * cov) : Math.round(ink);
    }
    buf[o + 3] = background ? 255 : Math.round(255 * cov);
  }
  return png(size, size, buf);
}

writeFileSync(join(out, "icon.png"), render(1024, { width: 0.58, background: true }));
writeFileSync(join(out, "adaptive-icon.png"), render(1024, { width: 0.44, background: false }));
writeFileSync(join(out, "splash-icon.png"), render(512, { width: 0.78, background: false }));
writeFileSync(join(out, "favicon.png"), render(96, { width: 0.7, background: true }));
console.log("assets written to", out);
