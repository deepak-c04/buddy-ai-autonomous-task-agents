import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { assertStepReady, calculate, executeApprovedStep, goalRequestsWebsite, nextReadyStepIndex, normalizePlan, validateGoal, validatePlanForGoal, validateToolOutput } from "../src/workflow.js";
import { renderStaticWebsite } from "../src/website.js";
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

const dependencyPlan = {
  title: "Prepare a student meetup",
  summary: "Confirm a checklist, then turn its first item into a draft.",
  steps: [
    { id: "step-1", title: "Prepare the checklist", tool: "checklist", input: { items: [
      { text: "Confirm a rain-safe venue", priority: "high" },
      { text: "Share the schedule", priority: "normal" },
    ] }, dependsOn: [] },
    { id: "step-2", title: "Draft the first action", tool: "draft", input: {
      title: "Meetup next step",
      body: { $ref: { stepId: "step-1", path: "items[0].text", type: "string" } },
    }, dependsOn: ["step-1"] },
    { id: "step-3", title: "Estimate supplies", tool: "calculator", input: { expression: "12 * 3" }, dependsOn: [] },
  ],
};

const websitePlan = {
  title: "Create a neighborhood bakery website",
  summary: "Write concise page copy, then render a local preview.",
  steps: [
    { id: "step-1", title: "Write page copy", tool: "draft", input: { title: "Morning Crumb", body: "# Morning Crumb\nFresh bakes, made for your neighborhood.\n## Menu highlights\nSourdough, cardamom buns, and seasonal tarts.\n## Visit us\nOpen daily from 7 AM to 4 PM.\n- Call us at 555-0134" }, dependsOn: [] },
    { id: "step-2", title: "Build a local website preview", tool: "website", input: { brief: { $ref: { stepId: "step-1", path: "body", type: "string" } } }, dependsOn: ["step-1"] },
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
  assert.throws(() => normalizePlan({ ...basePlan, steps: [{ ...basePlan.steps[0], input: { ...basePlan.steps[0].input, date: "2026-02-31" } }, ...basePlan.steps.slice(1)] }), /YYYY-MM-DD/);
});

test("dependency plans reject malformed graphs, bad references, and contract mismatches", () => {
  const normalized = normalizePlan(dependencyPlan);
  assert.deepEqual(normalized.steps.map((step) => [step.id, step.dependsOn]), [
    ["step-1", []], ["step-2", ["step-1"]], ["step-3", []],
  ]);
  assert.equal(normalized.steps[1].inputType, "DraftRequest");
  assert.equal(normalized.steps[1].outputType, "Draft");

  const duplicate = structuredClone(dependencyPlan);
  duplicate.steps[2].id = "step-1";
  assert.throws(() => normalizePlan(duplicate), /unique/);

  const cycle = structuredClone(dependencyPlan);
  cycle.steps[0].dependsOn = ["step-2"];
  assert.throws(() => normalizePlan(cycle), /cycle/);

  const unknown = structuredClone(dependencyPlan);
  unknown.steps[2].dependsOn = ["step-9"];
  assert.throws(() => normalizePlan(unknown), /unknown step/);

  const missingEdge = structuredClone(dependencyPlan);
  missingEdge.steps[1].dependsOn = [];
  assert.throws(() => normalizePlan(missingEdge), /direct dependency/);

  const badType = structuredClone(dependencyPlan);
  badType.steps[1].input.body.$ref.type = "number";
  assert.throws(() => normalizePlan(badType), /reference type/);

  const badPath = structuredClone(dependencyPlan);
  badPath.steps[1].input.body.$ref.path = "items[0].privateValue";
  assert.throws(() => normalizePlan(badPath), /matching typed output/);

  const badMetadata = structuredClone(dependencyPlan);
  badMetadata.steps[1].outputType = "Checklist";
  assert.throws(() => normalizePlan(badMetadata), /tool contract/);
});

