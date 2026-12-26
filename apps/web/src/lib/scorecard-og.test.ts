import { describe, expect, test } from "bun:test";

import {
  renderScorecardPng,
  SCORECARD_OG_HEIGHT,
  SCORECARD_OG_WIDTH,
  scorecardFromPublicProfile,
  scorecardOgPath,
  scorecardShareText,
  scorecardWinRateLabel,
} from "./scorecard-og";

const pngChunk = (png: Uint8Array, type: string): Uint8Array => {
  let offset = 8;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  while (offset + 8 <= png.length) {
    const length = view.getUint32(offset);
    const name = String.fromCodePoint(
      png[offset + 4] ?? 0,
      png[offset + 5] ?? 0,
      png[offset + 6] ?? 0,
      png[offset + 7] ?? 0
    );
    const data = png.slice(offset + 8, offset + 8 + length);
    if (name === type) {
      return data;
    }
    offset += 12 + length;
  }
  throw new Error(`Missing ${type} chunk`);
};

describe("shareable scorecard previews", () => {
  test("share text and the card use win rate only", () => {
    const card = scorecardFromPublicProfile({
      losses: 4,
      name: "Ada",
      originalStake: 125,
      slipImageUrl: "https://cdn.example/private-slip.png",
      username: "ada",
      wins: 12,
    });
    expect(card).toEqual({
      losses: 4,
      name: "Ada",
      username: "ada",
      wins: 12,
    });
    expect(scorecardWinRateLabel(card)).toBe("75.0%");
    const text = scorecardShareText(card, "https://myparlaypal.com/u/ada");
    expect(text).toContain("75.0% verified win rate (12-4)");
    expect(text).toContain("https://myparlaypal.com/u/ada");
    expect(text).not.toMatch(/\$|stake|slip|upload/iu);
    expect(scorecardOgPath("ada")).toBe("/og/u/ada");
  });

  test("renders a 1200x630 PNG without embedding a slip", async () => {
    const png = await renderScorecardPng({
      losses: 4,
      name: "Ada",
      username: "ada",
      wins: 12,
    });
    const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
    for (const [index, byte] of pngSignature.entries()) {
      expect(png[index]).toBe(byte);
    }
    const header = pngChunk(png, "IHDR");
    const view = new DataView(
      header.buffer,
      header.byteOffset,
      header.byteLength
    );
    expect(view.getUint32(0)).toBe(SCORECARD_OG_WIDTH);
    expect(view.getUint32(4)).toBe(SCORECARD_OG_HEIGHT);
    const idat = pngChunk(png, "IDAT");
    const idatCopy = new ArrayBuffer(idat.byteLength);
    new Uint8Array(idatCopy).set(idat);
    const inflated = new Uint8Array(
      await new Response(
        new Blob([idatCopy])
          .stream()
          .pipeThrough(new DecompressionStream("deflate"))
      ).arrayBuffer()
    );
    expect(inflated[0]).toBe(0);
    expect([inflated[1], inflated[2], inflated[3]]).toEqual([16, 185, 129]);
    expect(new TextDecoder("latin1").decode(png)).not.toContain("private-slip");
  });
});
