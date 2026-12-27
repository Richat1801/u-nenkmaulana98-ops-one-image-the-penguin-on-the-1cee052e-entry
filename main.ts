// The Penguin on the Night Shift at the Tiny Lighthouse
// Procedural picture, Node standard library only, deterministic, no network.
// A very sleepy, very large penguin keeper polishes the lamp of a tiny
// lighthouse with one flipper, clutches a steaming mug with the other, and
// keeps the beam shining for one small sleepy boat.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const W = 1024, H = 1024;
const buf = new Float32Array(W * H * 3);
type RGB = [number, number, number];
const C = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (d: number) => clamp01(0.5 - d); // d = signed distance, px

function blend(x: number, y: number, col: RGB, a: number) {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  buf[i] += (col[0] - buf[i]) * a;
  buf[i + 1] += (col[1] - buf[i + 1]) * a;
  buf[i + 2] += (col[2] - buf[i + 2]) * a;
}

// Rasterise a signed-distance field over its bounding box (1px AA edge).
function sdf(x0: number, y0: number, x1: number, y1: number,
             dist: (x: number, y: number) => number, col: RGB, alpha = 1) {
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++)
    for (let x = xa; x <= xb; x++) blend(x, y, col, alpha * smooth(dist(x + 0.5, y + 0.5)));
}
function ellipse(cx: number, cy: number, rx: number, ry: number, col: RGB, alpha = 1, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot), R = Math.max(rx, ry) + 2;
  sdf(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
    return (Math.hypot(u, v) - 1) * Math.min(rx, ry);
  }, col, alpha);
}
const circle = (cx: number, cy: number, r: number, col: RGB, alpha = 1) =>
  ellipse(cx, cy, r, r, col, alpha);
function capsule(x1: number, y1: number, x2: number, y2: number, r: number, col: RGB, alpha = 1) {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  sdf(Math.min(x1, x2) - r - 2, Math.min(y1, y2) - r - 2,
      Math.max(x1, x2) + r + 2, Math.max(y1, y2) + r + 2, (x, y) => {
    const t = clamp01(((x - x1) * dx + (y - y1) * dy) / len2);
    return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) - r;
  }, col, alpha);
}
function poly(pts: [number, number][], col: RGB, alpha = 1) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  sdf(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2, (x, y) => {
    let inside = false, d = 1e9;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      const dx = xj - xi, dy = yj - yi, l2 = dx * dx + dy * dy || 1;
      const t = clamp01(((x - xi) * dx + (y - yi) * dy) / l2);
      d = Math.min(d, Math.hypot(x - (xi + dx * t), y - (yi + dy * t)));
    }
    return inside ? -d : d;
  }, col, alpha);
}
function rrect(cx: number, cy: number, hw: number, hh: number, r: number, col: RGB, alpha = 1) {
  sdf(cx - hw - 2, cy - hh - 2, cx + hw + 2, cy + hh + 2, (x, y) => {
    const qx = Math.abs(x - cx) - (hw - r), qy = Math.abs(y - cy) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }, col, alpha);
}
function glow(cx: number, cy: number, r: number, col: RGB, strength: number) {
  sdf(cx - r, cy - r, cx + r, cy + r, (x, y) => Math.hypot(x - cx, y - cy) - r, col, 0); // bounds only
  const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(W - 1, Math.ceil(cx + r));
  const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d < 1) blend(x, y, col, strength * (1 - d) * (1 - d));
  }
}
// Deterministic RNG for stars / sparkle placement.
let seed = 20261227;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// ---------- sky & sea ----------
const skyTop = C("#0b1030"), skyMid = C("#1b2a5e"), skyLow = C("#2e5a7a");
const seaTop = C("#17456b"), seaBot = C("#0a2440");
for (let y = 0; y < H; y++) {
  let col: RGB;
  if (y < 745) {
    const t = y / 745;
    col = t < 0.55 ? mix(skyTop, skyMid, t / 0.55) : mix(skyMid, skyLow, (t - 0.55) / 0.45);
  } else col = mix(seaTop, seaBot, (y - 745) / (H - 745));
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2];
  }
}
// stars (avoid the moon corner cluster being too dense)
for (let i = 0; i < 240; i++) {
  const x = rnd() * W, y = rnd() * 700, r = 0.8 + rnd() * 2.2;
  circle(x, y, r, C("#fff6d8"), 0.35 + rnd() * 0.65);
  if (rnd() < 0.08) { // four-point sparkle
    capsule(x - 9, y, x + 9, y, 1.1, C("#fff6d8"), 0.7);
    capsule(x, y - 9, x, y + 9, 1.1, C("#fff6d8"), 0.7);
  }
}
// crescent moon, top left, with a sleepy closed eye
circle(148, 138, 58, C("#f7e8b0"));
circle(178, 118, 50, mix(skyTop, skyMid, 0.25));
circle(118, 150, 4, C("#e3cf8e")); // a crater dimple on the sleepy moon

