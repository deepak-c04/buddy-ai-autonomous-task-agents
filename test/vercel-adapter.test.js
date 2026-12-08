import test from "node:test";
import assert from "node:assert/strict";
import { createNeonD1Adapter, toPostgresQuery } from "../src/neon-d1.js";
import { createVercelAiBinding, HostedModelUnavailableError, MAX_HOSTED_OUTPUT_BYTES, VERCEL_AI_MODEL } from "../src/vercel-ai.js";
import { consumeHostedPlanBudget, HOSTED_PLAN_BUDGET_SCOPE, HOSTED_PLAN_LIMIT_PER_HOUR, HOSTED_PLAN_WINDOW_MS } from "../src/request-budget.js";
import { createVercelRuntime, HOSTED_DEMO_GOAL, HOSTED_DEMO_NOTICE } from "../src/vercel-runtime.js";
import { handleApiRequest } from "../src/index.js";
import { LocalD1 } from "../src/local-d1.js";

const origin = "https://buddy.test";
const basePlan = {
  title: "Synthetic student meetup",
  summary: "Check public details, then prepare a sample invitation.",
  steps: [
    { title: "Look up public meetup ideas", tool: "public_search", input: { query: "Hyderabad public gardens" } },
    { title: "Prepare a fictional invitation", tool: "draft", input: { title: "Student meetup", body: "Join our fictional student meetup in Hyderabad." } },
  ],
};

