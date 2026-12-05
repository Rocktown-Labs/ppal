import { createClient } from "@ppal/api";
import { env } from "@ppal/env/native";
import { authClient } from "./auth-client";

/**
 * Fetch wrapper that attaches the better-auth session cookie from the
 * @better-auth/expo SecureStore jar to every RPC call so authenticated
 * endpoints resolve the session on native, where fetch has no cookie jar.
 */
export const sessionCookieFetch: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers);
  try {
    const cookie = await authClient.getCookie();
    if (cookie && !headers.has("cookie")) {
      headers.set("cookie", cookie);
    }
  } catch {
    // No stored session yet; the request proceeds unauthenticated.
  }
  const origin = headers.get("origin");
  if (
    origin &&
    (origin.startsWith("exp://") ||
      origin.startsWith("http://localhost") ||
      origin.startsWith("http://127.0.0.1"))
  ) {
    headers.set("origin", "ppal://");
  }
  return fetch(input, { ...init, headers });
};

// Typed Hono RPC client pointing at EXPO_PUBLIC_SERVER_URL. Request and
// response shapes are inferred from the server's exported AppType.
export const client = createClient(env.EXPO_PUBLIC_SERVER_URL, {
  fetch: sessionCookieFetch,
});
