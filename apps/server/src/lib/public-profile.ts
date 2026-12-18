import { publicProfileSchema } from "@ppal/contracts/community";
import type { PublicProfileContract } from "@ppal/contracts/community";

export interface PublicProfileRow {
  bio: string | null;
  followers: number;
  image: string | null;
  losses: number;
  name: string;
  username: string;
  wins: number;
}

const sensitiveFragments = [
  "objectkey",
  "payout",
  "slip",
  "stake",
  "upload",
  "wager",
];

/**
 * Public scorecards expose verified wins and losses only. Slip images, dollar
 * stakes, and upload keys are not fields on this object, and zod drops any
 * extra properties before the response is sent.
 */
export const toPublicProfile = (
  row: PublicProfileRow
): PublicProfileContract => {
  const profile = publicProfileSchema.parse({
    avatarUrl: row.image,
    bio: row.bio,
    followerCount: row.followers,
    losses: row.losses,
    name: row.name,
    username: row.username,
    wins: row.wins,
  });
  for (const key of Object.keys(profile)) {
    const normalized = key.toLowerCase().replaceAll("_", "");
    if (sensitiveFragments.some((fragment) => normalized.includes(fragment))) {
      throw new Error(`Public profile included ${key}`);
    }
  }
  return profile;
};