function makeRequest(path, { method = "GET", body, cookie, requestOrigin = origin } = {}) {
  const headers = new Headers();
  if (requestOrigin !== null) headers.set("origin", requestOrigin);
  if (cookie) headers.set("cookie", cookie);
  if (body !== undefined) headers.set("content-type", "application/json");
  return new Request(`${origin}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function body(response) { return response.json(); }

async function createSession(env) {
  const response = await handleApiRequest(makeRequest("/api/session"), env);
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";", 1)[0];
}

function hostedEnv(db, ai, overrides = {}) {
  return {
    DB: db,
    AI: ai,
    AI_MODEL: VERCEL_AI_MODEL,
    BUDDY_AI_PROVIDER: `Vercel AI Gateway · ${VERCEL_AI_MODEL}`,
    BUDDY_AI_CONFIGURED: Boolean(ai),
    BUDDY_DATABASE_CONFIGURED: true,
    BUDDY_STORAGE_LABEL: "Neon Postgres",
    BUDDY_DISABLE_AI_FALLBACK: true,
    BUDDY_HOSTED_DEMO_ONLY: true,
    BUDDY_HOSTED_DEMO_GOAL: HOSTED_DEMO_GOAL,
    BUDDY_HOSTED_DEMO_NOTICE: HOSTED_DEMO_NOTICE,
    ...overrides,
  };
}

test("Neon adapter applies idempotent DDL once and maps D1 queries to parameterized Postgres", async () => {
  const calls = [];
  const db = createNeonD1Adapter({
    databaseUrl: "postgresql://unit.invalid/buddy",
    neonFactory: (url) => {
      assert.equal(url, "postgresql://unit.invalid/buddy");
      return { async query(sql, params = []) { calls.push({ sql, params }); return sql.startsWith("UPDATE") ? [{ _buddy_changed: 1 }] : [{ value: params[0] ?? null }]; } };
    },
  });

  await Promise.all([db.ensureSchema(), db.ensureSchema(), db.ensureSchema()]);
  const ddlCount = calls.length;
  assert.ok(ddlCount >= 4);
  assert.ok(calls.slice(0, ddlCount).every(({ sql }) => /IF NOT EXISTS/i.test(sql)));
  await db.ensureSchema();
  assert.equal(calls.length, ddlCount, "warm requests do not reapply migrations");

  const row = await db.prepare("SELECT ? AS value, '?' AS literal -- ? ignored\n").bind("safe value").first();
  assert.equal(row.value, "safe value");
  assert.equal(calls.at(-1).sql, "SELECT $1 AS value, '?' AS literal -- ? ignored\n");
  assert.deepEqual(calls.at(-1).params, ["safe value"]);

  const update = await db.prepare("UPDATE tasks SET status = ? WHERE id = ?").bind("done", "task-1").run();
  assert.equal(calls.at(-1).sql, "UPDATE tasks SET status = $1 WHERE id = $2 RETURNING 1 AS _buddy_changed");
  assert.equal(update.meta.changes, 1);
});

test("Neon schema initialization retries cleanly after a transient DDL error", async () => {
  let failed = false;
  const calls = [];
  const db = createNeonD1Adapter({
    databaseUrl: "postgresql://unit.invalid/buddy",
    migrationSql: "CREATE TABLE IF NOT EXISTS sample(id text); CREATE INDEX IF NOT EXISTS sample_id ON sample(id);",
    neonFactory: () => ({ async query(sql) {
      calls.push(sql);
      if (sql.startsWith("CREATE INDEX") && !failed) { failed = true; throw new Error("synthetic migration failure"); }
      return [];
    } }),
  });

  await assert.rejects(db.ensureSchema(), /synthetic migration failure/);
  await db.ensureSchema();
  assert.deepEqual(calls, [
    "CREATE TABLE IF NOT EXISTS sample(id text)",
    "CREATE INDEX IF NOT EXISTS sample_id ON sample(id)",
    "CREATE TABLE IF NOT EXISTS sample(id text)",
    "CREATE INDEX IF NOT EXISTS sample_id ON sample(id)",
  ]);
});

test("placeholder conversion ignores question marks in literals and SQL comments", () => {
  assert.deepEqual(toPostgresQuery("SELECT '?', \"?\", ? -- ?\n, ? /* ? */"), {
    sql: "SELECT '?', \"?\", $1 -- ?\n, $2 /* ? */",
    placeholders: 2,
  });
});

test("Neon adapter rejects missing database configuration without exposing a URL", async () => {
  let calls = 0;
  const db = createNeonD1Adapter({ databaseUrl: "", neonFactory: () => { calls += 1; throw new Error("should not connect"); } });
  await assert.rejects(db.prepare("SELECT 1").first(), /DATABASE_URL is missing or invalid/);
  assert.equal(calls, 0);
});

test("Vercel AI uses native OIDC and is pinned to the NVIDIA free model/provider with no retry or fallback", async () => {
  const token = "synthetic-oidc-test-token";
  let gatewayOptions;
  let captured;
  const fetchImpl = async () => { throw new Error("test path must not send a network request"); };
  const binding = createVercelAiBinding({
    token,
    gatewayFactory(options) {
      gatewayOptions = options;
      return (modelId) => ({ modelId });
    },
    async generateTextImpl(options) {
      captured = options;
      return { text: JSON.stringify(basePlan) };
    },
    fetchImpl,
  });
  const result = await binding.run(VERCEL_AI_MODEL, {
    messages: [{ role: "system", content: "Return JSON." }, { role: "user", content: "Synthetic sample." }],
    max_tokens: 2_000,
    temperature: 0.25,
  });

  assert.equal("apiKey" in gatewayOptions, false, "the SDK must resolve request-scoped OIDC instead of treating it as an API key");
  assert.equal(gatewayOptions.fetch, fetchImpl);
  assert.equal(captured.model.modelId, VERCEL_AI_MODEL);
  assert.equal(captured.instructions, "Return JSON.", "system instructions use AI SDK's instructions field");
  assert.deepEqual(captured.messages, [{ role: "user", content: "Synthetic sample." }], "system messages are not placed in messages");
  assert.deepEqual(captured.providerOptions.gateway.only, ["nvidia"]);
  assert.equal(captured.maxOutputTokens, 1_100);
  assert.equal(captured.maxRetries, 0);
  assert.equal("models" in captured.providerOptions.gateway, false, "no Gateway model fallback is configured");
  assert.deepEqual(JSON.parse(result.response), basePlan);
  await assert.rejects(binding.run("openai/paid-model", { messages: [] }), /pinned free NVIDIA model/);
});

test("Vercel AI requires OIDC and bounds prompt/output without a live call", async () => {
  let calls = 0;
  const messages = (content) => [{ role: "system", content: "Return JSON." }, { role: "user", content }];
  assert.throws(() => createVercelAiBinding({ token: "" }), /Vercel OIDC is not available/);
  const binding = createVercelAiBinding({
    token: "test-token",
    gatewayFactory: () => (modelId) => ({ modelId }),
    async generateTextImpl() { calls += 1; return { text: "x".repeat(MAX_HOSTED_OUTPUT_BYTES + 1) }; },
    fetchImpl: async () => { throw new Error("no live inference in tests"); },
  });
  await assert.rejects(binding.run(VERCEL_AI_MODEL, { messages: messages("x".repeat(8_001)) }), /prompt is too large/);
  assert.equal(calls, 0);
  await assert.rejects(binding.run(VERCEL_AI_MODEL, { messages: messages("synthetic") }), /response is too large/);
  assert.equal(calls, 1);

  const rateLimited = createVercelAiBinding({
    token: "test-token",
    gatewayFactory: () => (modelId) => ({ modelId }),
    async generateTextImpl() { throw Object.assign(new Error("synthetic provider limit"), { statusCode: 429 }); },
    fetchImpl: async () => { throw new Error("no live inference in tests"); },
  });
  await assert.rejects(rateLimited.run(VERCEL_AI_MODEL, { messages: messages("synthetic") }), (error) => {
    assert.equal(error.statusCode, 429);
    assert.equal(error.code, "BUDDY_HOSTED_MODEL_UNAVAILABLE");
    return true;
  });
});

test("global hosted planning budget enforces 20 requests per UTC hour and resets", async () => {
  const state = { start: null, count: 0, scope: null };
  const db = {
    prepare(sql) {
      assert.match(sql, /ON CONFLICT \(scope\) DO UPDATE/);
      assert.match(sql, /window_start < EXCLUDED\.window_start/);
      assert.match(sql, /request_count < \?/);
      return {
        bind(...values) {
          const [scope, start, limit] = values;
          state.scope = scope;
          return { async first() {
            const sameWindow = state.start === start;
            if (state.start !== null && state.start > start) return null;
            if (sameWindow && state.count >= limit) return null;
            state.start = start;
            state.count = sameWindow ? state.count + 1 : 1;
            return { request_count: state.count };
          } };
        },
      };
    },
  };
  const currentHour = Date.UTC(2026, 11, 8, 12, 0, 0);
  for (let index = 0; index < HOSTED_PLAN_LIMIT_PER_HOUR; index += 1) {
    await consumeHostedPlanBudget(db, currentHour + index * 1_000);
  }
  assert.equal(state.scope, HOSTED_PLAN_BUDGET_SCOPE);
  await assert.rejects(consumeHostedPlanBudget(db, currentHour + 30_000), (error) => {
    assert.equal(error.code, "BUDDY_PLAN_BUDGET_EXCEEDED");
    assert.equal(error.retryAfterSeconds, 3_570);
    return true;
  });
  const nextHour = currentHour + HOSTED_PLAN_WINDOW_MS;
  assert.deepEqual(await consumeHostedPlanBudget(db, nextHour), { allowed: true, remaining: HOSTED_PLAN_LIMIT_PER_HOUR - 1 });
  await assert.rejects(consumeHostedPlanBudget(db, currentHour + 30_000), (error) => {
    assert.equal(error.code, "BUDDY_PLAN_BUDGET_EXCEEDED");
    return true;
  }, "a delayed request from the previous hour must not roll back the stored window");
  assert.equal(state.start, nextHour);
  assert.deepEqual(await consumeHostedPlanBudget(db, nextHour + 1_000), { allowed: true, remaining: HOSTED_PLAN_LIMIT_PER_HOUR - 2 });
});

test("hosted mode returns the privacy notice and blocks arbitrary text, edits, and manual replans", async (t) => {
  const db = new LocalD1(":memory:");
  t.after(() => db.close());
  let aiCalls = 0;
  let budgetCalls = 0;
  const ai = { async run(model) {
    aiCalls += 1;
    assert.equal(model, VERCEL_AI_MODEL);
    return { response: JSON.stringify(basePlan) };
  } };
  const env = hostedEnv(db, ai, { BUDDY_PLAN_BUDGET: { async consume() { budgetCalls += 1; } } });
  const health = await body(await handleApiRequest(makeRequest("/api/health"), env));
  assert.equal(health.hostedDemoOnly, true);
  assert.equal(health.demoGoal, HOSTED_DEMO_GOAL);
  assert.match(health.hostedDataNotice, /logs prompts and outputs/);
  const cookie = await createSession(env);

  const rejected = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: "Plan my actual birthday dinner in Bengaluru." },
  }), env);
  assert.equal(rejected.status, 400);
  assert.equal(aiCalls, 0);
  assert.equal(budgetCalls, 0);

  const createdResponse = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: HOSTED_DEMO_GOAL },
  }), env);
  const created = await body(createdResponse);
  assert.equal(createdResponse.status, 201, JSON.stringify(created));
  assert.equal(aiCalls, 1);
  assert.equal(budgetCalls, 1);

  const saveResponse = await handleApiRequest(makeRequest(`/api/tasks/${created.task.id}/save-plan`, {
    method: "POST", cookie, body: { revision: 1, plan: basePlan },
  }), env);
  assert.equal(saveResponse.status, 403);
  const replanResponse = await handleApiRequest(makeRequest(`/api/tasks/${created.task.id}/replan`, {
    method: "POST", cookie, body: { revision: 1, context: "My real address is ..." },
  }), env);
  assert.equal(replanResponse.status, 403);
  assert.equal(aiCalls, 1, "blocked user text never reaches the hosted planner");
});

test("hosted model rate errors return 429 and do not invoke the Worker paid fallback", async (t) => {
  const db = new LocalD1(":memory:");
  t.after(() => db.close());
  const calls = [];
  const ai = { async run(model) {
    calls.push(model);
    const error = new Error("synthetic free route rate limit");
    error.statusCode = 429;
    throw error;
  } };
  const env = hostedEnv(db, ai, { BUDDY_PLAN_BUDGET: { async consume() { return { allowed: true }; } } });
  const cookie = await createSession(env);
  const response = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: HOSTED_DEMO_GOAL },
  }), env);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.match((await body(response)).error, /free hosted AI route is rate-limited/);
  assert.deepEqual(calls, [VERCEL_AI_MODEL]);
});

test("hosted planner failures log only bounded provider status labels, never messages or prompts", async (t) => {
  const db = new LocalD1(":memory:");
  t.after(() => db.close());
  const cause = Object.assign(new Error("secret provider message must not be logged"), {
    name: "GatewayAuthenticationError",
    type: "authentication_error",
    code: "GATEWAY_AUTH",
    statusCode: 401,
  });
  const ai = { async run() { throw new HostedModelUnavailableError(undefined, cause); } };
  const env = hostedEnv(db, ai, { BUDDY_PLAN_BUDGET: { async consume() { return { allowed: true }; } } });
  const cookie = await createSession(env);
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (value) => warnings.push(JSON.parse(value));
  t.after(() => { console.warn = originalWarn; });

  const response = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: HOSTED_DEMO_GOAL },
  }), env);
  assert.equal(response.status, 502);
  const failure = warnings.find((event) => event.event === "buddy_plan_failed");
  assert.deepEqual(failure, {
    event: "buddy_plan_failed",
    provider: `Vercel AI Gateway · ${VERCEL_AI_MODEL}`,
    errorName: "HostedModelUnavailableError",
    statusCode: 401,
    providerErrorName: "GatewayAuthenticationError",
    providerErrorType: "authentication_error",
    providerErrorCode: "GATEWAY_AUTH",
  });
  assert.doesNotMatch(JSON.stringify(warnings), /secret provider message|Hyderabad/);
});

test("local SQLite health and session need no OIDC, DATABASE_URL, or network access", async (t) => {
  const db = new LocalD1(":memory:");
  t.after(() => db.close());
  const env = { DB: db, BUDDY_LOCAL_AI_URL: "http://127.0.0.1:11434/api/chat", BUDDY_STORAGE_LABEL: "Local SQLite" };
  let networkCalls = 0;
  const noNetwork = async () => { networkCalls += 1; throw new Error("unexpected network access"); };
  const health = await body(await handleApiRequest(makeRequest("/api/health"), env, noNetwork));
  const session = await handleApiRequest(makeRequest("/api/session"), env, noNetwork);
  assert.equal(health.aiReady, true);
  assert.equal(health.aiProvider, "Ollama (local)");
  assert.equal(health.databaseReady, true);
  assert.equal(health.storageProvider, "Local SQLite");
  assert.equal(networkCalls, 0);
});

test("Vercel runtime retrieves a fresh request-scoped OIDC token for every function request", async () => {
  let tokenReads = 0;
  const observedTokens = [];
  const runtime = createVercelRuntime({
    environment: { DATABASE_URL: "postgresql://synthetic.invalid/buddy" },
    databaseFactory: () => ({ prepare() { throw new Error("unexpected database access"); } }),
    oidcTokenProvider: async () => `synthetic-request-token-${++tokenReads}`,
    aiFactory: ({ token }) => ({ async run() { observedTokens.push(token); return { response: "synthetic" }; } }),
    apiHandler: async (_request, env) => {
      assert.equal(env.BUDDY_AI_CONFIGURED, true);
      await env.AI.run(VERCEL_AI_MODEL, { messages: [] });
      return Response.json({ configured: env.BUDDY_AI_CONFIGURED });
    },
  });

  assert.equal((await runtime.fetch(makeRequest("/api/health"))).status, 200);
  assert.equal((await runtime.fetch(makeRequest("/api/health"))).status, 200);
  assert.equal(tokenReads, 2);
  assert.deepEqual(observedTokens, ["synthetic-request-token-1", "synthetic-request-token-2"]);
});

test("Vercel runtime reports missing OIDC and masks database/quota failures", async () => {
  let aiFactoryCalls = 0;
  const noSecrets = createVercelRuntime({
    environment: {},
    oidcTokenProvider: async () => { throw new Error("synthetic missing request token"); },
    databaseFactory: () => ({ prepare() { throw new Error("must not access Neon"); } }),
    aiFactory: () => { aiFactoryCalls += 1; throw new Error("must not create provider"); },
  });
  const health = await body(await noSecrets.fetch(makeRequest("/api/health")));
  assert.equal(health.aiReady, false);
  assert.equal(health.databaseReady, false);
  assert.equal(health.hostedDemoOnly, true);
  assert.equal(aiFactoryCalls, 0);
  const session = await noSecrets.fetch(makeRequest("/api/session"));
  assert.equal(session.status, 200);

  const failingDb = {
    prepare() {
      return { bind() { return this; }, async all() { throw new Error("database quota reached; secret connection string omitted"); } };
    },
  };
  const withDatabaseFailure = createVercelRuntime({
    environment: { DATABASE_URL: "postgresql://synthetic.invalid/db" },
    oidcTokenProvider: async () => undefined,
    databaseFactory: () => failingDb,
  });
  const cookie = "buddy_session=123e4567-e89b-42d3-a456-426614174000";
  const response = await withDatabaseFailure.fetch(makeRequest("/api/tasks", { cookie }));
  assert.equal(response.status, 503);
  const result = await body(response);
  assert.match(result.error, /temporarily unavailable/);
  assert.doesNotMatch(JSON.stringify(result), /synthetic.invalid|quota reached/);
});
