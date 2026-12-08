import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { calculate, executeApprovedStep, normalizePlan, validateGoal } from "../src/workflow.js";
import { handleApiRequest } from "../src/index.js";

const migration = readFileSync(new URL("../migrations/0001_tasks.sql", import.meta.url), "utf8");
const origin = "https://buddy.test";

class LocalD1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec(migration);
  }

  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...boundValues) { values = boundValues; return this; },
      first() { return db.sqlite.prepare(sql).get(...values) ?? null; },
      all() { return { results: db.sqlite.prepare(sql).all(...values) }; },
      run() {
        const result = db.sqlite.prepare(sql).run(...values);
        return { meta: { changes: Number(result.changes) } };
      },
    };
  }

  close() { this.sqlite.close(); }
}

const basePlan = {
  title: "Plan a student meetup",
  summary: "Check the location and conditions, then prepare a short invite.",
  steps: [
    { title: "Check the weather", tool: "weather", input: { location: "Hyderabad, India", date: null, days: 2 } },
    { title: "Research the venue area", tool: "public_search", input: { query: "Hyderabad public gardens" } },
    { title: "Draft an invite", tool: "draft", input: { title: "Student meetup", body: "Join us for an outdoor student meetup this Saturday." } },
  ],
};

const fallbackPlan = {
  title: "Plan with a backup source",
  summary: "Recheck the weather and prepare a safe fallback checklist.",
  steps: [
    { title: "Check weather for the fallback plan", tool: "weather", input: { location: "Hyderabad, India", date: null, days: 2 } },
    { title: "Prepare the fallback checklist", tool: "checklist", input: { items: [{ text: "Confirm an indoor venue", priority: "high" }, { text: "Tell attendees about the update", priority: "normal" }] } },
  ],
};

function makeAI(responses) {
  const calls = [];
  return {
    calls,
    binding: {
      async run(model, request) {
        calls.push({ model, request });
        const response = responses.shift();
        if (response instanceof Error) throw response;
        if (response === undefined) throw new Error("No fake AI response configured.");
        return { response: JSON.stringify(response) };
      },
    },
  };
}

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

async function read(response) { return response.json(); }

async function makeSession(env, sessionCookieValue) {
  if (sessionCookieValue) return sessionCookieValue;
  const response = await handleApiRequest(makeRequest("/api/session"), env);
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  return cookie.split(";", 1)[0];
}

async function createTask(env, cookie, goal = "Plan a student meetup outdoors in Hyderabad this Saturday.", reminderAt = null) {
  const response = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal, reminderAt },
  }), env);
  const body = await read(response);
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.task;
}

function mockLiveTools({ weatherFailure = false } = {}) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url: String(url), options });
    const parsed = new URL(url);
    if (parsed.hostname === "geocoding-api.open-meteo.com") {
      return weatherFailure
        ? Response.json({ message: "temporary outage" }, { status: 503 })
        : Response.json({ results: [{ name: "Hyderabad", admin1: "Telangana", country: "India", latitude: 17.385, longitude: 78.4867, timezone: "Asia/Kolkata" }] });
    }
    if (parsed.hostname === "api.open-meteo.com") {
      return Response.json({ timezone: "Asia/Kolkata", daily: {
        time: ["2026-12-09", "2026-12-10"], temperature_2m_min: [19, 20], temperature_2m_max: [28, 29],
        precipitation_probability_max: [10, 20], weather_code: [2, 3],
      } });
    }
    if (parsed.hostname === "en.wikipedia.org") {
      return Response.json({ query: { search: [{ title: "Hyderabad", pageid: 123, snippet: "The <b>city</b> is in Telangana &amp; India." }] } });
    }
    throw new Error(`Unexpected network host: ${parsed.hostname}`);
  };
  return { requests, fetchImpl };
}

test("goal text is bounded, trimmed, and rejects empty input", () => {
  assert.equal(validateGoal("  Make a launch plan  "), "Make a launch plan");
  assert.throws(() => validateGoal("x".repeat(1_201)), /1 and 1200 characters/);
  assert.throws(() => validateGoal("  "), /1 and 1200 characters/);
});