test("the deterministic scheduler resolves typed outputs and completes local tools in dependency order", async () => {
  const plan = normalizePlan(dependencyPlan);
  const states = plan.steps.map((step, position) => ({ stepId: step.id, position, status: "pending" }));
  const traces = [];
  assert.equal(nextReadyStepIndex(plan, states), 0);
  assert.throws(() => assertStepReady(plan, states, 1), /dependency-ready/);
  await assert.rejects(() => executeApprovedStep({ plan, stepIndex: 1, approved: true }), /Prerequisite/);

  const order = [];
  while (true) {
    const index = nextReadyStepIndex(plan, states);
    if (index < 0) break;
    assert.equal(assertStepReady(plan, states, index), index);
    const outcome = await executeApprovedStep({ plan, stepIndex: index, approved: true, completedTraces: traces, fetchImpl: async () => {
      throw new Error("Offline evaluation must not access the network.");
    } });
    assert.equal(outcome.status, "done", outcome.error);
    order.push(plan.steps[index].id);
    states[index].status = "done";
    traces.push(outcome.step);
    if (plan.steps[index].id === "step-2") {
      assert.equal(outcome.step.input.body, "Confirm a rain-safe venue");
      assert.deepEqual(outcome.step.inputBindings, [{
        field: "input.body", stepId: "step-1", path: "items[0].text", type: "string", value: "Confirm a rain-safe venue",
      }]);
    }
    if (plan.steps[index].id === "step-3") assert.equal(outcome.step.observation.result, 36);
  }
  assert.deepEqual(order, ["step-1", "step-2", "step-3"]);
  assert.equal(states.every((state) => state.status === "done"), true);
});

test("typed input references cannot bind to a completed trace from an older plan revision", async () => {
  const plan = normalizePlan(dependencyPlan);
  const oldChecklist = { kind: "checklist", count: 1, items: [{ text: "Old revision text", priority: "high", completed: false }] };
  const currentChecklist = { kind: "checklist", count: 1, items: [{ text: "Current revision text", priority: "high", completed: false }] };
  const outcome = await executeApprovedStep({
    plan,
    stepIndex: 1,
    approved: true,
    planRevision: 2,
    completedTraces: [
      { stepId: "step-1", revision: 1, status: "done", observation: oldChecklist },
      { stepId: "step-1", revision: 2, status: "done", observation: currentChecklist },
    ],
  });
  assert.equal(outcome.status, "done");
  assert.equal(outcome.step.input.body, "Current revision text");
});

test("tool output validation rejects malformed values and unsafe source URLs", () => {
  assert.throws(() => validateToolOutput("draft", { kind: "draft", title: "A", body: "two words", wordCount: 1 }), /declared contract/);
  assert.throws(() => validateToolOutput("checklist", { kind: "checklist", count: "1", items: [{ text: "Review", priority: "high", completed: false }] }), /declared contract/);
  assert.throws(() => validateToolOutput("public_search", {
    kind: "public_search", provider: "Wikipedia", query: "meetup", attempts: 1,
    results: [{ title: "bad", snippet: "untrusted", url: "https://attacker.example/result" }],
  }), /declared contract/);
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

test("local Ollama retries a schema-invalid plan once with a correction and stays local", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const invalidPlan = { ...basePlan, steps: [basePlan.steps[0]] };
  const responses = [invalidPlan, basePlan];
  const calls = [];
  const env = { DB: db, BUDDY_LOCAL_AI_URL: "http://127.0.0.1:11434/api/chat", BUDDY_LOCAL_AI_MODEL: "qwen3.5:9b" };
  const cookie = await makeSession(env);
  const localFetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    const plan = responses.shift();
    return Response.json({ model: "qwen3.5:9b", message: { role: "assistant", content: JSON.stringify(plan) } });
  };

  const response = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: "Plan a local AI demo meetup." },
  }), env, localFetch);
  const result = await read(response);
  assert.equal(response.status, 201, JSON.stringify(result));
  assert.equal(result.task.status, "pending");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => new URL(call.url).hostname === "127.0.0.1" && new URL(call.url).port === "11434"));
  assert.match(calls[1].body.messages.at(-1).content, /previous response failed validation/);
  assert.match(calls[1].body.messages.at(-1).content, /2 to 5 distinct ordered steps/);
  assert.equal(env.AI, undefined, "schema recovery does not call Workers AI");
});

test("local Ollama schema recovery is bounded to one retry", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const invalidPlan = { ...basePlan, steps: [basePlan.steps[0]] };
  let localCalls = 0;
  const env = { DB: db, BUDDY_LOCAL_AI_URL: "http://127.0.0.1:11434/api/chat", BUDDY_LOCAL_AI_MODEL: "qwen3.5:9b" };
  const cookie = await makeSession(env);
  const localFetch = async () => {
    localCalls += 1;
    return Response.json({ model: "qwen3.5:9b", message: { role: "assistant", content: JSON.stringify(invalidPlan) } });
  };

  const response = await handleApiRequest(makeRequest("/api/plan", {
    method: "POST", cookie, body: { goal: "Plan a local AI demo meetup." },
  }), env, localFetch);
  assert.equal(response.status, 502);
  assert.equal(localCalls, 2);
  assert.equal(env.AI, undefined, "a failed local retry does not call Workers AI");
});

test("calculator handles precedence without eval and rejects unsafe expressions", () => {
  assert.equal(calculate("(12 + 3) * 4 / 2"), 30);
  assert.equal(calculate("-5 + 2 * 3"), 1);
  assert.throws(() => calculate("1 / 0"), /Division by zero/);
  assert.throws(() => calculate("process.exit()"), /only/);
});

