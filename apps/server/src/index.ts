import { createAuth } from "@ppal/auth";
import { recoverStripeWebhookReceipts } from "@ppal/auth/stripe-receipt";
import { runWithRequestDb } from "@ppal/db";
import { env } from "@ppal/env/server";
import { initLogger } from "evlog";
import { createAuthMiddleware } from "evlog/better-auth";
import type { BetterAuthInstance } from "evlog/better-auth";
import { evlog } from "evlog/hono";
import type { EvlogVariables } from "evlog/hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";

import { getDb } from "./lib/database";
import { getRateLimitKey } from "./lib/rate-limit";
import { createAdminBillingRoutes } from "./routes/admin-billing";
import { createAnalyticsRoutes } from "./routes/analytics";
import { createBillingRoutes } from "./routes/billing";
import { createCatalogRoutes } from "./routes/catalog";
import { createCommunityRoutes } from "./routes/community";
import { createHistoricalImportRoutes } from "./routes/historical-imports";
import { createNotificationRoutes } from "./routes/notifications";
import { createOperationRoutes } from "./routes/operations";
import { createReferralRoutes } from "./routes/referrals";
import { createTicketRoutes } from "./routes/tickets";
import { createUploadRoutes } from "./routes/uploads";
import {
  markExtractionTerminalFailure,
  processExtractionMessage,
} from "./services/extraction";
import {
  processExpoPushReceipts,
  processNotificationMessage,
} from "./services/notifications";
import { recordOperationFailure } from "./services/operations";
import { synchronizeSportsCatalog } from "./services/schedules";
import {
  enqueueDueSportsEvents,
  processSportsMessage,
} from "./services/sports";

export { CommunityChannelRoom } from "./durable-objects/community-channel-room";
export { SportradarProductBudget } from "./durable-objects/sportradar-product-budget";

initLogger({ env: { service: "ppal-api" } });

const SERVER_BUILD = env.SERVER_BUILD ?? "local";
const auth = createAuth();
const app = new Hono<EvlogVariables>();

app.use(evlog());
app.use("*", (c, next) =>
  runWithRequestDb(
    env,
    () => next(),
    (cleanup) => {
      try {
        c.executionCtx.waitUntil(cleanup);
      } catch {
        void cleanup;
      }
    }
  )
);
const API_ORIGIN = (() => {
  try {
    return new URL(env.BETTER_AUTH_URL).origin;
  } catch {
    return null;
  }
})();

const WEB_ORIGIN = (() => {
  try {
    return new URL(env.CORS_ORIGIN).origin;
  } catch {
    return null;
  }
})();

const isLoopbackHostname = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "127.0.0.1";

/**
 * Origins allowed to make state-changing requests.
 *
 * Browsers always attach a genuine `Origin` header to cross-site unsafe
 * requests and page scripts cannot forge it, so membership in this set is
 * the CSRF boundary. Native clients send no `Origin` and pass through.
 *
 * Loopback hostnames are interchangeable for local development, but browsers
 * treat `localhost` and `127.0.0.1` as different sites, so each configured
 * loopback origin is mirrored across both spellings. Without this, the local
 * web app (e.g. `localhost:3001`) is rejected as cross-site when the Worker
 * binds to the other loopback address (`127.0.0.1:3000`).
 */
const TRUSTED_ORIGINS = new Set(
  [API_ORIGIN, WEB_ORIGIN].flatMap((origin) => {
    if (!origin) {
      return [];
    }
    if (!isLoopbackHostname(new URL(origin).hostname)) {
      return [origin];
    }
    return ["localhost", "127.0.0.1"].map((hostname) => {
      const variant = new URL(origin);
      variant.hostname = hostname;
      return variant.origin;
    });
  })
);

const contentSecurityPolicy = {
  connectSrc: [
    "'self'",
    ...(API_ORIGIN ? [API_ORIGIN] : []),
    ...(WEB_ORIGIN && WEB_ORIGIN !== API_ORIGIN ? [WEB_ORIGIN] : []),
  ],
  defaultSrc: ["'self'"],
  fontSrc: ["'self'"],
  frameAncestors: ["'none'"],
  frameSrc: ["'none'"],
  imgSrc: ["'self'", "data:", "blob:", ...(API_ORIGIN ? [API_ORIGIN] : [])],
  objectSrc: ["'none'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'"],
};

