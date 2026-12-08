export const HOSTED_PLAN_LIMIT_PER_HOUR = 20;
export const HOSTED_PLAN_BUDGET_SCOPE = "hosted_plan_global";
export const HOSTED_PLAN_WINDOW_MS = 60 * 60 * 1_000;

const BUDGET_UPSERT = `INSERT INTO buddy_request_budget (scope, window_start, request_count)
  VALUES (?, ?, 1)
  ON CONFLICT (scope) DO UPDATE SET
    window_start = EXCLUDED.window_start,
    request_count = CASE
      WHEN buddy_request_budget.window_start = EXCLUDED.window_start THEN buddy_request_budget.request_count + 1
      ELSE 1
    END
  WHERE buddy_request_budget.window_start < EXCLUDED.window_start
     OR (buddy_request_budget.window_start = EXCLUDED.window_start
         AND buddy_request_budget.request_count < ?)
  RETURNING request_count`;

export class HostedPlanBudgetExceededError extends Error {
  constructor(retryAfterSeconds) {
    super("Hosted plan request budget has been reached.");
    this.name = "HostedPlanBudgetExceededError";
    this.code = "BUDDY_PLAN_BUDGET_EXCEEDED";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function consumeHostedPlanBudget(db, now = Date.now(), limit = HOSTED_PLAN_LIMIT_PER_HOUR) {
  const windowStart = Math.floor(now / HOSTED_PLAN_WINDOW_MS) * HOSTED_PLAN_WINDOW_MS;
  const row = await db.prepare(BUDGET_UPSERT)
    .bind(HOSTED_PLAN_BUDGET_SCOPE, windowStart, limit)
    .first();
  if (row) return { allowed: true, remaining: Math.max(0, limit - Number(row.request_count)) };
  const nextWindow = windowStart + HOSTED_PLAN_WINDOW_MS;
  throw new HostedPlanBudgetExceededError(Math.max(1, Math.ceil((nextWindow - now) / 1_000)));
}