// ---------- light beams (behind everything solid) ----------
const lampX = 428, lampY = 262;
poly([[lampX + 20, lampY - 26], [W, 500], [W, 790], [lampX + 20, lampY + 30]], C("#ffd76a"), 0.16);
poly([[lampX + 20, lampY - 12], [W, 565], [W, 725], [lampX + 20, lampY + 16]], C("#ffe89a"), 0.20);
poly([[lampX - 20, lampY - 22], [0, 400], [0, 590], [lampX - 20, lampY + 26]], C("#ffd76a"), 0.10);
glow(lampX, lampY, 300, C("#ffca55"), 0.30);
// beam glitter on the water, right side
for (let i = 0; i < 46; i++) {
  const x = 560 + rnd() * 440, y = 770 + rnd() * 220;
  capsule(x, y, x + 14 + rnd() * 30, y, 2.2, C("#ffd76a"), 0.25 + rnd() * 0.4);
}
// sea wavelets
for (let i = 0; i < 70; i++) {
  const x = rnd() * W, y = 765 + rnd() * 240, w = 16 + rnd() * 42;
  capsule(x, y, x + w, y, 2.4, C("#7fc4dd"), 0.16 + rnd() * 0.22);
}

// ---------- rocky islet ----------
ellipse(360, 925, 360, 105, C("#26354d"));
ellipse(210, 895, 190, 78, C("#31455f"));
ellipse(520, 905, 210, 82, C("#2b3f58"));
ellipse(360, 880, 300, 66, C("#3a5170"));
ellipse(150, 862, 95, 34, C("#465f7e"));
ellipse(585, 868, 105, 36, C("#425a78"));
// foam scallops where rock meets sea
for (let i = 0; i < 16; i++) {
  const x = 30 + i * 44 + rnd() * 14, y = 958 + rnd() * 26;
  ellipse(x, y, 26 + rnd() * 16, 7, C("#cfeaf2"), 0.5);
}

// ---------- tiny lighthouse (tower x 355..500, base 875, lamp 262) ----------
const towerL = (y: number) => 355 + (875 - y) * 0.055; // sides taper upward
const towerR = (y: number) => 500 - (875 - y) * 0.055;
const stripeCols = [C("#e14b3c"), C("#fdf3e0"), C("#e14b3c"), C("#fdf3e0"), C("#e14b3c"), C("#fdf3e0")];
for (let s = 0; s < 6; s++) {
  const yTop = 340 + s * 89, yBot = yTop + 89;
  poly([[towerL(yTop), yTop], [towerR(yTop), yTop], [towerR(yBot), yBot], [towerL(yBot), yBot]], stripeCols[s]);
}
// soft shading down the tower's right side + warm rim on the left
poly([[452, 340], [towerR(340), 340], [towerR(875), 875], [468, 875]], C("#7a2a3a"), 0.18);
capsule(towerL(360) + 4, 365, towerL(850) + 4, 850, 5, C("#ffe0ae"), 0.35);
// arched door + glowing round window
rrect(428, 818, 30, 58, 28, C("#27435f"));
circle(428, 822, 5, C("#ffd76a"));
circle(428, 560, 21, C("#27435f"));
circle(428, 560, 15, C("#ffd76a"));
capsule(413, 560, 443, 560, 3, C("#27435f"));
capsule(428, 545, 428, 575, 3, C("#27435f"));
// gallery platform + railing
ellipse(428, 338, 88, 17, C("#27435f"));
for (let i = 0; i < 9; i++) {
  const x = 356 + i * 18;
  capsule(x, 300, x, 334, 3, C("#1d3349"));
}
capsule(352, 302, 504, 302, 4, C("#1d3349"));
// lamp room: warm glass, bright core, mullions, roof
rrect(428, 262, 47, 44, 10, C("#ffdf8a"));
glow(lampX, lampY, 95, C("#fff3b0"), 0.55);
circle(428, 262, 24, C("#fff8d0"));
circle(428, 262, 12, C("#ffffff"));
for (const dx of [-47, -16, 16, 47]) capsule(428 + dx, 220, 428 + dx, 305, 5, C("#27435f"));
capsule(381, 220, 475, 220, 6, C("#27435f"));
capsule(381, 305, 475, 305, 6, C("#27435f"));
poly([[368, 222], [488, 222], [428, 152]], C("#c93a30"));
poly([[428, 152], [488, 222], [452, 222]], C("#a52c26"));
capsule(428, 152, 428, 128, 4, C("#27435f"));
circle(428, 120, 10, C("#ffd76a"));
// sparkles of a freshly polished lamp
for (const [sx, sy, s] of [[352, 205, 13], [512, 190, 10], [500, 300, 8]] as const) {
  capsule(sx - s, sy, sx + s, sy, 2.6, C("#fff3b0"), 0.95);
  capsule(sx, sy - s, sx, sy + s, 2.6, C("#fff3b0"), 0.95);
}