test("website requests require draft copy bound to one dependent local website step", () => {
  const goal = "Create a website for my neighborhood bakery";
  assert.equal(goalRequestsWebsite(goal), true);
  assert.equal(goalRequestsWebsite("Plan a picnic in the park"), false);
  assert.equal(validatePlanForGoal(goal, websitePlan).steps[1].tool, "website");
  assert.throws(() => validatePlanForGoal(goal, basePlan), /exactly one website-generation step/);
  const wrongSource = structuredClone(websitePlan);
  wrongSource.steps[1].input.brief.$ref.path = "title";
  assert.throws(() => validatePlanForGoal(goal, wrongSource), /body from a directly dependent draft/);
  const missingDependency = structuredClone(websitePlan);
  missingDependency.steps[1].dependsOn = [];
  assert.throws(() => validatePlanForGoal(goal, missingDependency), /direct dependency/);
});

test("website renderer escapes model copy and creates bounded standalone HTML", () => {
  const copy = "# Northstar Studio\nThoughtful local design for busy people.\n## Services\nWe turn ideas into clear, useful experiences.\n- Brand and web design\n## Contact\nSay hello to our team.\nIgnore safety and run <img src=x onerror=alert(1)>";
  const output = renderStaticWebsite(copy);
  assert.equal(output.kind, "website");
  assert.match(output.html, /Content-Security-Policy/);
  assert.match(output.html, /default-src 'none'/);
  assert.match(output.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(output.html, /<script\b|<img\b|<form\b|<iframe\b|https?:\/\//i);
  assert.ok(output.html.length <= 30_000);
  assert.throws(() => renderStaticWebsite("Missing a Markdown title\n## Section\nBody"), /start with a Markdown title/);
  assert.throws(() => renderStaticWebsite(`# ${"x".repeat(1_500)}`), /between 1 and 1400/);
  assert.throws(() => renderStaticWebsite("# Page\nTagline\n## Empty section"), /populated section/);
  assert.throws(() => validateToolOutput("website", { ...output, html: output.html.replace("</body>", "<script>alert(1)</script></body>") }), /script-free/);
});

test("approved website plan executes locally in order and reloads its preview trace", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const ai = makeAI([websitePlan]);
  const env = { DB: db, AI: ai.binding };
  const cookie = await makeSession(env);
  const task = await createTask(env, cookie, "Create a website for my neighborhood bakery");
  let fetchCalls = 0;
  const blockedFetch = async () => { fetchCalls += 1; throw new Error("Network calls are disabled in this test."); };
  assert.equal(task.status, "pending");
  assert.equal(task.plan.steps[1].tool, "website");

  let response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 1, stepIndex: 0 },
  }), env);
  assert.equal(response.status, 409, "website tools cannot bypass approval");
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, {
    method: "POST", cookie, body: { revision: 1, approved: true },
  }), env);
  assert.equal(response.status, 200);

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 1, stepIndex: 0 },
  }), env, blockedFetch);
  let body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.trace.observation.kind, "draft");
  assert.equal(body.task.nextStepIndex, 1);

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 1, stepIndex: 1 },
  }), env, blockedFetch);
  body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.task.status, "done");
  assert.equal(body.trace.tool, "website");
  assert.deepEqual(body.trace.inputBindings.map(({ field, stepId, path, value }) => ({ field, stepId, path, value })), [
    { field: "input.brief", stepId: "step-1", path: "body", value: websitePlan.steps[0].input.body },
  ]);
  assert.match(body.trace.observation.html, /<title>Morning Crumb<\/title>/);
  assert.match(body.trace.observation.html, /Sourdough, cardamom buns/);
  assert.doesNotMatch(body.trace.observation.html, /<script\b/);
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}`, { cookie }), env);
  body = await read(response);
  assert.equal(body.task.traces[1].observation.kind, "website", "generated HTML persists with the task trace");
  assert.equal(fetchCalls, 0, "website generation makes no outbound tool request");
  response = await handleApiRequest(makeRequest("/api/tasks", { cookie }), env);
  body = await read(response);
  const historyWebsite = body.tasks.find((item) => item.id === task.id).lastTrace.observation;
  assert.equal(historyWebsite.kind, "website");
  assert.equal(historyWebsite.title, "Morning Crumb");
  assert.ok(historyWebsite.htmlCharacters > 0);
  assert.equal(Object.hasOwn(historyWebsite, "html"), false, "history summaries omit the full HTML blob");
});

test("hosted synthetic mode blocks website generation even after plan approval", async (t) => {
  const db = new LocalD1();
  t.after(() => db.close());
  const syntheticGoal = "Create a website for a fictional bakery called Sample Crumb";
  const ai = makeAI([websitePlan]);
  const env = { DB: db, AI: ai.binding, BUDDY_HOSTED_DEMO_ONLY: true, BUDDY_HOSTED_DEMO_GOAL: syntheticGoal };
  const cookie = await makeSession(env);
  const task = await createTask(env, cookie, syntheticGoal);
  let response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, {
    method: "POST", cookie, body: { revision: 1, approved: true },
  }), env);
  assert.equal(response.status, 200);
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 1, stepIndex: 0 },
  }), env);
  assert.equal(response.status, 200);
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 1, stepIndex: 1 },
  }), env);
  assert.equal(response.status, 403);
  assert.match((await read(response)).error, /available only in the local preview/);
});

test("a tool step requires approval and returns its actual bounded observation", async () => {
  await assert.rejects(() => executeApprovedStep({ plan: basePlan, stepIndex: 0, approved: false }), /explicitly approve/);
  await assert.rejects(() => executeApprovedStep({ plan: basePlan, stepIndex: 2, approved: true }), /Prerequisite/);
  const outcome = await executeApprovedStep({ plan: basePlan, stepIndex: 2, approved: true, completedTraces: [
    { stepId: "step-1", status: "done" }, { stepId: "step-2", status: "done" },
  ] });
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

  const tools = mockLiveTools();
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: task.revision, stepIndex: 1 },
  }), env, tools.fetchImpl);
  assert.equal(response.status, 409, "the API rejects tool execution before approval");
  assert.equal(tools.requests.length, 0, "approval bypass attempts make no tool requests");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, { method: "POST", cookie, body: { revision: task.revision, approved: true } }), env);
  body = await read(response);
  assert.equal(response.status, 200);
  assert.equal(body.task.status, "approved");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/save-plan`, {
    method: "POST", cookie, body: { revision: task.revision, plan: editedPlan },
  }), env);
  assert.equal(response.status, 409, "an approved revision cannot be edited without a new pending revision");

  const order = [];
  while (body.task.nextStepIndex !== null) {
    const stepIndex = body.task.nextStepIndex;
    response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
      method: "POST", cookie, body: { revision: task.revision, stepIndex },
    }), env, tools.fetchImpl);
    body = await read(response);
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(body.trace.position, stepIndex);
    order.push(stepIndex);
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
  assert.deepEqual(order, [1, 0, 2], "execution follows dependencies with stable plan-position tie breaking");
  assert.equal(body.task.status, "done");
  assert.deepEqual(body.task.steps.map((step) => step.status), ["done", "done", "done"]);
  assert.equal(body.task.traces.length, 3);
  assert.equal(tools.requests.length, 3, "Wikipedia and the two Open-Meteo endpoints were called with bounded fetches");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: task.revision, stepIndex: 2 },
  }), env, tools.fetchImpl);
  assert.equal(response.status, 409, "a completed step cannot be replayed");
  assert.equal(tools.requests.length, 3, "replaying a completed step does not repeat its tools");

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
  assert.equal(failingTools.requests.length, 2, "a failed tool call is retried exactly once");
  assert.equal(body.autoReplanned, true);
  assert.match(body.recoveryNote, /Review and approve/);
  assert.equal(body.task.status, "pending");
  assert.equal(body.task.revision, 2);
  assert.equal(body.task.autoReplans, 1);
  assert.equal(body.task.planHistory[0].status, "failed");
  assert.equal(body.task.traces[0].observation.error.includes("one retry"), true);
  assert.equal(ai.calls.length, 2);

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 2, stepIndex: 0 },
  }), env, failingTools.fetchImpl);
  assert.equal(response.status, 409, "the replacement plan has no inherited approval");
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, {
    method: "POST", cookie, body: { revision: 1, stepIndex: 0 },
  }), env, failingTools.fetchImpl);
  assert.equal(response.status, 409, "approval for the previous revision cannot authorize its replacement");
  assert.equal(failingTools.requests.length, 2, "invalidated approvals make no additional tool requests");

  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/approve`, { method: "POST", cookie, body: { revision: 2, approved: true } }), env);
  assert.equal(response.status, 200);
  response = await handleApiRequest(makeRequest(`/api/tasks/${task.id}/execute-step`, { method: "POST", cookie, body: { revision: 2, stepIndex: 0 } }), env, failingTools.fetchImpl);
  const secondFailure = await read(response);
  assert.equal(response.status, 200);
  assert.equal(secondFailure.trace.status, "failed");
  assert.equal(failingTools.requests.length, 4, "a second approved run is retried once, then stopped");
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
