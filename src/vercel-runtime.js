import { getVercelOidcToken } from "@vercel/oidc";
import { handleApiRequest } from "./index.js";
import { createNeonD1Adapter } from "./neon-d1.js";
import { consumeHostedPlanBudget, HOSTED_PLAN_LIMIT_PER_HOUR } from "./request-budget.js";
import { createVercelAiBinding, VERCEL_AI_MODEL, VERCEL_AI_PROVIDER } from "./vercel-ai.js";

export const HOSTED_DEMO_GOAL = "Plan a student meetup outdoors in Hyderabad, India this Saturday, 2026-12-12. Check the weather, make a prep checklist, and draft a short invite.";
export const HOSTED_DEMO_NOTICE = "Hosted Buddy is a synthetic demo only. It accepts only the built-in fictional student meetup sample; personal, confidential, and sensitive input is blocked. The NVIDIA free trial model logs prompts and outputs for product improvement. It is trial-only and not for production or business-critical use. Use the local Ollama preview for free-form tasks.";

function unavailableResponse() {
  return Response.json({ error: "Hosted task storage or a required service is temporarily unavailable. Try again later." }, {
    status: 503,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

export function createVercelRuntime({
  environment = process.env,
  databaseFactory = createNeonD1Adapter,
  aiFactory = createVercelAiBinding,
  apiHandler = handleApiRequest,
  oidcTokenProvider = getVercelOidcToken,
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  const databaseUrl = environment.DATABASE_URL;
  const DB = databaseFactory({ databaseUrl });

  return {
    async fetch(request) {
      try {
        let token;
        try { token = await oidcTokenProvider(); } catch {}
        const hasOidcToken = typeof token === "string" && Boolean(token.trim());
        const AI = hasOidcToken ? {
          async run(model, aiRequest) {
            return aiFactory({ token, fetchImpl }).run(model, aiRequest);
          },
        } : undefined;
        const runtimeEnv = {
          DB,
          AI,
          AI_MODEL: VERCEL_AI_MODEL,
          BUDDY_AI_PROVIDER: `Vercel AI Gateway · ${VERCEL_AI_MODEL}`,
          BUDDY_AI_CONFIGURED: Boolean(AI),
          BUDDY_DATABASE_CONFIGURED: typeof databaseUrl === "string" && (databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://")),
          BUDDY_STORAGE_LABEL: "Neon Postgres",
          BUDDY_DISABLE_AI_FALLBACK: true,
          BUDDY_HOSTED_DEMO_ONLY: true,
          BUDDY_HOSTED_DEMO_GOAL: HOSTED_DEMO_GOAL,
          BUDDY_HOSTED_DEMO_NOTICE: HOSTED_DEMO_NOTICE,
          BUDDY_PLAN_BUDGET: { consume: () => consumeHostedPlanBudget(DB, now(), HOSTED_PLAN_LIMIT_PER_HOUR) },
        };
        const response = await apiHandler(request, runtimeEnv, fetchImpl);
        return response.status === 500 ? unavailableResponse() : response;
      } catch (error) {
        console.warn(JSON.stringify({ event: "buddy_vercel_request_failed", errorName: error?.name || "Error" }));
        return unavailableResponse();
      }
    },
  };
}
