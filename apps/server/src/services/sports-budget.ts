/**
 * Pure SportsAPI Pro budget decisions shared by the Durable Object and tests.
 * Live game polls and background schedule/roster calls share one account cap.
 * Background calls keep a reserve so a schedule refresh cannot stall live games.
 */

export const SPORTS_API_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Share of the daily cap that schedule and roster hydration must leave for live polls. */
export const LIVE_POLL_QUOTA_RESERVE_RATIO = 0.25;

export interface ProductBudgetState {
  lastRequestAt: number | null;
  providerRemaining: number | null;
  providerResetAt: number | null;
  requestTimestamps: number[];
}

export interface ProductBudgetRequest {
  now: number;
  qps: number;
  reserve?: number;
  rollingQuota: number;
  rollingWindowMs: number;
}

export interface ProductBudgetDecision {
  granted: boolean;
  remaining: number;
  retryAfterMs: number;
}

export const emptyProductBudgetState = (): ProductBudgetState => ({
  lastRequestAt: null,
  providerRemaining: null,
  providerResetAt: null,
  requestTimestamps: [],
});

export const livePollQuotaReserve = (rollingQuota: number): number => {
  if (rollingQuota <= 1) {
    return 0;
  }
  return Math.min(
    rollingQuota - 1,
    Math.max(1, Math.floor(rollingQuota * LIVE_POLL_QUOTA_RESERVE_RATIO))
  );
};

const nextUtcMidnightMs = (now: number): number => {
  const date = new Date(now);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1
  );
};

/**
 * SportsAPI Pro sends `X-RateLimit-Reset` as a unix timestamp or as seconds
 * until reset. Values before 2001 cannot be a current timestamp, so they are
 * a delta from now.
 */
export const parseRateLimitResetMs = (
  rawHeader: string | null,
  now: number
): number | null => {
  if (!rawHeader) {
    return null;
  }
  const trimmed = rawHeader.trim();
  if (!trimmed) {
    return null;
  }
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    if (numeric > 1_000_000_000_000) {
      return numeric;
    }
    if (numeric > 1_000_000_000) {
      return numeric * 1000;
    }
    return now + numeric * 1000;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
};

export const applyProviderQuotaHeaders = (
  state: ProductBudgetState,
  {
    now,
    remaining,
    resetAt,
  }: {
    now: number;
    remaining: number | null;
    resetAt: number | null;
  }
): ProductBudgetState => {
  if (remaining === null && resetAt === null) {
    return state;
  }
  const fallbackResetAt =
    remaining !== null && resetAt === null && state.providerResetAt === null
      ? nextUtcMidnightMs(now)
      : null;
  const nextResetAt = resetAt ?? state.providerResetAt ?? fallbackResetAt;
  const resetMoved =
    resetAt !== null &&
    state.providerResetAt !== null &&
    resetAt > state.providerResetAt;
  let { providerRemaining } = state;
  if (remaining !== null) {
    providerRemaining =
      resetMoved || state.providerRemaining === null
        ? remaining
        : Math.min(state.providerRemaining, remaining);
  }
  return {
    ...state,
    providerRemaining,
    providerResetAt: nextResetAt,
  };
};

const localRemaining = (
  rollingQuota: number,
  requestTimestamps: number[]
): number => Math.max(rollingQuota - requestTimestamps.length, 0);

const retryAfterOldest = (
  timestamps: readonly number[],
  now: number,
  windowMs: number,
  minimum: number
): number => {
  const [oldest] = timestamps;
  if (oldest === undefined) {
    return minimum;
  }
  return Math.max(oldest + windowMs - now, minimum);
};

const providerSnapshot = (
  state: ProductBudgetState,
  now: number
): { providerRemaining: number | null; providerResetAt: number | null } => {
  const resetActive =
    state.providerResetAt !== null && state.providerResetAt > now;
  if (!resetActive) {
    return { providerRemaining: null, providerResetAt: null };
  }
  return {
    providerRemaining: state.providerRemaining,
    providerResetAt: state.providerResetAt,
  };
};

/**
 * Decide whether one upstream call may proceed. `reserve` is the number of
 * remaining calls background work must leave unused for live polls.
 */
export const decideProductBudget = (
  state: ProductBudgetState,
  request: ProductBudgetRequest
): { decision: ProductBudgetDecision; state: ProductBudgetState } => {
  const { now } = request;
  const reserve = Math.max(request.reserve ?? 0, 0);
  const { providerRemaining, providerResetAt } = providerSnapshot(state, now);
  const persistedBase: ProductBudgetState = {
    lastRequestAt: state.lastRequestAt,
    providerRemaining,
    providerResetAt,
    requestTimestamps: state.requestTimestamps,
  };

  if (providerRemaining !== null && providerRemaining <= 0) {
    return {
      decision: {
        granted: false,
        remaining: 0,
        retryAfterMs: Math.max((providerResetAt ?? now) - now, 60_000),
      },
      state: persistedBase,
    };
  }

  const windowStart = now - request.rollingWindowMs;
  const requestTimestamps = state.requestTimestamps.filter(
    (timestamp) => timestamp > windowStart
  );
  const windowState: ProductBudgetState = {
    ...persistedBase,
    requestTimestamps,
  };
  if (requestTimestamps.length >= request.rollingQuota) {
    return {
      decision: {
        granted: false,
        remaining: 0,
        retryAfterMs: retryAfterOldest(
          requestTimestamps,
          now,
          request.rollingWindowMs,
          1000
        ),
      },
      state: windowState,
    };
  }

  const available = Math.min(
    providerRemaining ?? Number.POSITIVE_INFINITY,
    localRemaining(request.rollingQuota, requestTimestamps)
  );
  if (reserve > 0 && available <= reserve) {
    const retryAfterMs = retryAfterOldest(
      requestTimestamps,
      now,
      request.rollingWindowMs,
      60_000
    );
    return {
      decision: {
        granted: false,
        remaining: Number.isFinite(available) ? available : 0,
        retryAfterMs,
      },
      state: windowState,
    };
  }

  const minimumGapMs = Math.ceil(1000 / Math.max(request.qps, 0.01));
  const qpsRetryAfter =
    state.lastRequestAt === null ? 0 : state.lastRequestAt + minimumGapMs - now;
  if (qpsRetryAfter > 0) {
    return {
      decision: {
        granted: false,
        remaining:
          providerRemaining ??
          localRemaining(request.rollingQuota, requestTimestamps),
        retryAfterMs: qpsRetryAfter,
      },
      state: windowState,
    };
  }

  const grantedTimestamps = [...requestTimestamps, now];
  const nextProviderRemaining =
    providerRemaining === null ? null : Math.max(providerRemaining - 1, 0);
  return {
    decision: {
      granted: true,
      remaining:
        nextProviderRemaining ??
        localRemaining(request.rollingQuota, grantedTimestamps),
      retryAfterMs: 0,
    },
    state: {
      lastRequestAt: now,
      providerRemaining: nextProviderRemaining,
      providerResetAt,
      requestTimestamps: grantedTimestamps,
    },
  };
};
