import { describe, expect, test } from "bun:test";

import { publicProfileSchema } from "@ppal/contracts/community";

import { toPublicProfile } from "../src/lib/public-profile";

describe("public scorecard responses", () => {
  test("returns verified outcomes and drops stakes, payouts, and slip images", () => {
    const parsed = publicProfileSchema.parse({
      avatarUrl: "https://cdn.example/avatar.jpg",
      bio: "Props only",
      followerCount: 4,
      losses: 3,
      name: "Ada Lovelace",
      objectKey: "uploads/slip.png",
      originalStake: 50,
      payout: 240,
      slipImageUrl: "https://cdn.example/slip.png",
      uploadId: "upload-1",
      username: "ada",
      wins: 9,
    });
    expect(parsed).toEqual({
      avatarUrl: "https://cdn.example/avatar.jpg",
      bio: "Props only",
      followerCount: 4,
      losses: 3,
      name: "Ada Lovelace",
      username: "ada",
      wins: 9,
    });
    expect(JSON.stringify(parsed)).not.toMatch(
      /objectKey|originalStake|payout|slipImageUrl|uploadId|\$/u
    );
  });

  test("the profile mapper only forwards public fields", () => {
    const profile = toPublicProfile({
      bio: null,
      followers: 1,
      image: null,
      losses: 2,
      name: "Grace",
      username: "grace",
      wins: 5,
    });
    expect(Object.keys(profile).toSorted()).toEqual(
      [
        "avatarUrl",
        "bio",
        "followerCount",
        "losses",
        "name",
        "username",
        "wins",
      ].toSorted()
    );
    expect(profile.avatarUrl).toBeNull();
  });
});