const LOCAL_EXPO_ORIGIN_PATTERN =
  /^exp:\/\/(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?::\d+)?(?:\/.*)?$/u;

const isAllowedOrigin = (origin: string): boolean => {
  if (TRUSTED_ORIGINS.has(origin)) {
    return true;
  }
  return (
    origin === "ppal://" ||
    LOCAL_EXPO_ORIGIN_PATTERN.test(origin) ||
    origin === "http://localhost:8081" ||
    origin === "http://127.0.0.1:8081" ||
    origin === "http://localhost:19006"
  );
};

const identifyUser = createAuthMiddleware(auth as BetterAuthInstance, {
  exclude: ["/api/auth/**", "/health"],
  maskEmail: true,
});

app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(
  "*",
  cors({
    allowHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
    origin: env.CORS_ORIGIN,
  })
);
app.use("*", async (c, next) => {
  const method = c.req.method.toUpperCase();
  const isUnsafeMethod = !["GET", "HEAD", "OPTIONS"].includes(method);
  if (!isUnsafeMethod) {
    return await next();
  }
  const origin = c.req.header("origin");
  if (origin && !isAllowedOrigin(origin)) {
    return c.json(
      { code: "INVALID_ORIGIN", error: "Request origin is not allowed" },
      403
    );
  }
  return await next();
});
app.use("*", async (c, next) => {
  await identifyUser(c.get("log"), c.req.raw.headers, c.req.path);
  return next();
});
app.use("/api/auth/*", async (c, next) => {
  const limiter = env.AUTH_RATE_LIMIT;
  if (limiter?.limit) {
    const { success } = await limiter.limit({
      key: `${getRateLimitKey(c.req.raw)}:auth`,
    });
    if (!success) {
      return c.json({ code: "RATE_LIMITED", error: "Too many requests" }, 429, {
        "retry-after": "60",
      });
    }
  }
  return await next();
});

app.use("/api/v1/*", async (c, next) => {
  const clientKey = getRateLimitKey(c.req.raw);
  const isUploadMutation =
    c.req.method !== "GET" &&
    (c.req.path.includes("/uploads") ||
      c.req.path.includes("/historical-imports") ||
      c.req.path.includes("/avatar"));
  const isWebhook = c.req.path.startsWith("/api/v1/webhooks/");
  const isOperations = c.req.path.startsWith("/api/v1/operations/");
  let limiter = env.API_RATE_LIMIT;
  let bucket = "api";
  if (isWebhook) {
    limiter = env.WEBHOOK_RATE_LIMIT;
    bucket = "webhook";
  } else if (isOperations) {
    limiter = env.OPERATIONS_RATE_LIMIT;
    bucket = "operations";
  } else if (isUploadMutation) {
    limiter = env.UPLOAD_RATE_LIMIT;
    bucket = "upload";
  } else if (
    c.req.path.startsWith("/api/v1/communities") &&
    c.req.method !== "GET"
  ) {
    limiter = env.COMMUNITY_HTTP_RATE_LIMIT;
    bucket = "community";
  }
  if (limiter?.limit) {
    const { success } = await limiter.limit({
      key: `${clientKey}:${bucket}`,
    });
    if (!success) {
      return c.json({ code: "RATE_LIMITED", error: "Too many requests" }, 429, {
        "retry-after": "60",
      });
    }
  }
  return await next();
});

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

const routes = app
  .get("/health", (c) =>
    c.json({
      build: SERVER_BUILD,
      service: "ppal-api",
      status: "ok",
      timestamp: new Date().toISOString(),
    })
  )
  .get("/api/v1/ping", (c) => c.json({ build: SERVER_BUILD, ok: true }))
  .route("/api/v1/uploads", createUploadRoutes(auth))
  .route("/api/v1/tickets", createTicketRoutes(auth))
  .route("/api/v1", createHistoricalImportRoutes(auth))
  .route("/api/v1", createReferralRoutes(auth))
  .route("/api/v1", createOperationRoutes(auth))
  .route("/api/v1", createAdminBillingRoutes(auth))
  .route("/api/v1", createBillingRoutes(auth))
  .route("/api/v1", createCommunityRoutes(auth))
  .route("/api/v1", createNotificationRoutes(auth))
  .route("/api/v1", createAnalyticsRoutes(auth))
  .route("/api/v1", createCatalogRoutes(auth));

