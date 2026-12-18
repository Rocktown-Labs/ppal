import { publicProfileSchema } from "@ppal/contracts/community";
import { createFileRoute } from "@tanstack/react-router";

import { API_BASE_URL } from "@/lib/api";
import {
  renderScorecardPng,
  scorecardFromPublicProfile,
} from "@/lib/scorecard-og";

const USERNAME = /^[a-z0-9_]{3,30}$/iu;

const pngBody = (png: Uint8Array): ArrayBuffer => {
  const copy = new ArrayBuffer(png.byteLength);
  new Uint8Array(copy).set(png);
  return copy;
};

const pngResponse = (png: Uint8Array, status = 200): Response =>
  new Response(pngBody(png), {
    headers: {
      "cache-control":
        status === 200 ? "public, max-age=300" : "public, max-age=60",
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
    },
    status,
  });

export const Route = createFileRoute("/og/u/$username")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const username = params.username.replace(/\.png$/iu, "");
        if (!USERNAME.test(username)) {
          return new Response("Not found", { status: 404 });
        }
        try {
          const response = await fetch(
            `${API_BASE_URL}/api/v1/profiles/${encodeURIComponent(username)}`,
            { headers: { accept: "application/json" } }
          );
          if (!response.ok) {
            return new Response("Not found", { status: 404 });
          }
          const body = (await response.json()) as { profile?: unknown };
          const parsed = publicProfileSchema.safeParse(body.profile);
          if (!parsed.success) {
            return new Response("Not found", { status: 404 });
          }
          const png = await renderScorecardPng(
            scorecardFromPublicProfile(parsed.data)
          );
          return pngResponse(png);
        } catch {
          return new Response("Scorecard preview unavailable", { status: 502 });
        }
      },
    },
  },
});
