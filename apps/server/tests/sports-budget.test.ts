import { describe, expect, test } from "bun:test";

import {
  applyProviderQuotaHeaders,
  decideProductBudget,
  emptyProductBudgetState,
  livePollQuotaReserve,
  parseRateLimitResetMs,
} from "../src/services/sports-budget";
import type { ProductBudgetState } from "../src/services/sports-budget";

const quota = 100;
const windowMs = 24 * 60 * 60 * 1000;

const decide = (state: ProductBudgetState, now: number, reserve = 0, qps = 2) =>
  decideProductBudget(state, {
    now,
    qps,
    reserve,
    rollingQuota: quota,
    rollingWindowMs: windowMs,
  });

describe("SportsAPI Pro budget", () => {
  test("paces calls at the configured QPS", () => {
    const first = decide(emptyProductBudgetState(), 1000);
    expect(first.decision.granted).toBe(true);
    const second = decide(first.state, 1200);
    expect(second.decision.granted).toBe(false);
    expect(second.decision.retryAfterMs).toBe(300);
    const third = decide(first.state, 1500);
    expect(third.decision.granted).toBe(true);
  });

  test("stops at the shared daily cap", () => {
    let state = emptyProductBudgetState();
    for (let index = 0; index < quota; index += 1) {
      const { decision, state: nextState } = decide(
        state,
        10_000 + index * 1000,
        0,
        1000
      );
      expect(decision.granted).toBe(true);
      state = nextState;
    }
    const blocked = decide(state, 10_000 + quota * 1000, 0, 1000);
    expect(blocked.decision.granted).toBe(false);
    expect(blocked.decision.remaining).toBe(0);
  });

  test("background work leaves a reserve for live polls", () => {
    const reserve = livePollQuotaReserve(quota);
    expect(reserve).toBe(25);
    let state = emptyProductBudgetState();
    for (let index = 0; index < quota - reserve; index += 1) {
      const { decision, state: nextState } = decide(
        state,
        20_000 + index * 1000,
        reserve,
        1000
      );
      expect(decision.granted).toBe(true);
      state = nextState;
    }
    const background = decide(state, 200_000, reserve, 1000);
    expect(background.decision.granted).toBe(false);
    expect(background.decision.remaining).toBe(reserve);
    const live = decide(state, 200_000, 0, 1000);
    expect(live.decision.granted).toBe(true);
  });

  test("honors an exhausted provider quota until reset", () => {
    const state = applyProviderQuotaHeaders(emptyProductBudgetState(), {
      now: 5000,
      remaining: 0,
      resetAt: 65_000,
    });
    const blocked = decide(state, 6000);
    expect(blocked.decision.granted).toBe(false);
    expect(blocked.decision.retryAfterMs).toBeGreaterThanOrEqual(59_000);
    expect(blocked.decision.retryAfterMs).toBe(60_000);
    const afterReset = decide(state, 66_000);
    expect(afterReset.decision.granted).toBe(true);
  });

  test("keeps the lower remaining count when headers race", () => {
    const first = applyProviderQuotaHeaders(emptyProductBudgetState(), {
      now: 1000,
      remaining: 8,
      resetAt: 50_000,
    });
    const raced = applyProviderQuotaHeaders(first, {
      now: 1100,
      remaining: 12,
      resetAt: 50_000,
    });
    expect(raced.providerRemaining).toBe(8);
    const newWindow = applyProviderQuotaHeaders(raced, {
      now: 60_000,
      remaining: 90,
      resetAt: 120_000,
    });
    expect(newWindow.providerRemaining).toBe(90);
  });

  test("reads reset headers as unix time or seconds-until-reset", () => {
    expect(parseRateLimitResetMs("1700000000", 1000)).toBe(1_700_000_000_000);
    expect(parseRateLimitResetMs("1700000000000", 1000)).toBe(
      1_700_000_000_000
    );
    expect(parseRateLimitResetMs("3600", 5_000_000)).toBe(
      5_000_000 + 3_600_000
    );
    expect(parseRateLimitResetMs("not-a-date", 5000)).toBeNull();
  });
});
