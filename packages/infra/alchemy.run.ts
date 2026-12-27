/* oxlint-disable func-names, sort-keys -- Resources are ordered by lifecycle and binding role. */

import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import { config } from "dotenv";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import type { CommunityChannelRoom } from "../../apps/server/src/durable-objects/community-channel-room";
import type { SportradarProductBudget } from "../../apps/server/src/durable-objects/sportradar-product-budget";

config({ path: "./.env" });
config({ path: "../../apps/web/.env" });
config({ path: "../../apps/server/.env" });

const pullRequestNumber = process.env.PR_NUMBER?.trim();
const isPullRequest = /^\d+$/u.test(pullRequestNumber ?? "");
const deploymentSuffix = isPullRequest ? `-pr-${pullRequestNumber}` : "";
const rateLimitNamespaceOffset = isPullRequest
  ? 10_000 + Number(pullRequestNumber) * 10
  : 0;
const apiDomain = isPullRequest
  ? `api-pr-${pullRequestNumber}.myparlaypal.com`
  : "api.myparlaypal.com";
const webDomain = isPullRequest
  ? `pr-${pullRequestNumber}.myparlaypal.com`
  : "myparlaypal.com";
const cloudflareZoneId = "f982a1aacdf38eb2657092788c32d113";
const publicServerUrl = `https://${apiDomain}`;
const publicWebUrl = `https://${webDomain}`;

const parseHyperdriveOrigin = (
  rawUrl: string | undefined
): Cloudflare.Hyperdrive.PublicOrigin => {
  const trimmed = rawUrl?.trim();
  const deployStage =
    process.env.ALCHEMY_DEPLOY_STAGE?.trim() ||
    (isPullRequest ? `pr-${pullRequestNumber}` : "local");
  const isRemoteStage =
    Boolean(process.env.CI) ||
    deployStage === "production" ||
    deployStage === "prod" ||
    isPullRequest;
  if (!trimmed && isRemoteStage) {
    throw new Error(
      `DATABASE_URL is required when deploying stage "${deployStage}" to Cloudflare`
    );
  }
  const fallback = "postgres://postgres:postgres@127.0.0.1:5432/parlaypal";
  const parsed = new URL(trimmed || fallback);
  return {
    database: parsed.pathname.replace(/^\//u, "") || "parlaypal",
    host: parsed.hostname,
    password: Redacted.make(decodeURIComponent(parsed.password)),
    port: parsed.port ? Number(parsed.port) : 5432,
    scheme: "postgres",
    user: decodeURIComponent(parsed.username),
  };
};

export const hyperdrive = Cloudflare.Hyperdrive.Connection(
  "parlaypal-postgres",
  {
    name: `parlaypal${deploymentSuffix}`,
    origin: parseHyperdriveOrigin(process.env.DATABASE_URL),
  }
);

// Never empty a persistent bucket, even if PR_NUMBER leaks into another stage.
const emptyPreviewBucket = Output.fromEffect(
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage;
    return isPullRequest && stage === `pr-${pullRequestNumber}`;
  })
);

export const uploads = Cloudflare.R2.Bucket("uploads", {
  forceDestroy: emptyPreviewBucket,
  lifecycleRules: [
    {
      deleteObjectsTransition: {
        condition: { maxAge: 90 * 24 * 60 * 60, type: "Age" },
      },
      id: "expire-uploaded-slips",
    },
  ],
  publicAccess: false,
});

export const avatars = Cloudflare.R2.Bucket("avatars", {
  forceDestroy: emptyPreviewBucket,
  publicAccess: false,
});

export const extractionQueue = Cloudflare.Queues.Queue("extraction-queue");
export const extractionDeadLetterQueue = Cloudflare.Queues.Queue(
  "extraction-dead-letter-queue"
);
export const sportsQueue = Cloudflare.Queues.Queue("sports-poll-queue");
export const sportsDeadLetterQueue = Cloudflare.Queues.Queue(
  "sports-poll-dead-letter-queue"
);
export const notificationQueue = Cloudflare.Queues.Queue("notification-queue");
export const notificationDeadLetterQueue = Cloudflare.Queues.Queue(
  "notification-dead-letter-queue"
);
export const analytics = Cloudflare.AnalyticsEngine.Dataset("analytics", {
  dataset: "ppal_events",
});

