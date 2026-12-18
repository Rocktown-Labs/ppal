import { describe, expect, test } from "bun:test";

import {
  NOT_A_SPORTSBOOK_DISCLAIMER,
  RESPONSIBLE_GAMING_LINE,
  RESPONSIBLE_GAMING_PHONE,
} from "./compliance";

describe("compliance copy", () => {
  test("states that ParlayPal is not a sportsbook and lists 1-800-GAMBLER", () => {
    expect(NOT_A_SPORTSBOOK_DISCLAIMER).toBe(
      "Not a sportsbook — tracking companion only, no wagers or stakes stored."
    );
    expect(RESPONSIBLE_GAMING_LINE).toContain("1-800-GAMBLER");
    expect(RESPONSIBLE_GAMING_PHONE).toBe("1-800-426-2537");
  });
});