app.notFound((c) => c.json({ code: "NOT_FOUND", error: "Not found" }, 404));
// Hono requires an error callback to preserve its typed response surface.
// oxlint-disable-next-line prefer-await-to-callbacks
app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return error.getResponse();
  }
  c.get("log").error(error, { event: "request.failed" });
  return c.json(
    { code: "INTERNAL_ERROR", error: "Internal server error" },
    500
  );
});

export type AppType = typeof routes;

const queue = async (batch: MessageBatch, workerEnv: Env): Promise<void> => {
  const pending: Promise<void>[] = [];
  for (const message of batch.messages) {
    pending.push(
      (async () => {
        try {
          if (batch.queue.includes("extraction")) {
            await processExtractionMessage(message.body, workerEnv);
            message.ack();
            return;
          }
          if (batch.queue.includes("notification")) {
            await processNotificationMessage(message.body, workerEnv);
            message.ack();
            return;
          }
          if (batch.queue.includes("sports")) {
            await processSportsMessage(message.body, workerEnv);
            message.ack();
            return;
          }
          throw new Error(`No consumer registered for queue ${batch.queue}`);
        } catch (error) {
          if (batch.queue.includes("extraction") && message.attempts >= 5) {
            await markExtractionTerminalFailure(message.body, workerEnv, error);
          }
          if (message.attempts >= 5) {
            await recordOperationFailure({
              attempts: message.attempts,
              body: message.body,
              error,
              messageId: message.id,
              queue: batch.queue,
              workerEnv,
            });
          }
          console.error(
            JSON.stringify({
              error:
                error instanceof Error ? error.message : "Unknown queue error",
              event: "queue.message_failed",
              messageId: message.id,
              queue: batch.queue,
            })
          );
          message.retry();
        }
      })()
    );
  }
  await Promise.all(pending);
};

const scheduled = async (
  _controller: ScheduledController,
  workerEnv: Env
): Promise<void> => {
  const catalog = await getDb(workerEnv)
    .prepare("SELECT COUNT(*) AS count FROM sports")
    .first<{ count: number }>();
  if ((catalog?.count ?? 0) === 0) {
    await synchronizeSportsCatalog(workerEnv);
  }
  await enqueueDueSportsEvents(workerEnv);
  try {
    await recoverStripeWebhookReceipts(getDb(workerEnv), Date.now());
  } catch (error) {
    console.error(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Unknown error",
        event: "stripe.receipt_recovery_failed",
      })
    );
  }
  const staleBefore = Date.now() - 10 * 60 * 1000;
  const stale = await getDb(workerEnv)
    .prepare(
      `UPDATE uploads SET status = 'ready', updated_at = ?
     WHERE status = 'processing' AND updated_at < ? RETURNING id`
    )
    .bind(Date.now(), staleBefore)
    .all<{ id: string }>();
  const ready = await getDb(workerEnv)
    .prepare(
      "SELECT id FROM uploads WHERE status = 'ready' ORDER BY updated_at LIMIT 100"
    )
    .all<{ id: string }>();
  const extractionIds = new Set([
    ...stale.results.map(({ id }) => id),
    ...ready.results.map(({ id }) => id),
  ]);
  if (extractionIds.size > 0) {
    await workerEnv.EXTRACTION_QUEUE.sendBatch(
      [...extractionIds].map((id) => ({
        body: {
          attemptVersion: 1,
          requestedAt: new Date().toISOString(),
          uploadId: id,
        },
        contentType: "json" as const,
      }))
    );
  }
  const pendingDeliveries = await getDb(workerEnv)
    .prepare(
      `SELECT id FROM notification_deliveries
     WHERE status IN ('pending', 'failed') AND attempts < 10
     ORDER BY updated_at LIMIT 100`
    )
    .all<{ id: string }>();
  if (pendingDeliveries.results.length > 0) {
    await workerEnv.NOTIFICATION_QUEUE.sendBatch(
      pendingDeliveries.results.map(({ id }) => ({
        body: { deliveryId: id },
        contentType: "json" as const,
      }))
    );
  }
  await processExpoPushReceipts(workerEnv);
};

export default {
  fetch: app.fetch,
  queue,
  scheduled,
} satisfies ExportedHandler<Env>;
