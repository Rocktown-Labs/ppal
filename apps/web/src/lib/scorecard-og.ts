/* oxlint-disable no-bitwise -- PNG CRC32 and the bitmap font pack five-pixel rows into bits. */
/**
 * Dynamic public scorecard previews. The card is built only from verified
 * win/loss counts — never slip images, stakes, or payouts.
 */

export const SCORECARD_OG_WIDTH = 1200;
export const SCORECARD_OG_HEIGHT = 630;

export interface ScorecardCard {
  losses: number;
  name: string;
  username: string;
  wins: number;
}

export const scorecardFromPublicProfile = (
  profile: {
    losses: number;
    name: string;
    username: string;
    wins: number;
  } & Record<string, unknown>
): ScorecardCard => ({
  losses: profile.losses,
  name: profile.name,
  username: profile.username,
  wins: profile.wins,
});

export const scorecardWinRateLabel = (card: ScorecardCard): string => {
  const settled = card.wins + card.losses;
  if (settled === 0) {
    return "NEW";
  }
  return `${((card.wins / settled) * 100).toFixed(1)}%`;
};

export const scorecardShareText = (card: ScorecardCard, url: string): string =>
  `${card.name}'s ParlayPal scorecard: ${scorecardWinRateLabel(card)} verified win rate (${card.wins}-${card.losses}). ${url}`;

export const scorecardOgPath = (username: string): string =>
  `/og/u/${encodeURIComponent(username)}`;

const GLYPHS: Record<string, readonly number[]> = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  "%": [25, 16, 8, 4, 2, 1, 19],
  "-": [0, 0, 0, 31, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 12, 12],
  "/": [1, 2, 4, 8, 16, 0, 0],
  "0": [14, 17, 19, 21, 25, 17, 14],
  "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 6, 8, 16, 31],
  "3": [30, 1, 1, 14, 1, 1, 30],
  "4": [2, 6, 10, 18, 31, 2, 2],
  "5": [31, 16, 30, 1, 1, 17, 14],
  "6": [6, 8, 16, 30, 17, 17, 14],
  "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14],
  "9": [14, 17, 17, 15, 1, 2, 12],
  "@": [14, 17, 23, 21, 23, 16, 14],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 14],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
};

interface Rgb {
  b: number;
  g: number;
  r: number;
}

const INK: Rgb = { b: 250, g: 250, r: 250 };
const MUTED: Rgb = { b: 161, g: 161, r: 161 };
const EMERALD: Rgb = { b: 129, g: 185, r: 16 };
const BACKGROUND: Rgb = { b: 11, g: 9, r: 9 };

const setPixel = (
  pixels: Uint8Array,
  x: number,
  y: number,
  color: Rgb
): void => {
  if (x < 0 || y < 0 || x >= SCORECARD_OG_WIDTH || y >= SCORECARD_OG_HEIGHT) {
    return;
  }
  const offset = (y * SCORECARD_OG_WIDTH + x) * 4;
  pixels[offset] = color.r;
  pixels[offset + 1] = color.g;
  pixels[offset + 2] = color.b;
  pixels[offset + 3] = 255;
};

const fillRect = (
  pixels: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
  color: Rgb
): void => {
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      setPixel(pixels, x + column, y + row, color);
    }
  }
};

const glyphFor = (character: string): readonly number[] =>
  GLYPHS[character] ?? GLYPHS[" "] ?? [0, 0, 0, 0, 0, 0, 0];

const drawText = (
  pixels: Uint8Array,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: Rgb
): void => {
  let cursor = x;
  for (const character of text.toUpperCase()) {
    const rows = glyphFor(character);
    for (let row = 0; row < rows.length; row += 1) {
      const bits = rows[row] ?? 0;
      for (let column = 0; column < 5; column += 1) {
        if ((bits & (1 << (4 - column))) === 0) {
          continue;
        }
        fillRect(
          pixels,
          cursor + column * scale,
          y + row * scale,
          scale,
          scale,
          color
        );
      }
    }
    cursor += 6 * scale;
  }
};

const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, Math.max(0, max - 3))}...` : value;

const crcTable = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc & 1) === 1 ? 0xed_b8_83_20 ^ (crc >>> 1) : crc >>> 1;
  }
  crcTable[index] = crc;
}

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xff_ff_ff_ff;
  for (const byte of bytes) {
    const tableEntry = crcTable[(crc ^ byte) & 0xff] ?? 0;
    crc = tableEntry ^ (crc >>> 8);
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
};

const pngChunk = (type: string, data: Uint8Array): Uint8Array => {
  const typeBytes = new TextEncoder().encode(type);
  const body = new Uint8Array(typeBytes.length + data.length);
  body.set(typeBytes, 0);
  body.set(data, typeBytes.length);
  const chunk = new Uint8Array(8 + body.length);
  const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  view.setUint32(0, data.length);
  chunk.set(body, 4);
  view.setUint32(4 + body.length, crc32(body));
  return chunk;
};

const concatBytes = (parts: readonly Uint8Array[]): Uint8Array => {
  const length = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
};

export const renderScorecardPng = async (
  card: ScorecardCard
): Promise<Uint8Array> => {
  const pixels = new Uint8Array(SCORECARD_OG_WIDTH * SCORECARD_OG_HEIGHT * 4);
  fillRect(pixels, 0, 0, SCORECARD_OG_WIDTH, SCORECARD_OG_HEIGHT, BACKGROUND);
  fillRect(pixels, 0, 0, 18, SCORECARD_OG_HEIGHT, EMERALD);
  drawText(pixels, "PARLAYPAL", 72, 64, 5, EMERALD);
  drawText(pixels, truncate(card.name, 22), 72, 150, 8, INK);
  drawText(pixels, `@${truncate(card.username, 24)}`, 72, 230, 4, MUTED);
  drawText(pixels, scorecardWinRateLabel(card), 72, 310, 12, EMERALD);
  drawText(pixels, "VERIFIED WIN RATE", 72, 420, 4, MUTED);
  drawText(
    pixels,
    `${card.wins} WINS    ${card.losses} LOSSES`,
    72,
    470,
    5,
    INK
  );
  drawText(
    pixels,
    "TRACKING COMPANION  ·  NO WAGERS OR STAKES STORED",
    72,
    560,
    3,
    MUTED
  );

  const stride = SCORECARD_OG_WIDTH * 4;
  const raw = new Uint8Array(SCORECARD_OG_HEIGHT * (1 + stride));
  for (let row = 0; row < SCORECARD_OG_HEIGHT; row += 1) {
    const start = row * (1 + stride);
    raw[start] = 0;
    raw.set(pixels.subarray(row * stride, (row + 1) * stride), start + 1);
  }
  const compressed = new Uint8Array(
    await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))
    ).arrayBuffer()
  );
  const header = new Uint8Array(13);
  const headerView = new DataView(
    header.buffer,
    header.byteOffset,
    header.byteLength
  );
  headerView.setUint32(0, SCORECARD_OG_WIDTH);
  headerView.setUint32(4, SCORECARD_OG_HEIGHT);
  header[8] = 8;
  header[9] = 6;
  return concatBytes([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", new Uint8Array()),
  ]);
};
