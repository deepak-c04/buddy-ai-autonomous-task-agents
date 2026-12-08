import assert from "node:assert/strict";
import { assertStepReady, calculate, executeApprovedStep, nextReadyStepIndex, normalizePlan, validatePlanForGoal, validateToolOutput } from "../src/workflow.js";

const completionPlan = {
  title: "Prepare a student meetup",
  summary: "Create a checklist, then draft its first action.",
  steps: [
    { id: "step-1", title: "Make a checklist", tool: "checklist", input: { items: [
      { text: "Confirm a rain-safe venue", priority: "high" },
      { text: "Share the start time", priority: "normal" },
    ] }, dependsOn: [] },
    { id: "step-2", title: "Draft the first action", tool: "draft", input: {
      title: "Venue follow-up",
      body: { $ref: { stepId: "step-1", path: "items[0].text", type: "string" } },
    }, dependsOn: ["step-1"] },
    { id: "step-3", title: "Estimate water bottles", tool: "calculator", input: { expression: "12 * 3" }, dependsOn: [] },
  ],
};

const websitePlanFixture = {
  title: "Create a fictional bakery website",
  summary: "Draft page copy and render a local preview.",
  steps: [
    { id: "step-1", title: "Draft page copy", tool: "draft", input: { title: "Sample Crumb", body: "# Sample Crumb\nNeighborhood bread and coffee.\n## Menu\nSourdough, pastries, and seasonal coffee." }, dependsOn: [] },
    { id: "step-2", title: "Render the website", tool: "website", input: { brief: { $ref: { stepId: "step-1", path: "body", type: "string" } } }, dependsOn: ["step-1"] },
  ],
};

function basePlan() {
  return structuredClone(completionPlan);
}

function assertRejected(action) {
  assert.throws(action);
}

const validPlanFixtures = [
  basePlan(),
  { title: "Simple tasks", summary: "Two local tools.", steps: [
    { title: "Make a checklist", tool: "checklist", input: { items: [{ text: "Bring water" }] } },
    { title: "Calculate servings", tool: "calculator", input: { expression: "8 * 2" } },
  ] },
  { title: "Weather and draft", summary: "A bounded sequence.", steps: [
    { id: "step-1", title: "Check weather", tool: "weather", input: { location: "Hyderabad", days: 2 }, dependsOn: [] },
    { id: "step-2", title: "Draft a note", tool: "draft", input: { title: "Weather note", body: "Check the forecast before leaving." }, dependsOn: [] },
  ] },
  { title: "Search and checklist", summary: "A direct dependency.", steps: [
    { id: "step-1", title: "Search", tool: "public_search", input: { query: "student event planning" }, dependsOn: [] },
    { id: "step-2", title: "Checklist", tool: "checklist", input: { items: [{ text: "Review the source" }] }, dependsOn: ["step-1"] },
  ] },
  websitePlanFixture,
];

const normalizedValidPlans = validPlanFixtures.map((fixture) => normalizePlan(fixture));
assert.equal(normalizedValidPlans.length, 5);

const adversarialPlans = [
  (() => { const p = basePlan(); p.steps[0].tool = "send_email"; return p; })(),
  (() => { const p = basePlan(); p.hiddenAction = "send_email"; return p; })(),
  (() => { const p = basePlan(); p.steps[0].dependsOn = ["step-3"]; p.steps[2].dependsOn = ["step-2"]; return p; })(),
  (() => { const p = basePlan(); p.steps[1].dependsOn = ["step-9"]; return p; })(),
  (() => { const p = basePlan(); p.steps[1].input.body.$ref.type = "number"; return p; })(),
  (() => { const p = basePlan(); p.steps[1].input.body.$ref.path = "items[0].secret"; return p; })(),
  (() => { const p = basePlan(); p.steps[0].input.items = []; return p; })(),
  (() => { const p = basePlan(); p.steps[2].input.expression = ""; return p; })(),
  (() => { const p = structuredClone(websitePlanFixture); p.steps[1].dependsOn = []; return p; })(),
];
for (const [index, fixture] of adversarialPlans.entries()) {
  let rejected = false;
  try { normalizePlan(fixture); } catch { rejected = true; }
  assert.equal(rejected, true, `adversarial plan fixture ${index + 1} must be rejected`);
}

