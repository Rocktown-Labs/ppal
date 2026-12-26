import type { PublicProfileContract } from "@ppal/contracts/community";
import { publicProfileSchema } from "@ppal/contracts/community";

/** Drop anything the public profile API is not allowed to show, including stakes and slip URLs. */
export const readPublicProfile = (
  payload: unknown
): PublicProfileContract | null => {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("profile" in payload)
  ) {
    return null;
  }
  const parsed = publicProfileSchema.safeParse(payload.profile);
  return parsed.success ? parsed.data : null;
};