export const server = Cloudflare.Worker("server", {
  compatibility: {
    date: "2026-09-10",
    flags: ["nodejs_compat"],
  },
  crons: ["*/1 * * * *"],
  dev: {
    port: 3000,
  },
  // The zone is pinned so CI can use a least-privilege token without needing
  // account-wide Zone Read access to discover it.
  routes: [{ pattern: `${apiDomain}/*`, zoneId: cloudflareZoneId }],
  env: {
    AI: Cloudflare.Workers.AI(),
    ANALYTICS: analytics,
    API_RATE_LIMIT: Cloudflare.RateLimit("api-rate-limit", {
      namespaceId: rateLimitNamespaceOffset + 1001,
      simple: { limit: 120, period: 60 },
    }),
    COMMUNITY_HTTP_RATE_LIMIT: Cloudflare.RateLimit(
      "community-http-rate-limit",
      {
        namespaceId: rateLimitNamespaceOffset + 1006,
        simple: { limit: 120, period: 60 },
      }
    ),
    COMMUNITY_CHAT_RATE_LIMIT: Cloudflare.RateLimit(
      "community-chat-rate-limit",
      {
        namespaceId: rateLimitNamespaceOffset + 1007,
        simple: { limit: 60, period: 60 },
      }
    ),
    COMMUNITY_CHANNEL_ROOMS: Cloudflare.DurableObject<CommunityChannelRoom>(
      "COMMUNITY_CHANNEL_ROOMS",
      { className: "CommunityChannelRoom" }
    ),
    AUTH_RATE_LIMIT: Cloudflare.RateLimit("auth-rate-limit", {
      namespaceId: rateLimitNamespaceOffset + 1003,
      simple: { limit: 30, period: 60 },
    }),
    APPLE_CLIENT_ID: Config.String("APPLE_CLIENT_ID").pipe(
      Config.withDefault("")
    ),
    APPLE_CLIENT_SECRET: Config.Redacted("APPLE_CLIENT_SECRET").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
    BETTER_AUTH_URL: Config.String("BETTER_AUTH_URL").pipe(
      Config.withDefault(publicServerUrl)
    ),
    CORS_ORIGIN: isPullRequest
      ? `https://${webDomain}`
      : Config.String("CORS_ORIGIN").pipe(
          Config.withDefault("https://myparlaypal.com")
        ),
    DATA_ENCRYPTION_KEY: Config.Redacted("DATA_ENCRYPTION_KEY").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    HYPERDRIVE: hyperdrive,
    EXTRACTION_QUEUE: extractionQueue,
    FACEBOOK_CLIENT_ID: Config.String("FACEBOOK_CLIENT_ID").pipe(
      Config.withDefault("")
    ),
    FACEBOOK_CLIENT_SECRET: Config.Redacted("FACEBOOK_CLIENT_SECRET").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    GOOGLE_CLIENT_ID: Config.String("GOOGLE_CLIENT_ID").pipe(
      Config.withDefault("")
    ),
    GOOGLE_CLIENT_SECRET: Config.Redacted("GOOGLE_CLIENT_SECRET").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    NOTIFICATION_QUEUE: notificationQueue,
    OPERATIONS_API_TOKEN: Config.Redacted("OPERATIONS_API_TOKEN"),
    OPERATIONS_RATE_LIMIT: Cloudflare.RateLimit("operations-rate-limit", {
      namespaceId: rateLimitNamespaceOffset + 1005,
      simple: { limit: 20, period: 60 },
    }),
    R2_AVATARS: avatars,
    R2_UPLOADS: uploads,
    RESEND_API_KEY: Config.Redacted("RESEND_API_KEY").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    RESEND_FROM_EMAIL: Config.String("RESEND_FROM_EMAIL").pipe(
      Config.withDefault("noreply@bets.myparlaypal.com")
    ),
    RESEND_REPLY_TO_EMAIL: Config.String("RESEND_REPLY_TO_EMAIL").pipe(
      Config.withDefault("support@bets.myparlaypal.com")
    ),
    REVENUECAT_WEBHOOK_SECRET: Config.Redacted("REVENUECAT_WEBHOOK_SECRET"),
    SERVER_BUILD: Config.String("GITHUB_SHA").pipe(Config.withDefault("local")),
    SPORTSAPI_PRO_API_KEY: Config.Redacted("SPORTSAPI_PRO_API_KEY").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    SPORTSAPI_PRO_DAILY_QUOTA: Config.String("SPORTSAPI_PRO_DAILY_QUOTA").pipe(
      Config.withDefault("100")
    ),
    SPORTSAPI_PRO_QPS: Config.String("SPORTSAPI_PRO_QPS").pipe(
      Config.withDefault("2")
    ),
    SPORTRADAR_PRODUCT_BUDGET:
      Cloudflare.DurableObject<SportradarProductBudget>(
        "SPORTRADAR_PRODUCT_BUDGET",
        { className: "SportradarProductBudget" }
      ),
    SENT_DM_API_KEY: Config.Redacted("SENT_DM_API_KEY").pipe(
      Config.withDefault(Redacted.make(""))
    ),
    SENT_DM_TEMPLATE_NAME: Config.String("SENT_DM_TEMPLATE_NAME").pipe(
      Config.withDefault("")
    ),
    SPORTS_QUEUE: sportsQueue,
    UPLOAD_RATE_LIMIT: Cloudflare.RateLimit("upload-rate-limit", {
      namespaceId: rateLimitNamespaceOffset + 1002,
      simple: { limit: 20, period: 60 },
    }),
    WEB_PUSH_VAPID_PRIVATE_KEY: Config.Redacted(
      "WEB_PUSH_VAPID_PRIVATE_KEY"
    ).pipe(Config.withDefault(Redacted.make(""))),
    WEB_PUSH_VAPID_PUBLIC_KEY: Config.String("WEB_PUSH_VAPID_PUBLIC_KEY").pipe(
      Config.withDefault("")
    ),
    WEB_PUSH_VAPID_SUBJECT: Config.String("WEB_PUSH_VAPID_SUBJECT").pipe(
      Config.withDefault("mailto:noreply@support.myparlaypal.com")
    ),
    WEBHOOK_RATE_LIMIT: Cloudflare.RateLimit("webhook-rate-limit", {
      namespaceId: rateLimitNamespaceOffset + 1004,
      simple: { limit: 300, period: 60 },
    }),
    STRIPE_CREATOR_ANNUAL_PRICE_ID: Config.String(
      "STRIPE_PRICE_CREATOR_YEARLY"
    ).pipe(Config.withDefault("")),
    STRIPE_CREATOR_PRICE_ID: Config.String("STRIPE_CREATOR_PRICE_ID").pipe(
      Config.withDefault("")
    ),
    STRIPE_PRO_PRICE_ID: Config.String("STRIPE_PRO_PRICE_ID").pipe(
      Config.withDefault("")
    ),
    STRIPE_PRO_ANNUAL_PRICE_ID: Config.String("STRIPE_PRICE_PRO_YEARLY").pipe(
      Config.withDefault("")
    ),
    STRIPE_TAX_ENABLED: Config.String("STRIPE_TAX_ENABLED").pipe(
      Config.withDefault("false")
    ),
    STRIPE_SECRET_KEY: Config.Redacted("STRIPE_SECRET_KEY"),
    STRIPE_WEBHOOK_SECRET: Config.Redacted("STRIPE_WEBHOOK_SECRET"),
  },
  main: "../../apps/server/src/index.ts",
  name: `ppal-server${deploymentSuffix}`,
  observability: {
    enabled: true,
    logs: { enabled: true, invocationLogs: true },
    traces: { enabled: true, headSamplingRate: 0.05 },
  },
  workersDev: false,
});

