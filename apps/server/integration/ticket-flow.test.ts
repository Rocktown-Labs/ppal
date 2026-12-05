/* oxlint-disable no-await-in-loop, require-await, no-await-expression-member, sort-keys -- Ordered lifecycle assertions and promise-based provider/binding fixtures. */
import { expect, mock, test } from "bun:test";

import type { Auth } from "@ppal/auth";
import { ticketContractSchema } from "@ppal/contracts/tickets";
import { extractionResultSchema } from "@ppal/contracts/uploads";
import { createSqlDatabase, runWithRequestDb } from "@ppal/db";
import { Hono } from "hono";

import { processExtractionMessage } from "../src/services/extraction";
import {
  enqueueDueSportsEvents,
  processSportsMessage,
} from "../src/services/sports";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (
  !databaseUrl ||
  !["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)
) {
  throw new Error(
    "Set TEST_DATABASE_URL to a migrated, isolated local Postgres database for fixture integration tests."
  );
}
const db = createSqlDatabase(databaseUrl);
const user = {
  email: `fixture-${crypto.randomUUID()}@example.test`,
  id: crypto.randomUUID(),
  name: "Fixture Bettor",
};
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const objects = new Map<string, ArrayBuffer>();
const extractionMessages: unknown[] = [];
const sportsMessages: unknown[] = [];
let authenticated = true;
let final = false;
let failLineups = false;
let nextExtraction = extractionResultSchema.parse({
  legs: [
    {
      description: "Boston Celtics moneyline",
      eventHint: "Boston Celtics vs Indiana Pacers",
      league: "NBA",
      market: "team_moneyline",
      operator: "moneyline",
      sport: "basketball",
      subjectName: "Boston Celtics",
      subjectType: "team",
    },
  ],
});
const workerEnv = {
  AI: {
    run: async (model: string) =>
      model.includes("clef")
        ? {
            answers: {
              is_betting_slip: { noul: 1 },
              is_legible: { noul: 1 },
              shows_settled_result: { noul: 0 },
            },
          }
        : { response: JSON.stringify(nextExtraction) },
  },
  ANALYTICS: { writeDataPoint: () => {} },
  EXTRACTION_QUEUE: {
    send: async (body: unknown) => {
      extractionMessages.push(body);
    },
  },
  HYPERDRIVE: { connectionString: databaseUrl },
  NOTIFICATION_QUEUE: { sendBatch: async () => {} },
  R2_UPLOADS: {
    get: async (key: string) =>
      objects.has(key) ? { arrayBuffer: async () => objects.get(key) } : null,
    put: async (
      key: string,
      body: ReadableStream,
      options: { sha256: ArrayBuffer }
    ) => {
      const bytes = await new Response(body).arrayBuffer();
      expect(await crypto.subtle.digest("SHA-256", bytes)).toEqual(
        options.sha256
      );
      objects.set(key, bytes);
    },
  },
  SPORTRADAR_PRODUCT_BUDGET: {
    get: () => ({
      acquire: async () => ({ granted: true, remaining: 99, retryAfterMs: 0 }),
      syncQuota: async () => {},
    }),
    idFromName: (name: string) => name,
  },
  SPORTSAPI_PRO_API_KEY: "fixture-key-never-sent-upstream",
  SPORTS_QUEUE: {
    sendBatch: async (messages: { body: unknown }[]) => {
      sportsMessages.push(...messages.map((message) => message.body));
    },
  },
} as unknown as Env;
mock.module("@ppal/env/server", () => ({ env: workerEnv }));
const { createTicketRoutes } = await import("../src/routes/tickets");
const { createUploadRoutes } = await import("../src/routes/uploads");
const { createCommunityRoutes } = await import("../src/routes/community");
const auth = {
  api: { getSession: async () => (authenticated ? { user } : null) },
} as unknown as Auth;
const app = new Hono()
  .use("*", async (_c, next) => {
    await runWithRequestDb(databaseUrl, next);
  })
  .route("/api/v1/uploads", createUploadRoutes(auth))
  .route("/api/v1/tickets", createTicketRoutes(auth))
  .route("/api/v1", createCommunityRoutes(auth));
const request = (path: string, method = "GET", body?: unknown) =>
  app.request(path, {
    headers: { "content-type": "application/json", cookie: "fixture-session" },
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ticket = async (id: string) => {
  const response = await request(`/api/v1/tickets/${id}`);
  expect(response.status).toBe(200);
  return ticketContractSchema.parse((await response.json()).ticket);
};

test("real Postgres upload → extraction → review → shared tracking → settlement using provider/AI fixtures", async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    expect(url.origin).toBe("https://api.sportsapipro.com");
    calls.push(url.pathname);
    if (url.pathname.endsWith("/today")) {
      return Response.json({
        page: 1,
        totalPages: 2,
        events: [
          {
            id: 501,
            homeTeam: "Boston Celtics",
            homeTeamId: 101,
            awayTeam: "Indiana Pacers",
            awayTeamId: 102,
            tournament: "NBA",
            tournamentId: 1,
            startTimestamp: Math.floor(Date.now() / 1000) - 60,
            status: "inprogress",
          },
        ],
      });
    }
    if (url.pathname.endsWith("/lineups")) {
      if (failLineups) {
        return new Response("Not published", { status: 404 });
      }
      return Response.json({
        data: {
          home: {
            players: [
              {
                player: { id: 12_345, name: "Jayson Tatum" },
                ...(final ? { statistics: { points: 28 } } : {}),
              },
            ],
          },
        },
        success: true,
      });
    }
    if (url.pathname.endsWith("/match/501")) {
      return Response.json({
        data: {
          event: {
            status: { type: final ? "finished" : "inprogress" },
            homeScore: { current: final ? 110 : 50 },
            awayScore: { current: final ? 100 : 45 },
          },
        },
      });
    }
    throw new Error(`Unexpected fixture endpoint ${url.pathname}`);
  }) as typeof fetch;
  try {
    await db
      .prepare('INSERT INTO "user" (id, email, name) VALUES (?, ?, ?)')
      .bind(user.id, user.email, user.name)
      .run();
    const profileResponse = await request("/api/v1/me", "PATCH", {
      username: `fixture_${user.id.slice(0, 8)}`,
      isPublic: false,
    });
    expect(profileResponse.status).toBe(200);
    const upload = async (key: string) => {
      const bytes = new Uint8Array([...png, ...new TextEncoder().encode(key)]);
      const sha256 = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (b) => b.toString(16).padStart(2, "0")
      ).join("");
      const payload = {
        idempotencyKey: key,
        ingestionMode: "live",
        mimeType: "image/png",
        originalFilename: "fixture.png",
        sha256,
        size: bytes.length,
      };
      authenticated = false;
      expect(
        (await request("/api/v1/uploads/intents", "POST", payload)).status
      ).toBe(401);
      authenticated = true;
      const intent = await request("/api/v1/uploads/intents", "POST", payload);
      expect(intent.status).toBe(201);
      const result = await intent.json();
      const repeat = await request("/api/v1/uploads/intents", "POST", {
        ...payload,
        idempotencyKey: `${key}-another-device`,
      });
      expect((await repeat.json()).upload.id).toBe(result.upload.id);
      expect(
        (
          await app.request(result.uploadUrl, {
            body: new Uint8Array(bytes.length),
            headers: {
              "content-length": String(bytes.length),
              "content-type": "image/png",
            },
            method: "PUT",
          })
        ).status
      ).toBe(400);
      expect(
        (
          await app.request(result.uploadUrl, {
            body: bytes,
            headers: {
              "content-length": String(bytes.length),
              "content-type": "image/png",
            },
            method: "PUT",
          })
        ).status
      ).toBe(202);
      await processExtractionMessage(extractionMessages.shift(), workerEnv);
      const state = await request(`/api/v1/uploads/${result.upload.id}`);
      const { upload: uploaded } = await state.json();
      expect(uploaded.status).toBe("extracted");
      expect(uploaded.ticketId).toBeString();
      return await ticket(uploaded.ticketId);
    };
    const team = await upload(`fixture-team-${crypto.randomUUID()}`);
    expect(team.legs[0]?.resolverStatus).toBe("resolved");
    expect(
      (await request(`/api/v1/tickets/${team.id}/confirm`, "POST")).status
    ).toBe(200);

    nextExtraction = extractionResultSchema.parse({
      legs: [
        {
          description: "Jayson Tatum over 26.5 points",
          eventHint: "Boston Celtics vs Indiana Pacers",
          league: "NBA",
          market: "player_points",
          operator: "over",
          sport: "basketball",
          subjectName: "Jayson Tatum",
          subjectType: "player",
          targetValue: 26.5,
        },
      ],
    });
    failLineups = true;
    const player = await upload(`fixture-player-${crypto.randomUUID()}`);
    expect(player.legs[0]?.resolverStatus).toBe("not_found");
    expect(
      (await request(`/api/v1/tickets/${player.id}/confirm`, "POST")).status
    ).toBe(409);
    failLineups = false;
    await db
      .prepare(
        "UPDATE sports_events SET lineups_synced_at = NULL WHERE provider_event_id = ?"
      )
      .bind("501")
      .run();
    const resolved = await request(
      `/api/v1/tickets/${player.id}/resolve`,
      "POST"
    );
    expect(resolved.status).toBe(200);
    const matched = await ticket(player.id);
    expect(matched.legs[0]?.resolverStatus).toBe("resolved");
    expect(matched.legs[0]?.participantId).toBe(
      "participant:sportsapipro:12345"
    );
    const review = {
      legs: matched.legs.map((leg) => ({
        ...leg,
        displayDescription: leg.rawDescription,
      })),
      notificationIntervalMinutes: 15,
    };
    expect(
      (await request(`/api/v1/tickets/${player.id}/review`, "PATCH", review))
        .status
    ).toBe(200);
    await db
      .prepare(
        `INSERT INTO sports_events (id, league_id, provider, provider_event_id, starts_at) VALUES (?, ?, ?, ?, ?)`
      )
      .bind(
        "fixture:unrelated",
        "league:nba",
        "sportsapipro",
        "502",
        Date.now()
      )
      .run();
    const wrong = {
      ...review,
      legs: review.legs.map((leg) => ({
        ...leg,
        sportsEventId: "fixture:unrelated",
      })),
    };
    expect(
      (await request(`/api/v1/tickets/${player.id}/review`, "PATCH", wrong))
        .status
    ).toBe(400);
    expect(
      (await request(`/api/v1/tickets/${player.id}/confirm`, "POST")).status
    ).toBe(200);
    const listed = await request("/api/v1/tickets");
    expect(
      (await listed.json()).tickets
        .map((item: { id: string }) => item.id)
        .toSorted()
    ).toEqual([team.id, player.id].toSorted());

    final = true;
    await enqueueDueSportsEvents(workerEnv);
    // Both tickets share one provider poll.
    expect(sportsMessages.length).toBe(1);
    failLineups = true;
    await expect(
      processSportsMessage(sportsMessages.shift(), workerEnv)
    ).rejects.toThrow("Final provider payload is missing");
    const waiting = await db
      .prepare(
        "SELECT next_poll_at FROM sports_events WHERE provider_event_id = ?"
      )
      .bind("501")
      .first<{ next_poll_at: number | null }>();
    expect(waiting?.next_poll_at).toBeNumber();
    failLineups = false;
    await db
      .prepare(
        "UPDATE sports_events SET next_poll_at = ? WHERE provider_event_id = ?"
      )
      .bind(Date.now() - 1, "501")
      .run();
    await enqueueDueSportsEvents(workerEnv);
    expect(sportsMessages.length).toBe(1);
    await processSportsMessage(sportsMessages.shift(), workerEnv);
    expect((await ticket(team.id)).status).toBe("won");
    const settled = await ticket(player.id);
    expect(settled.status).toBe("won");
    expect(settled.legs[0]?.currentValue).toBe(28);
    expect(calls.filter((path) => path.endsWith("/today"))).toHaveLength(2);
    expect(calls.filter((path) => path.endsWith("/match/501"))).toHaveLength(2);
    expect(
      (await request(`/api/v1/tickets/${player.id}/resolve`, "POST")).status
    ).toBe(409);
  } finally {
    globalThis.fetch = originalFetch;
    await db.prepare('DELETE FROM "user" WHERE id = ?').bind(user.id).run();
    await db
      .prepare("DELETE FROM sports_events WHERE provider_event_id IN (?, ?)")
      .bind("501", "502")
      .run();
    await db
      .prepare("DELETE FROM provider_schedule_syncs WHERE provider = ?")
      .bind("sportsapipro")
      .run();
  }
}, 30_000);
