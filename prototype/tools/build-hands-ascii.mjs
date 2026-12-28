import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [, , sourcePath, outputPath, previewPath] = process.argv;
if (!sourcePath || !outputPath) {
  console.error('usage: node build-hands-ascii.mjs <creation-of-adam.jpg> <output.json> [mask-preview.bmp]');
  process.exit(1);
}

const CROP = { x: 640, y: 540, width: 1260, height: 360 };
const COLS = 200;
const RAMP = ' .:-=+*#%@';
const SPLIT_X = 694;
const MIN_COVERAGE = 0.34;
const LEFT_TIP = { x: 690, y: 192 };
const RIGHT_TIP = { x: 700, y: 181 };

const LEFT_POLYGON = [
  [0, 196], [70, 194], [150, 198], [230, 204], [330, 160], [420, 124], [470, 98], [520, 98], [580, 112],
  [640, 138], [694, 168], [694, 232], [610, 232], [560, 212], [500, 192], [455, 198], [410, 222], [350, 266], [300, 294],
  [180, 308], [0, 338]
];
const RIGHT_POLYGON = [
  [694, 160], [760, 160], [850, 132], [900, 112], [990, 84], [1090, 76], [1170, 50], [1260, 4], [1260, 150],
  [1180, 190], [1090, 216], [1005, 214], [930, 222], [895, 262], [860, 290], [770, 290], [745, 240], [694, 204]
];

function readBitmap(file) {
  const bytes = fs.readFileSync(file);
  const offset = bytes.readUInt32LE(10);
  const width = bytes.readInt32LE(18);
  const heightRaw = bytes.readInt32LE(22);
  const bitsPerPixel = bytes.readUInt16LE(28);
  const height = Math.abs(heightRaw);
  const bottomUp = heightRaw > 0;
  const stride = Math.floor((width * bitsPerPixel + 31) / 32) * 4;
  const channels = bitsPerPixel / 8;
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const row = bottomUp ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const source = offset + row * stride + x * channels;
      const target = (y * width + x) * 3;
      rgb[target] = bytes[source + 2];
      rgb[target + 1] = bytes[source + 1];
      rgb[target + 2] = bytes[source];
    }
  }
  return { width, height, rgb };
}

function writeMaskPreview(file, width, height, mask, luminance) {
  const stride = Math.floor((width * 24 + 31) / 32) * 4;
  const header = Buffer.alloc(54);
  header.write('BM', 0);
  header.writeUInt32LE(54 + stride * height, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(width, 18);
  header.writeInt32LE(-height, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  const body = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = mask[y * width + x] ? Math.round(luminance[y * width + x]) : 24;
      const target = y * stride + x * 3;
      body[target] = value;
      body[target + 1] = value;
      body[target + 2] = value;
    }
  }
  fs.writeFileSync(file, Buffer.concat([header, body]));
}

function insidePolygon(x, y, polygon) {
  let inside = false;
  for (let current = 0, previous = polygon.length - 1; current < polygon.length; previous = current++) {
    const [xc, yc] = polygon[current];
    const [xp, yp] = polygon[previous];
    if (yc > y !== yp > y && x < ((xp - xc) * (y - yc)) / (yp - yc) + xc) inside = !inside;
  }
  return inside;
}

function morph(mask, width, height, radius, grow) {
  const result = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hit = grow ? 0 : 1;
      for (let dy = -radius; dy <= radius && hit === (grow ? 0 : 1); dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          const value = nx < 0 || ny < 0 || nx >= width || ny >= height ? (grow ? 0 : 1) : mask[ny * width + nx];
          if (grow ? value : !value) {
            hit = grow ? 1 : 0;
            break;
          }
        }
      }
      result[y * width + x] = hit;
    }
  }
  return result;
}

const workDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'hands-ascii-'));
const cropJpeg = path.join(workDirectory, 'crop.jpg');
const cropBitmap = path.join(workDirectory, 'crop.bmp');
execFileSync('sips', ['--cropOffset', String(CROP.y), String(CROP.x), '--cropToHeightWidth', String(CROP.height), String(CROP.width), sourcePath, '--out', cropJpeg], { stdio: 'ignore' });
execFileSync('sips', ['-s', 'format', 'bmp', cropJpeg, '--out', cropBitmap], { stdio: 'ignore' });

