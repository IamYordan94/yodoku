// make-app-art.mjs — draws the Yodoku app art: the "sticker Y".
//
//   node scripts/make-app-art.mjs
//
// One drawing, written out in every form Android and Google Play ask for:
//   • the app icon as sharp vector files (normal + the one-colour "themed" form)
//   • the start screen mark (same sticker on the dark background)
//   • the small symbol next to the daily reminder
//   • picture files for old Android versions and for the Play Store listing
//   • the website's icon (public/images/yodoku-logo.png)
//
// Nothing here needs an extra package: the pictures are computed point by point
// and saved as PNG with what Node already has. Change a number below, run the
// script again, and every file follows.
//
// The start screen inside index.html (#boot-loader) uses the same numbers by
// hand. If the sticker changes here, change it there too.

import { deflateSync, crc32 } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');

// ── The drawing, on Android's 108-unit icon canvas ──────────────────────────
// Android shows only the middle 72 units of an icon and may cut that to a
// circle, so everything stays within 33 units of the centre.
const CENTRE = 54;
const HALF = 20;      // the paper tile is 40 units wide
const CORNER = 6;
const BORDER = 2.2;   // ink line around the tile
const SHADOW = 3.2;   // the hard shadow sits this far down and right
const SHIFT = -1.6;   // moves tile + shadow back so the pair looks centred
const TILT = -7;      // degrees; the sticker leans a little to the left
const Y_SHAPE = [
  [43, 42.45], [49.6, 42.45], [54, 51.25], [58.4, 42.45], [65, 42.45],
  [57.025, 56.2], [57.025, 65.55], [50.975, 65.55], [50.975, 56.2],
];

const INK = '#141414';
const PAPER = '#f6f3ec';
const LIME = '#d9f24b';

// ── Vector files ────────────────────────────────────────────────────────────
const n = (v) => String(Math.round(v * 1000) / 1000);

function tilePath(cx, cy, half, r) {
  const [l, t, rgt, b] = [cx - half, cy - half, cx + half, cy + half];
  return `M${n(l + r)},${n(t)} H${n(rgt - r)} A${n(r)},${n(r)} 0 0 1 ${n(rgt)},${n(t + r)} ` +
    `V${n(b - r)} A${n(r)},${n(r)} 0 0 1 ${n(rgt - r)},${n(b)} ` +
    `H${n(l + r)} A${n(r)},${n(r)} 0 0 1 ${n(l)},${n(b - r)} ` +
    `V${n(t + r)} A${n(r)},${n(r)} 0 0 1 ${n(l + r)},${n(t)} Z`;
}
const polygonPath = (pts) => `M${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' L')} Z`;

const TILE = tilePath(CENTRE, CENTRE, HALF, CORNER);
const TILE_SHADOW = tilePath(CENTRE + SHADOW, CENTRE + SHADOW, HALF, CORNER);
const Y_PATH = polygonPath(Y_SHAPE);

const head = (sizeDp, comment) => `<?xml version="1.0" encoding="utf-8"?>
<!-- ${comment} Written by scripts/make-app-art.mjs: change it there. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${sizeDp}dp"
    android:height="${sizeDp}dp"
    android:viewportWidth="108"
    android:viewportHeight="108">`;

function stickerVector(sizeDp, shadowColour, comment) {
  return `${head(sizeDp, comment)}
    <group
        android:pivotX="${CENTRE}"
        android:pivotY="${CENTRE}"
        android:rotation="${TILT}"
        android:translateX="${SHIFT}"
        android:translateY="${SHIFT}">
        <path android:fillColor="${shadowColour}" android:pathData="${TILE_SHADOW}" />
        <path
            android:fillColor="${PAPER}"
            android:strokeColor="${INK}"
            android:strokeWidth="${BORDER}"
            android:pathData="${TILE}" />
        <path android:fillColor="${INK}" android:pathData="${Y_PATH}" />
    </group>
</vector>
`;
}

// One colour only: Android paints it in the colours of the phone's theme.
const monochromeVector = `${head(108, 'App icon, one-colour form for themed icons (Android 13+).')}
    <group android:pivotX="${CENTRE}" android:pivotY="${CENTRE}" android:rotation="${TILT}">
        <path
            android:fillColor="#00000000"
            android:strokeColor="#000000"
            android:strokeWidth="3.2"
            android:pathData="${TILE}" />
        <path android:fillColor="#000000" android:pathData="${Y_PATH}" />
    </group>
</vector>
`;

