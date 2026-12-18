import { DurableObject } from "cloudflare:workers";

import type {
  ProductBudgetDecision,
  ProductBudgetRequest,
  ProductBudgetState,
} from "../services/sports-budget";
import {
  applyProviderQuotaHeaders,
  decideProductBudget,
  emptyProductBudgetState,
} from "../services/sports-budget";

const STATE_KEY = "budget";

/**
 * Serializes upstream SportsAPI Pro calls across all queue consumers and
 * enforces both QPS pacing and the shared daily account quota (including
 * authoritative `X-RateLimit-Remaining` / `X-RateLimit-Reset` headers).
 */
export class SportradarProductBudget extends DurableObject {
  async acquire(
    request: Omit<ProductBudgetRequest, "now"> & { now?: number }
  ): Promise<ProductBudgetDecision> {
    const now = request.now ?? Date.now();
    const state =
      (await this.ctx.storage.get<ProductBudgetState>(STATE_KEY)) ??
      emptyProductBudgetState();
    const result = decideProductBudget(state, { ...request, now });
    await this.ctx.storage.put(STATE_KEY, result.state);
    return result.decision;
  }

  async syncQuota({
    remaining,
    resetAt,
  }: {
    remaining: number | null;
    resetAt: number | null;
  }): Promise<void> {
    const state =
      (await this.ctx.storage.get<ProductBudgetState>(STATE_KEY)) ??
      emptyProductBudgetState();
    await this.ctx.storage.put(
      STATE_KEY,
      applyProviderQuotaHeaders(state, { now: Date.now(), remaining, resetAt })
    );
  }
}
