/* oxlint-disable no-await-in-loop, no-unmodified-loop-condition -- The scheduler serializes ticks until the child process exits. */
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import { parse } from "dotenv";

const root = new URL("../", import.meta.url).pathname;
let local: Record<string, string> = {};
try {
  local = parse(readFileSync(`${root}apps/server/.dev.vars`));
} catch {
  throw new Error(
    "Copy apps/server/.env.example to apps/server/.dev.vars and configure it first."
  );
}
const databaseUrl = process.env.DATABASE_URL ?? local.DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "Set DATABASE_URL in apps/server/.dev.vars to a local/test Postgres database, then run bun run dev:test again."
  );
}
const mobileApiUrl = process.env.PPAL_MOBILE_API_URL ?? "http://127.0.0.1:3000";
const apiUrl = new URL(mobileApiUrl);
if (apiUrl.port !== "3000" || apiUrl.protocol !== "http:") {
  throw new Error(
    "PPAL_MOBILE_API_URL must point to this machine's test API on http://<host>:3000."
  );
}
const env = {
  ...local,
  ...process.env,
  BETTER_AUTH_URL: mobileApiUrl,
  CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
  CORS_ORIGIN: "http://127.0.0.1:3001",
  DATABASE_URL: databaseUrl,
  EXPO_PUBLIC_SERVER_URL: mobileApiUrl,
  VITE_SERVER_URL: "http://127.0.0.1:3000",
};
if (!env.SPORTSAPI_PRO_API_KEY?.trim()) {
  console.warn(
    "SPORTSAPI_PRO_API_KEY is missing: ticket uploads work, but live provider matching and tracking cannot be verified."
  );
}
const migration = Bun.spawn(["bun", "run", "db:migrate"], {
  cwd: root,
  env,
  stderr: "inherit",
  stdout: "inherit",
});
if ((await migration.exited) !== 0) {
  throw new Error("Test database migrations failed; apps were not started.");
}
const args = [
  "bun",
  "x",
  "turbo",
  "run",
  "dev",
  "--env-mode=loose",
  "-F",
  "web",
  "-F",
  "server",
];
if (!process.argv.includes("--web-only")) {
  args.push("-F", "native");
}
const apps = Bun.spawn(args, {
  cwd: root,
  env,
  stderr: "inherit",
  stdin: "inherit",
  stdout: "inherit",
});
const stop = () => {
  apps.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
let running = true;
const scheduler = async () => {
  while (running) {
    await delay(10_000);
    if (!running) {
      return;
    }
    try {
      const response = await fetch(
        "http://127.0.0.1:3000/__scheduled?cron=*+*+*+*+*",
        { signal: AbortSignal.timeout(5000) }
      );
      if (!response.ok) {
        console.warn(`Local scheduler returned ${response.status}`);
      }
    } catch {
      // The Worker may still be starting or reloading.
    }
  }
};
const pendingScheduler = scheduler();
const exitCode = await apps.exited;
running = false;
await pendingScheduler;
process.exitCode = exitCode;
