import { describe, expect, test } from "bun:test";

import { readPublicProfile } from "./public-scorecard";

describe("public scorecard page payload", () => {
  test("does not keep stakes or slip images from an API payload", () => {
    const profile = readPublicProfile({
      profile: {
        avatarUrl: null,
        bio: "Props",
        followerCount: 3,
        losses: 4,
        name: "Ada Lovelace",
        originalStake: 125,
        slipImageUrl: "https://cdn.example/private-slip.png",
        username: "ada",
        wins: 12,
      },
    });
    expect(profile).toEqual({
      avatarUrl: null,
      bio: "Props",
      followerCount: 3,
      losses: 4,
      name: "Ada Lovelace",
      username: "ada",
      wins: 12,
    });
    expect(JSON.stringify(profile)).not.toMatch(
      /originalStake|private-slip|125/u
    );
  });
});