export type ServerEnv = Cloudflare.InferEnv<typeof server>;

export default Alchemy.Stack(
  "ppal",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const serverWorker = yield* server;
    const extraction = yield* extractionQueue;
    const extractionDeadLetter = yield* extractionDeadLetterQueue;
    const sports = yield* sportsQueue;
    const sportsDeadLetter = yield* sportsDeadLetterQueue;
    const notifications = yield* notificationQueue;
    const notificationsDeadLetter = yield* notificationDeadLetterQueue;

    yield* Cloudflare.Queues.Consumer("extraction-consumer", {
      deadLetterQueue: extractionDeadLetter.queueName,
      queueId: extraction.queueId,
      scriptName: serverWorker.workerName,
      settings: {
        batchSize: 5,
        maxConcurrency: 20,
        maxRetries: 5,
        maxWaitTimeMs: 1000,
        retryDelay: 10,
      },
    });
    yield* Cloudflare.Queues.Consumer("sports-consumer", {
      deadLetterQueue: sportsDeadLetter.queueName,
      queueId: sports.queueId,
      scriptName: serverWorker.workerName,
      settings: {
        batchSize: 10,
        maxConcurrency: 25,
        maxRetries: 5,
        maxWaitTimeMs: 1000,
        retryDelay: 5,
      },
    });
    yield* Cloudflare.Queues.Consumer("notification-consumer", {
      deadLetterQueue: notificationsDeadLetter.queueName,
      queueId: notifications.queueId,
      scriptName: serverWorker.workerName,
      settings: {
        batchSize: 25,
        maxConcurrency: 20,
        maxRetries: 5,
        maxWaitTimeMs: 1000,
        retryDelay: 10,
      },
    });

    yield* Cloudflare.Website.Vite("web", {
      compatibility: {
        date: "2026-09-10",
        flags: ["nodejs_compat"],
      },
      dev: {
        port: 3001,
      },
      // The zone is pinned for the same least-privilege CI deployment path.
      routes: [{ pattern: `${webDomain}/*`, zoneId: cloudflareZoneId }],
      env: {
        VITE_SERVER_URL: Config.String("VITE_SERVER_URL").pipe(
          Config.withDefault(publicServerUrl)
        ),
      },
      rootDir: "../../apps/web",
      name: `ppal-web${deploymentSuffix}`,
      workersDev: false,
    });

    return {
      server: publicServerUrl,
      web: publicWebUrl,
    };
  })
);