// ---------- the penguin keeper (big, sleepy, on duty) ----------
const ink = C("#232c3d"), inkSoft = C("#33415c"), cream = C("#fff6e3");
// tail + feet first
ellipse(668, 878, 62, 30, ink, 1, 0.5);
ellipse(596, 904, 50, 16, C("#f59b23"));
ellipse(712, 904, 50, 16, C("#f59b23"));
ellipse(596, 899, 50, 11, C("#ffb340"));
ellipse(712, 899, 50, 11, C("#ffb340"));
// left flipper stretched WAY up to polish the lamp glass (the gag: he is
// far too big for this lighthouse, and still doing the job properly)
capsule(552, 560, 478, 312, 27, ink);
// body
ellipse(652, 648, 152, 252, ink);
ellipse(652, 648, 152, 252, inkSoft, 0); // (kept flat; shading below)
ellipse(590, 560, 90, 190, inkSoft, 0.55, 0.18); // moonlit left sheen
ellipse(652, 700, 104, 178, cream);              // belly
ellipse(652, 700, 104, 178, C("#ffe9c4"), 0.0);
ellipse(620, 640, 66, 130, C("#ffffff"), 0.5, 0.1);
// face: white mask, sleepy half-lidded eyes, yawning beak, blush
ellipse(652, 462, 96, 84, cream);
ellipse(652, 420, 96, 44, ink);        // dark cap of the head over the mask
ellipse(652, 452, 88, 62, cream);
for (const ex of [612, 692]) {
  // eyes gently shut: a shallow contented arc, yawning through the shift
  capsule(ex - 19, 454, ex - 10, 464, 4.5, ink);
  capsule(ex - 10, 464, ex + 10, 464, 4.5, ink);
  capsule(ex + 10, 464, ex + 19, 454, 4.5, ink);
  capsule(ex - 13, 482, ex + 13, 482, 3, C("#d8c9a8")); // sleepy under-eye crease
}
// yawning open beak
poly([[622, 492], [682, 492], [652, 516]], C("#f59b23"));
poly([[630, 512], [674, 512], [652, 540]], C("#e07f16"));
ellipse(652, 514, 17, 10, C("#8a3b2e"));       // open mouth
ellipse(652, 520, 10, 5, C("#d96a5a"));        // tongue
ellipse(578, 500, 20, 12, C("#ffb3a0"), 0.8);  // blush
ellipse(726, 500, 20, 12, C("#ffb3a0"), 0.8);
// nightcap: striped, flopping sideways, pompom
{
  const capPts: [number, number, number][] = [
    [612, 402, 46], [664, 356, 44], [724, 356, 38], [776, 396, 32], [800, 452, 26],
  ];
  for (let i = 0; i < capPts.length - 1; i++) {
    const [ax, ay, ar] = capPts[i], [bx, by, br] = capPts[i + 1];
    capsule(ax, ay, bx, by, (ar + br) / 2, C("#2e8b9a"));
  }
  // thin cream bands across the floppy tail
  capsule(716, 322, 742, 388, 9, C("#fdf3e0"), 0.95);
  capsule(772, 368, 800, 424, 8, C("#fdf3e0"), 0.95);
  ellipse(640, 398, 78, 40, C("#2e8b9a"));     // cap dome over the head
  capsule(622, 364, 648, 404, 9, C("#fdf3e0"), 0.9); // dome stripe
}
rrect(652, 416, 86, 17, 16, C("#e14b3c"));    // cap band
circle(804, 486, 28, C("#fdf3e0"));            // pompom
circle(793, 475, 10, C("#ffffff"), 0.8);
// scarf: wrap + a tail fluttering in the sea breeze
ellipse(652, 586, 110, 27, C("#e14b3c"));
ellipse(652, 579, 110, 20, C("#ef6350"));
for (const dx of [-72, -36, 0, 36, 72]) capsule(652 + dx, 564, 652 + dx, 598, 4, C("#fdf3e0"), 0.8);
// scarf tail hanging down the belly, fringed
poly([[566, 596], [620, 596], [612, 706], [560, 700]], C("#e14b3c"));
capsule(562, 648, 616, 652, 5, C("#fdf3e0"), 0.9);
for (const fx of [568, 584, 600]) capsule(fx, 702, fx - 2, 724, 3.5, C("#e14b3c"));
// a stitched patch on the belly: this keeper has done many shifts
rrect(716, 756, 26, 22, 8, C("#f3dfba"));
capsule(700, 744, 712, 756, 2.5, C("#c9a94e")); // cross-stitches
capsule(712, 744, 700, 756, 2.5, C("#c9a94e"));
capsule(722, 758, 734, 770, 2.5, C("#c9a94e"));
capsule(734, 758, 722, 770, 2.5, C("#c9a94e"));
// right flipper holding the mug out to the side
capsule(768, 620, 842, 688, 36, ink);
ellipse(800, 656, 34, 74, ink, 1, -0.7);
// mug of something hot, steam curls
rrect(862, 668, 38, 42, 12, C("#e14b3c"));
rrect(862, 652, 38, 12, 8, C("#8a4a2b"));      // coffee surface
ellipse(862, 652, 30, 8, C("#a8643a"));
capsule(900, 648, 928, 668, 8, C("#e14b3c"));  // handle
capsule(928, 668, 900, 692, 8, C("#e14b3c"));
circle(862, 682, 13, C("#fdf3e0"));            // mug motif: a little moon
circle(869, 677, 11, C("#e14b3c"));
for (const [sx, ph] of [[842, 0], [878, 2.2]] as const) {
  let px = sx, py = 626;
  for (let i = 1; i <= 14; i++) {
    const nx = sx + Math.sin(ph + i * 0.55) * 11, ny = 626 - i * 7.5;
    capsule(px, py, nx, ny, 4.2, C("#eaf6fb"), 0.75 * (1 - i / 16));
    px = nx; py = ny;
  }
}
// polishing cloth in the raised flipper tip, pressed to the glass
// soft yellow polishing cloth bunched in the flipper tip, on the glass
ellipse(462, 284, 42, 34, C("#f7d774"), 1, 0.4);
ellipse(446, 262, 30, 24, C("#fbe39a"), 1, 0.4);
ellipse(486, 306, 26, 20, C("#eebd4e"), 1, 0.4);
capsule(438, 262, 458, 300, 3, C("#d9a83c"));  // cloth folds
capsule(466, 252, 482, 292, 3, C("#d9a83c"));