test("plans normalize ordered allowlisted tools and reject unknown tools", () => {
  const normalized = normalizePlan(basePlan);
  assert.deepEqual(normalized.steps.map((step) => step.id), ["step-1", "step-2", "step-3"]);
  assert.throws(() => normalizePlan({ ...basePlan, steps: [{ ...basePlan.steps[0], tool: "send_email" }, basePlan.steps[1]] }), /not allowed/);
  assert.throws(() => normalizePlan({ ...basePlan, steps: [{ ...basePlan.steps[0], input: { ...basePlan.steps[0].input, location: "" } }, basePlan.steps[1]] }), /Weather location/);
  assert.throws(() => normalizePlan({ ...basePlan, hiddenAction: "send_email" }), /unsupported fields/);
  assert.throws(() => normalizePlan({ ...basePlan, steps: [{ ...basePlan.steps[0], hiddenAction: "send_email" }, ...basePlan.steps.slice(1)] }), /unsupported fields/);
  assert.throws(() => normalizePlan({ ...basePlan, steps: [{ ...basePlan.steps[0], input: { ...basePlan.steps[0].input, hiddenAction: "send_email" } }, ...basePlan.steps.slice(1)] }), /unsupported fields/);
  assert.throws(() => normalizePlan({ ...basePlan, steps: [{ title: "Checklist", tool: "checklist", input: { items: [{ text: "Pack water", hiddenAction: "send_email" }] } }, basePlan.steps[1]] }), /unsupported fields/);
});

test("Workers AI falls back once when its primary response fails plan schema validation", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const invalidPlan = {
    ...basePlan,
    hiddenAction: "send_email",
  };
  const ai = makeAI([invalidPlan, fallbackPlan]);
  const env = { DB: db, AI_MODEL: "test-primary-model", AI: ai.binding };
  const cookie = await makeSession(env);
  const task = await createTask(env, cookie, "Plan an outdoor meetup in Hyderabad.");

  assert.equal(task.status, "pending");
  assert.equal(task.model, "@cf/zai-org/glm-4.7-flash");
  assert.equal(ai.calls.length, 2);
  assert.equal(ai.calls[0].model, "test-primary-model");
  assert.equal(ai.calls[0].request.response_format.type, "json_object");
  assert.equal(ai.calls[1].model, "@cf/zai-org/glm-4.7-flash");
  assert.equal("response_format" in ai.calls[1].request, false);
});

test("the opt-in local Ollama route stays on loopback and does not call Workers AI", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  let localCalls = 0;
  const env = {
    DB: db,
    BUDDY_LOCAL_AI_URL: "http://127.0.0.1:11434/api/chat",
    BUDDY_LOCAL_AI_MODEL: "qwen3.5:9b",
  };
  assert.equal(env.AI, undefined);
  const cookie = await makeSession(env);
  const localFetch = async (url, options) => {
    localCalls += 1;
    assert.equal(new URL(url).hostname, "127.0.0.1");
    assert.equal(new URL(url).port, "11434");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "qwen3.5:9b");
    assert.equal(body.format, "json");
    assert.equal(body.think, false);
    return Response.json({ model: body.model, message: { role: "assistant", content: JSON.stringify(basePlan) } });
  };
  const response = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: "Plan a local AI demo meetup." },
  }), env, localFetch);
  const body = await read(response);
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.match(body.task.model, /Ollama · qwen3\.5:9b/);
  assert.equal(localCalls, 1);
  assert.equal(env.AI, undefined, "the local call succeeded without a Workers AI binding");
});

test("calculator handles precedence without eval and rejects unsafe expressions", () => {
  assert.equal(calculate("(12 + 3) * 4 / 2"), 30);
  assert.equal(calculate("-5 + 2 * 3"), 1);
  assert.throws(() => calculate("1 / 0"), /Division by zero/);
  assert.throws(() => calculate("process.exit()"), /only/);
});

test("a tool step requires approval and returns its actual bounded observation", async () => {
  await assert.rejects(() => executeApprovedStep({ plan: basePlan, stepIndex: 0, approved: false }), /explicitly approve/);
  const outcome = await executeApprovedStep({ plan: basePlan, stepIndex: 2, approved: true });
  assert.equal(outcome.status, "done");
  assert.equal(outcome.step.observation.kind, "draft");
  assert.equal(outcome.step.observation.wordCount, 9);
  assert.equal(outcome.step.input.title, "Student meetup");
  assert.ok(outcome.traceId);
});