const { width, height, rgb } = readBitmap(cropBitmap);
const luminance = new Float32Array(width * height);
let mask = new Uint8Array(width * height);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const index = y * width + x;
    const r = rgb[index * 3];
    const g = rgb[index * 3 + 1];
    const b = rgb[index * 3 + 2];
    luminance[index] = 0.299 * r + 0.587 * g + 0.114 * b;
    const skin = r > g && g > b && r - b >= 40 && r - g >= 13;
    const region = x < SPLIT_X ? insidePolygon(x, y, LEFT_POLYGON) : insidePolygon(x, y, RIGHT_POLYGON);
    mask[index] = skin && region ? 1 : 0;
  }
}
mask = morph(morph(mask, width, height, 2, true), width, height, 2, false);
mask = morph(morph(mask, width, height, 1, false), width, height, 1, true);

if (previewPath) writeMaskPreview(previewPath, width, height, mask, luminance);

const cell = width / COLS;
const rows = Math.ceil(height / cell);
const cellCoverage = new Float32Array(COLS * rows);
const cellLuminance = new Float32Array(COLS * rows);
const maskedValues = [];
for (let row = 0; row < rows; row++) {
  for (let col = 0; col < COLS; col++) {
    const x0 = Math.floor(col * cell);
    const x1 = Math.min(width, Math.floor((col + 1) * cell));
    const y0 = Math.floor(row * cell);
    const y1 = Math.min(height, Math.floor((row + 1) * cell));
    let covered = 0;
    let total = 0;
    let sum = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        total++;
        const index = y * width + x;
        if (mask[index]) {
          covered++;
          sum += luminance[index];
        }
      }
    }
    const index = row * COLS + col;
    cellCoverage[index] = total ? covered / total : 0;
    if (covered) {
      cellLuminance[index] = sum / covered;
      if (cellCoverage[index] >= MIN_COVERAGE) maskedValues.push(cellLuminance[index]);
    }
  }
}

maskedValues.sort((a, b) => a - b);
const low = maskedValues[Math.floor(maskedValues.length * 0.04)];
const high = maskedValues[Math.floor(maskedValues.length * 0.985)];
const CONTRAST_GAMMA = 1.15;

function glyphAt(col, row) {
  const index = row * COLS + col;
  if (cellCoverage[index] < MIN_COVERAGE) return ' ';
  const normalized = Math.min(1, Math.max(0, (cellLuminance[index] - low) / (high - low)));
  const shaped = Math.pow(normalized, CONTRAST_GAMMA);
  const edgeBias = cellCoverage[index] < 0.7 ? 0.65 : 1;
  const level = 1 + Math.round(shaped * edgeBias * (RAMP.length - 2));
  return RAMP[Math.min(RAMP.length - 1, level)];
}

const splitColumn = Math.round(SPLIT_X / cell);
const leftRows = [];
const rightRows = [];
for (let row = 0; row < rows; row++) {
  let leftLine = '';
  let rightLine = '';
  for (let col = 0; col < COLS; col++) {
    const glyph = glyphAt(col, row);
    if (col < splitColumn) leftLine += glyph;
    else rightLine += glyph;
  }
  leftRows.push(leftLine.replace(/\s+$/, '').padEnd(splitColumn, ' '));
  rightRows.push(rightLine.padEnd(COLS - splitColumn, ' '));
}

const output = {
  columns: COLS,
  rows,
  ramp: RAMP,
  split_column: splitColumn,
  left_tip: { col: Number((LEFT_TIP.x / cell).toFixed(2)), row: Number((LEFT_TIP.y / cell).toFixed(2)) },
  right_tip: { col: Number((RIGHT_TIP.x / cell).toFixed(2)), row: Number((RIGHT_TIP.y / cell).toFixed(2)) },
  left: leftRows,
  right: rightRows
};
fs.writeFileSync(outputPath, `${JSON.stringify(output)}\n`);
fs.rmSync(workDirectory, { recursive: true, force: true });
console.log(`wrote ${outputPath}: ${COLS}x${rows}, split ${splitColumn}, ${fs.statSync(outputPath).size} bytes`);
console.log([...leftRows.map((line, i) => line + '|' + rightRows[i])].join('\n'));