// Reminder symbol: Android draws it in one colour, so it is a solid tile with
// the Y cut out. 24-unit canvas.
const scale24 = (v) => (v - CENTRE) * (18 / (2 * HALF)) + 12;
const statTile = tilePath(12, 12, 9, 2.7);
const statY = polygonPath(Y_SHAPE.map(([x, y]) => [scale24(x), scale24(y)]));
const statVector = `<?xml version="1.0" encoding="utf-8"?>
<!-- Small symbol shown with the daily reminder. Written by scripts/make-app-art.mjs: change it there. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <group android:pivotX="12" android:pivotY="12" android:rotation="${TILT}">
        <path
            android:fillColor="#FFFFFF"
            android:fillType="evenOdd"
            android:pathData="${statTile} ${statY}" />
    </group>
</vector>
`;

const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`;

const iconBackground = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${LIME.toUpperCase()}</color>
</resources>
`;

// ── Picture files (PNG) ─────────────────────────────────────────────────────
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const tilt = (-TILT * Math.PI) / 180; // turn a point back into the sticker's own frame
const COS = Math.cos(tilt);
const SIN = Math.sin(tilt);

function inTile(x, y, cx, cy, half, r) {
  const dx = Math.abs(x - cx) - (half - r);
  const dy = Math.abs(y - cy) - (half - r);
  if (dx > r || dy > r) return false;
  if (dx <= 0 || dy <= 0) return true;
  return dx * dx + dy * dy <= r * r;
}

function inPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Colour of the sticker at a point of the 108-unit canvas, or null outside it. */
function stickerAt(u, v, colours) {
  const dx = u - SHIFT - CENTRE;
  const dy = v - SHIFT - CENTRE;
  const x = dx * COS - dy * SIN + CENTRE;
  const y = dx * SIN + dy * COS + CENTRE;
  if (inPolygon(x, y, Y_SHAPE)) return colours.y;
  if (inTile(x, y, CENTRE, CENTRE, HALF - BORDER / 2, CORNER - BORDER / 2)) return colours.tile;
  if (inTile(x, y, CENTRE, CENTRE, HALF + BORDER / 2, CORNER + BORDER / 2)) return colours.border;
  if (inTile(x, y, CENTRE + SHADOW, CENTRE + SHADOW, HALF, CORNER)) return colours.shadow;
  return null;
}

const SAMPLES = 4; // 4 x 4 points per pixel: smooth edges
const REACH = 36;  // the sticker never reaches further than this from the centre

/**
 * shape: 'full' (a flat rectangle), 'rounded' or 'circle' (old-Android icons).
 * pxPerUnit: how many pixels one canvas unit takes.
 */
function draw(width, height, { background, shape, pxPerUnit, colours }) {
  const out = Buffer.alloc(width * height * 4);
  const bg = rgb(background);
  const cx = width / 2;
  const cy = height / 2;
  const reach = REACH * pxPerUnit;
  const radius = Math.min(width, height) / 2;

  const inShape = (px, py) => {
    if (shape === 'full') return true;
    if (shape === 'circle') return (px - cx) ** 2 + (py - cy) ** 2 <= radius * radius;
    return inTile(px, py, cx, cy, radius, radius * 0.45); // rounded square
  };

  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const at = (py * width + px) * 4;
      const near = Math.abs(px - cx) <= reach + 1 && Math.abs(py - cy) <= reach + 1;
      if (shape === 'full' && !near) {
        out[at] = bg[0]; out[at + 1] = bg[1]; out[at + 2] = bg[2]; out[at + 3] = 255;
        continue;
      }
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = px + (sx + 0.5) / SAMPLES;
          const y = py + (sy + 0.5) / SAMPLES;
          if (!inShape(x, y)) continue;
          const hit = stickerAt(CENTRE + (x - cx) / pxPerUnit, CENTRE + (y - cy) / pxPerUnit, colours) ?? bg;
          r += hit[0]; g += hit[1]; b += hit[2]; a++;
        }
      }
      if (a > 0) {
        out[at] = Math.round(r / a); out[at + 1] = Math.round(g / a); out[at + 2] = Math.round(b / a);
        out[at + 3] = Math.round((a * 255) / (SAMPLES * SAMPLES));
      }
    }
  }
  return png(width, height, out);
}