test("session cookie is secure and D1-backed tasks persist through ordered approved real tool calls", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const ai = makeAI([basePlan]);
  const env = { DB: db, AI_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", AI: ai.binding };
  const cookie = await makeSession(env);
  const reminderAt = new Date(Date.now() + 60_000).toISOString();
  const task = await createTask(env, cookie, undefined, reminderAt);

  assert.equal(ai.calls.length, 1);
  assert.equal(ai.calls[0].model, env.AI_MODEL);
  assert.equal(ai.calls[0].request.response_format.type, "json_object");
  assert.equal(task.status, "pending");
  assert.equal(task.model, env.AI_MODEL);
  assert.equal(task.revision, 1);
  assert.equal(task.steps.length, 3);

  const editedPlan = {
    ...task.plan,
    title: "Edited meetup plan",
    steps: [task.plan.steps[1], task.plan.steps[0], task.plan.steps[2]],
  };
  let response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/save-plan`, { method: "POST", cookie, body: { revision: task.revision, plan: editedPlan } }), env);
  let body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.task.plan.title, "Edited meetup plan");
  assert.equal(body.task.plan.steps[0].tool, "public_search");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, { method: "POST", cookie, body: { revision: task.revision, stepIndex: 1 } }), env);
  assert.equal(response.status, 409, "step execution cannot skip ahead");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, { method: "POST", cookie, body: { revision: task.revision, approved: false } }), env);
  assert.equal(response.status, 400, "approval must be explicit");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, { method: "POST", cookie, body: { revision: task.revision, approved: true } }), env);
  body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.task.status, "approved");

  const tools = mockLiveTools();
  for (let stepIndex = 0; stepIndex < editedPlan.steps.length; stepIndex += 1) {
    response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
      method: "POST", cookie, body: { revision: task.revision, stepIndex },
    }), env, tools.fetchImpl);
    body = await read(response);
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.trace.position, stepIndex);
    if (stepIndex === 0) {
      assert.equal(body.trace.observation.provider, "Wikipedia");
      assert.match(body.trace.observation.results[0].snippet, /city is in Telangana & India/);
    }
    if (stepIndex === 1) {
      assert.equal(body.trace.observation.provider, "Open-Meteo");
      assert.equal(body.trace.observation.place, "Hyderabad, Telangana, India");
      assert.equal(body.trace.observation.forecast.length, 2);
    }
  }
  assert.equal(body.task.status, "done");
  assert.deepEqual(body.task.steps.map((step) => step.status), ["done", "done", "done"]);
  assert.equal(body.task.traces.length, 3);
  assert.equal(tools.requests.length, 3, "Wikipedia and the two Open-Meteo endpoints were called with bounded fetches");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}` , { cookie }), env);
  body = await read(response);
  assert.equal(body.task.status, "done");
  assert.equal(body.task.traces.length, 3, "tool observations survive a fresh D1 read");
  assert.equal(body.task.reminderAt, reminderAt);

  db.sqlite.prepare("UPDATE tasks SET reminder_at = ? WHERE id = ?").run(new Date(Date.now() - 1_000).toISOString(), task.id);
  response = await handleApiRequest(makeRequest("/api/reminders/claim", { method: "POST", cookie, body: {} }), env);
  body = await read(response);
  assert.equal(body.reminders.length, 1);
  assert.equal(body.reminders[0].id, task.id);
  response = await handleApiRequest(makeRequest("/api/reminders/claim", { method: "POST", cookie, body: {} }), env);
  assert.equal((await read(response)).reminders.length, 0, "a reminder is claimed once");

  const otherCookie = await makeSession(env);
  response = await handleApiRequest(makeRequest("/api/tasks", { cookie: otherCookie }), env);
  assert.deepEqual((await read(response)).tasks, [], "another browser session cannot list this task");
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}`, { cookie: otherCookie }), env);
  assert.equal(response.status, 404, "another browser session cannot read the task");
});

test("tool failure is traced, retried once, and produces a replacement plan requiring approval", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const failurePlan = {
    ...basePlan,
    steps: [basePlan.steps[0], basePlan.steps[2]],
  };
  const ai = makeAI([failurePlan, fallbackPlan]);
  const env = { DB: db, AI: ai.binding };
  const cookie = await makeSession(env);
  const task = await createTask(env, cookie, "Plan a meetup and check the weather.");
  let response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, { method: "POST", cookie, body: { revision: 1, approved: true } }), env);
  assert.equal(response.status, 200);

  const failingTools = mockLiveTools({ weatherFailure: true });
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, { method: "POST", cookie, body: { revision: 1, stepIndex: 0 } }), env, failingTools.fetchImpl);
  const body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.trace.status, "failed");
  assert.equal(body.trace.attempts, 2);
  assert.equal(body.autoReplanned, true);
  assert.match(body.recoveryNote, /Review and approve/);
  assert.equal(body.task.status, "pending");
  assert.equal(body.task.revision, 2);
  assert.equal(body.task.autoReplans, 1);
  assert.equal(body.task.planHistory[0].status, "failed");
  assert.equal(body.task.traces[0].observation.error.includes("one retry"), true);
  assert.equal(ai.calls.length, 2);

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, { method: "POST", cookie, body: { revision: 2, approved: true } }), env);
  assert.equal(response.status, 200);
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, { method: "POST", cookie, body: { revision: 2, stepIndex: 0 } }), env, failingTools.fetchImpl);
  const secondFailure = await read(response);
  assert.equal(response.status, 200);
  assert.equal(secondFailure.trace.status, "failed");
  assert.equal(secondFailure.autoReplanned, false);
  assert.equal(secondFailure.task.status, "failed");
  assert.equal(secondFailure.task.revision, 2);
  assert.equal(secondFailure.task.autoReplans, 1);
  assert.equal(ai.calls.length, 2, "AI is not called for a second automatic replan");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, { method: "POST", cookie, body: { revision: 2, stepIndex: 0 } }), env, failingTools.fetchImpl);
  assert.equal(response.status, 409, "replanned work cannot run before a new approval");
});

test("new information creates a versioned pending plan and cross-origin writes are rejected", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const ai = makeAI([basePlan, fallbackPlan]);
  const env = { DB: db, AI: ai.binding };
  const cookie = await makeSession(env);
  const task = await createTask(env, cookie);

  let response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/replan`, {
    method: "POST", cookie, body: { revision: 1, context: "The meetup is indoors now; keep an outdoor backup." },
  }), env);
  let body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.task.revision, 2);
  assert.equal(body.task.status, "pending");
  assert.match(body.task.context, /indoors now/);
  assert.equal(body.task.planHistory.length, 1);
  assert.equal(body.task.planHistory[0].revision, 1);

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/save-plan`, {
    method: "POST", cookie, requestOrigin: "https://attacker.test", body: { revision: 2, plan: fallbackPlan },
  }), env);
  assert.equal(response.status, 403);

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}`, { method: "DELETE", cookie }), env);
  assert.equal(response.status, 200);
  assert.equal((await read(response)).deleted, true);
});

test("clarification is stored before a plan, and bounded JSON is required", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const ai = makeAI([{ clarification: "Which city and date should I use?" }, basePlan]);
  const env = { DB: db, AI: ai.binding };
  const cookie = await makeSession(env);
  const task = await createTask(env, cookie, "Plan an outdoor student meetup.");
  assert.equal(task.status, "needs_clarification");
  assert.equal(task.clarification, "Which city and date should I use?");
  assert.equal(task.steps.length, 0);

  let response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/replan`, {
    method: "POST", cookie, body: { revision: 0, context: "Hyderabad, India, on 2026-12-12." },
  }), env);
  const body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.task.status, "pending");
  assert.equal(body.task.revision, 1);
  assert.equal(body.task.steps.length, 3);

  response = await handleApiRequest(new Request(`${origin}/api/plan`, {
    method: "POST", headers: { origin, cookie, "content-type": "text/plain" }, body: "{}",
  }), env);
  assert.equal(response.status, 400);
});