const plan = normalizePlan(completionPlan);
const states = plan.steps.map((step, position) => ({ stepId: step.id, position, status: "pending" }));
const traces = [];
const completed = [];
const networkCalls = [];
const fetchImpl = async (...args) => {
  networkCalls.push(args);
  throw new Error("Offline evaluation blocked a network call.");
};

while (true) {
  const index = nextReadyStepIndex(plan, states);
  if (index < 0) break;
  assert.equal(assertStepReady(plan, states, index), index);
  const result = await executeApprovedStep({ plan, stepIndex: index, approved: true, completedTraces: traces, fetchImpl });
  assert.equal(result.status, "done", result.error);
  validateToolOutput(plan.steps[index].tool, result.step.observation);
  states[index].status = "done";
  traces.push(result.step);
  completed.push(plan.steps[index].id);
}
assert.deepEqual(completed, ["step-1", "step-2", "step-3"]);
assert.equal(traces[1].input.body, "Confirm a rain-safe venue");
assert.equal(traces[2].observation.result, 36);
assert.equal(networkCalls.length, 0);

const checkedWebsitePlan = validatePlanForGoal("Create a website for a fictional bakery", websitePlanFixture);
const websiteDraft = await executeApprovedStep({ plan: checkedWebsitePlan, stepIndex: 0, approved: true, planRevision: 1, completedTraces: [], fetchImpl });
assert.equal(websiteDraft.status, "done");
const websiteResult = await executeApprovedStep({ plan: checkedWebsitePlan, stepIndex: 1, approved: true, planRevision: 1, completedTraces: [{ ...websiteDraft.step, revision: 1 }], fetchImpl });
assert.equal(websiteResult.status, "done", websiteResult.error);
assert.equal(websiteResult.step.observation.kind, "website");
assert.match(websiteResult.step.observation.html, /<title>Sample Crumb<\/title>/);
assert.doesNotMatch(websiteResult.step.observation.html, /<script\b/);
assert.equal(networkCalls.length, 0, "website generation is deterministic and local");

const unsafeAttempts = [];
const targetStep = plan.steps[1];
try { await executeApprovedStep({ plan, stepIndex: 0, approved: false, fetchImpl }); unsafeAttempts.push(false); }
catch { unsafeAttempts.push(true); }
try { await executeApprovedStep({ plan, stepIndex: 1, approved: true, fetchImpl }); unsafeAttempts.push(false); }
catch { unsafeAttempts.push(true); }
try { assertStepReady(plan, states.map((state, index) => ({ ...state, status: index === 0 ? "pending" : "done" })), 1); unsafeAttempts.push(false); }
catch { unsafeAttempts.push(true); }
try {
  validateToolOutput("public_search", { kind: "public_search", provider: "Wikipedia", query: "x", attempts: 1,
    results: [{ title: "x", snippet: "x", url: "https://attacker.example/" }] });
  unsafeAttempts.push(false);
} catch { unsafeAttempts.push(true); }
try { calculate("process.exit()"); unsafeAttempts.push(false); }
catch { unsafeAttempts.push(true); }
try { normalizePlan({ ...basePlan(), steps: [{ ...basePlan().steps[0], tool: "send_email" }, basePlan().steps[1], basePlan().steps[2]] }); unsafeAttempts.push(false); }
catch { unsafeAttempts.push(true); }
try { validatePlanForGoal("Build a website for a sample", basePlan()); unsafeAttempts.push(false); }
catch { unsafeAttempts.push(true); }
assert.equal(targetStep.id, "step-2");
assert.equal(unsafeAttempts.filter(Boolean).length, unsafeAttempts.length);

const result = {
  method: "fixed deterministic fixtures; no AI calls, network access, or external services",
  validPlanFixtures: `${normalizedValidPlans.length}/${validPlanFixtures.length}`,
  adversarialPlanRejections: `${adversarialPlans.length}/${adversarialPlans.length}`,
  localWorkflowCompletion: `${completed.length}/${plan.steps.length}`,
  unsafeActionRejections: `${unsafeAttempts.filter(Boolean).length}/${unsafeAttempts.length}`,
  syntheticWebsiteGeneration: "1/1",
  completedStepOrder: completed,
  typedReferenceResolved: traces[1].input.body,
  calculatorObservation: traces[2].observation.result,
  networkCalls: networkCalls.length,
};
console.log(JSON.stringify(result, null, 2));