function png(width, height, rgba) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6; // 8 bits per channel, colour + transparency
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── Write everything ────────────────────────────────────────────────────────
const written = [];
function save(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  written.push(path.slice(ROOT.length + 1).replaceAll('\\', '/'));
}

const onLime = { y: rgb(INK), tile: rgb(PAPER), border: rgb(INK), shadow: rgb(INK) };
const onInk = { y: rgb(INK), tile: rgb(PAPER), border: rgb(INK), shadow: rgb(LIME) };

// Vector files
save(join(RES, 'drawable', 'ic_launcher_foreground.xml'), stickerVector(108, INK, 'App icon: the sticker Y. Sits on the lime background.'));
save(join(RES, 'drawable', 'ic_launcher_monochrome.xml'), monochromeVector);
save(join(RES, 'drawable', 'splash_icon.xml'), stickerVector(288, LIME, 'Start screen mark: the sticker Y on the dark background.'));
save(join(RES, 'drawable', 'ic_stat_yodoku.xml'), statVector);
save(join(RES, 'mipmap-anydpi-v26', 'ic_launcher.xml'), adaptiveIcon);
save(join(RES, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), adaptiveIcon);
save(join(RES, 'values', 'ic_launcher_background.xml'), iconBackground);

// Icons for Android 7 (newer versions use the vector files above)
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, d] of Object.entries(DENSITY)) {
  const size = 48 * d;
  const icon = { background: LIME, pxPerUnit: size / 72, colours: onLime };
  save(join(RES, `mipmap-${name}`, 'ic_launcher.png'), draw(size, size, { ...icon, shape: 'rounded' }));
  save(join(RES, `mipmap-${name}`, 'ic_launcher_round.png'), draw(size, size, { ...icon, shape: 'circle' }));
}

// Start screen pictures for Android 11 and older (the sticker is 106.7dp wide,
// the same size the newer start screen draws it)
const splash = (w, h, d) => draw(w, h, { background: INK, shape: 'full', pxPerUnit: (288 / 108) * d, colours: onInk });
save(join(RES, 'drawable', 'splash.png'), splash(480, 320, 1));
for (const [name, d] of Object.entries(DENSITY)) {
  const [short, long] = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] }[name];
  save(join(RES, `drawable-port-${name}`, 'splash.png'), splash(short, long, d));
  save(join(RES, `drawable-land-${name}`, 'splash.png'), splash(long, short, d));
}

// Google Play listing icon: a full square, Google rounds the corners itself
save(join(ROOT, 'docs', 'play-store', 'icon-512.png'),
  draw(512, 512, { background: LIME, shape: 'full', pxPerUnit: 512 / 72, colours: onLime }));

// Website icon (browser tab, home-screen shortcut, link previews): the same
// sticker on lime, with rounded corners like the app icon
save(join(ROOT, 'public', 'images', 'yodoku-logo.png'),
  draw(512, 512, { background: LIME, shape: 'rounded', pxPerUnit: 512 / 72, colours: onLime }));

// Files of the old icon that nothing uses any more
const old = [
  ...Object.keys(DENSITY).map((name) => join(RES, `mipmap-${name}`, 'ic_launcher_foreground.png')),
  join(RES, 'drawable-v24', 'ic_launcher_foreground.xml'),
  join(RES, 'drawable', 'ic_launcher_background.xml'),
];
let removed = 0;
for (const path of old) {
  if (existsSync(path)) { rmSync(path); removed++; }
}

// A file that is not a valid PNG would break the Android build much later, so check now.
for (const path of written.filter((p) => p.endsWith('.png'))) {
  const file = readFileSync(join(ROOT, path));
  if (file.readUInt32BE(0) !== 0x89504e47) throw new Error(`not a PNG: ${path}`);
}

console.log(`app art: wrote ${written.length} files, removed ${removed} old ones`);
for (const path of written) console.log(`  ${path}`);