// ---------- one small sleepy boat in the beam ----------
const boatX = 862, boatY = 872;
capsule(boatX, boatY - 118, boatX, boatY - 6, 5, C("#6b4a2f"));       // mast
poly([[boatX + 6, boatY - 116], [boatX + 6, boatY - 18], [boatX + 78, boatY - 18]], C("#fdf3e0")); // sail
poly([[boatX - 6, boatY - 100], [boatX - 6, boatY - 18], [boatX - 56, boatY - 18]], C("#f3dfba"));
capsule(boatX + 26, boatY - 62, boatX + 48, boatY - 54, 3.4, C("#8a6a45")); // sail's closed eye
circle(boatX, boatY - 128, 9, C("#ffd76a"));                          // boat lantern
glow(boatX, boatY - 128, 46, C("#ffca55"), 0.4);
poly([[boatX - 92, boatY - 14], [boatX + 96, boatY - 14], [boatX + 64, boatY + 34], [boatX - 58, boatY + 34]], C("#b5452f"));
poly([[boatX - 92, boatY - 14], [boatX + 96, boatY - 14], [boatX + 88, boatY + 2], [boatX - 84, boatY + 2]], C("#8a3322"));
for (const dx of [-44, 0, 44]) circle(boatX + dx, boatY + 12, 8, C("#ffd76a")); // portholes
ellipse(boatX, boatY + 44, 104, 10, C("#cfeaf2"), 0.45);              // wake foam
for (const [bx, by, br] of [[boatX + 84, boatY - 120, 8], [boatX + 106, boatY - 152, 12], [boatX + 134, boatY - 192, 17]] as const) {
  circle(bx, by, br, C("#d9eefb"), 0.3);
  circle(bx - br * 0.35, by - br * 0.35, br * 0.28, C("#ffffff"), 0.7);
}
// foreground wave scallops
for (let i = 0; i < 12; i++) {
  const x = 40 + i * 88 + rnd() * 20;
  capsule(x, 1002, x + 46, 1002, 4, C("#7fc4dd"), 0.35);
}

// ---------- PNG encode (own encoder: zlib + CRC32) ----------
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const si = (y * W + x) * 3, di = y * (1 + W * 3) + 1 + x * 3;
    raw[di] = Math.round(Math.max(0, Math.min(255, buf[si])));
    raw[di + 1] = Math.round(Math.max(0, Math.min(255, buf[si + 1])));
    raw[di + 2] = Math.round(Math.max(0, Math.min(255, buf[si + 2])));
  }
}
const ihdr = new Uint8Array(13);
const idv = new DataView(ihdr.buffer);
idv.setUint32(0, W); idv.setUint32(4, H);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);
const outPath = process.argv[2] ?? "/output/entry.png";
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
console.log(`wrote ${outPath} ${W}x${H} ${png.length} bytes`);
