import { lookupWeather, searchWikipedia } from "./integrations.js";
import { MAX_WEBSITE_HTML_CHARS, renderStaticWebsite } from "./website.js";

export const MAX_GOAL_CHARS = 1_200;
export const MAX_CONTEXT_CHARS = 700;
export const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const ALLOWED_TOOLS = new Set(["public_search", "weather", "draft", "checklist", "calculator", "website"]);
const PRIORITIES = new Set(["high", "normal", "low"]);
const SIMPLE_TYPES = new Set(["string", "date", "integer", "number"]);

export const TOOL_CONTRACTS = Object.freeze({
  public_search: Object.freeze({
    inputType: "SearchQuery",
    outputType: "SearchResults",
    outputPaths: Object.freeze({ query: "string", provider: "string", "results[].title": "string", "results[].snippet": "string", "results[].url": "string" }),
  }),
  weather: Object.freeze({
    inputType: "WeatherRequest",
    outputType: "WeatherForecast",
    outputPaths: Object.freeze({ place: "string", timezone: "string", "forecast[].date": "date", "forecast[].condition": "string" }),
  }),
  draft: Object.freeze({
    inputType: "DraftRequest",
    outputType: "Draft",
    outputPaths: Object.freeze({ title: "string", body: "string", wordCount: "integer" }),
  }),
  checklist: Object.freeze({
    inputType: "ChecklistRequest",
    outputType: "Checklist",
    outputPaths: Object.freeze({ count: "integer", "items[].text": "string" }),
  }),
  calculator: Object.freeze({
    inputType: "CalculationRequest",
    outputType: "Calculation",
    outputPaths: Object.freeze({ expression: "string", result: "number" }),
  }),
  website: Object.freeze({
    inputType: "WebsiteRequest",
    outputType: "Website",
    outputPaths: Object.freeze({ title: "string", tagline: "string", html: "string" }),
  }),
});

function cleanText(value, maxLength, label) {
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const result = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (!result || result.length > maxLength) {
    throw new Error(`${label} must be between 1 and ${maxLength} characters.`);
  }
  return result;
}

function requireObjectKeys(value, requiredKeys, optionalKeys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  const allowedKeys = new Set([...requiredKeys, ...optionalKeys]);
  if (requiredKeys.some((key) => !Object.hasOwn(value, key))) throw new Error(`${label} is missing required fields.`);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) throw new Error(`${label} contains unsupported fields.`);
}

function normalizeReference(value, expectedType, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, "$ref")) return null;
  requireObjectKeys(value, ["$ref"], [], `${label} reference`);
  requireObjectKeys(value.$ref, ["stepId", "path", "type"], [], `${label} reference target`);
  const { stepId, path, type } = value.$ref;
  if (typeof stepId !== "string" || !/^step-\d+$/.test(stepId)
    || typeof path !== "string" || !/^[A-Za-z][\w]*(?:\[\d+\])?(?:\.[A-Za-z][\w]*(?:\[\d+\])?)*$/.test(path)
    || typeof type !== "string" || !SIMPLE_TYPES.has(type)) {
    throw new Error(`${label} reference is invalid.`);
  }
  if (type !== expectedType) throw new Error(`${label} reference type must be ${expectedType}.`);
  return { $ref: { stepId, path, type } };
}

function normalizeTypedField(value, type, normalizer, label) {
  const reference = normalizeReference(value, type, label);
  return reference || normalizer(value);
}

export function validateGoal(value) {
  return cleanText(value, MAX_GOAL_CHARS, "Goal");
}

export function validateContext(value) {
  if (value === undefined || value === null || value === "") return "";
  return cleanText(value, MAX_CONTEXT_CHARS, "Additional information");
}

function normalizeDraft(input) {
  requireObjectKeys(input, ["title", "body"], [], "Draft input");
  return {
    title: normalizeTypedField(input.title, "string", (value) => cleanText(value, 100, "Draft title"), "Draft title"),
    body: normalizeTypedField(input.body, "string", (value) => cleanText(value, 1_400, "Draft body"), "Draft body"),
  };
}

function normalizeChecklistItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 8) {
    throw new Error("A checklist must contain between 1 and 8 items.");
  }
  return items.map((item) => {
    requireObjectKeys(item, ["text"], ["priority"], "Checklist item");
    const priority = item.priority ?? "normal";
    if (!PRIORITIES.has(priority)) throw new Error("Checklist priority must be high, normal, or low.");
    return { text: cleanText(item.text, 200, "Checklist item"), priority };
  });
}

function normalizeChecklist(input) {
  requireObjectKeys(input, ["items"], [], "Checklist input");
  return { items: normalizeTypedField(input.items, "ChecklistItem[]", normalizeChecklistItems, "Checklist items") };
}

function normalizeSearch(input) {
  requireObjectKeys(input, ["query"], [], "Search input");
  return { query: normalizeTypedField(input.query, "string", (value) => cleanText(value, 160, "Search query"), "Search query") };
}

function normalizeWeather(input) {
  requireObjectKeys(input, ["location"], ["date", "days"], "Weather input");
  const date = input.date === undefined || input.date === null || input.date === "" ? null : normalizeTypedField(input.date, "date", (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(Date.parse(`${value}T00:00:00Z`))
      || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
      throw new Error("Weather date must use YYYY-MM-DD format.");
    }
    return value;
  }, "Weather date");
  const days = input.days === undefined ? 3 : normalizeTypedField(input.days, "integer", (value) => {
    if (!Number.isInteger(value) || value < 1 || value > 7) throw new Error("Weather days must be from 1 to 7.");
    return value;
  }, "Weather days");
  return {
    location: normalizeTypedField(input.location, "string", (value) => cleanText(value, 120, "Weather location"), "Weather location"),
    date,
    days,
  };
}

function normalizeCalculator(input) {
  requireObjectKeys(input, ["expression"], [], "Calculator input");
  return { expression: normalizeTypedField(input.expression, "string", (value) => cleanText(value, 80, "Expression"), "Expression") };
}

function normalizeWebsite(input) {
  requireObjectKeys(input, ["brief"], [], "Website input");
  return { brief: normalizeTypedField(input.brief, "string", (value) => cleanText(value, 1_400, "Website brief"), "Website brief") };
}

function normalizeToolInput(tool, input) {
  if (tool === "public_search") return normalizeSearch(input);
  if (tool === "weather") return normalizeWeather(input);
  if (tool === "draft") return normalizeDraft(input);
  if (tool === "checklist") return normalizeChecklist(input);
  if (tool === "calculator") return normalizeCalculator(input);
  if (tool === "website") return normalizeWebsite(input);
  throw new Error("The plan requested a tool that is not allowed.");
}

export function goalRequestsWebsite(goal) {
  if (typeof goal !== "string") return false;
  return /\b(?:create|build|make|generate|design|develop)\b[\s\S]{0,80}\b(?:website|web\s*site|web\s*page|webpage|landing\s+page|site)\b/i.test(goal)
    || /\b(?:website|web\s*site|web\s*page|webpage|landing\s+page)\b[\s\S]{0,80}\b(?:for|about|to\s+promote)\b/i.test(goal);
}

export function validatePlanForGoal(goal, inputPlan) {
  const plan = normalizePlan(inputPlan);
  if (!goalRequestsWebsite(goal)) return plan;
  const websiteSteps = plan.steps.filter((step) => step.tool === "website");
  if (websiteSteps.length !== 1) throw new Error("A website request needs exactly one website-generation step.");
  const websiteStep = websiteSteps[0];
  const reference = websiteStep.input.brief?.$ref;
  const copyStep = reference ? plan.steps.find((step) => step.id === reference.stepId) : null;
  if (!copyStep || copyStep.tool !== "draft" || reference.path !== "body" || reference.type !== "string"
    || !websiteStep.dependsOn.includes(copyStep.id)) {
    throw new Error("The website step must use the body from a directly dependent draft step.");
  }
  return plan;
}

function collectReferences(value, result = []) {
  if (!value || typeof value !== "object") return result;
  if (!Array.isArray(value) && Object.hasOwn(value, "$ref")) {
    result.push(value.$ref);
    return result;
  }
  for (const child of Array.isArray(value) ? value : Object.values(value)) collectReferences(child, result);
  return result;
}

function validateDependencies(steps) {
  const byId = new Map(steps.map((step) => [step.id, step]));
  for (const step of steps) {
    for (const dependency of step.dependsOn) {
      if (!byId.has(dependency)) throw new Error(`Step ${step.id} depends on an unknown step.`);
      if (dependency === step.id) throw new Error(`Step ${step.id} cannot depend on itself.`);
    }
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(stepId) {
    if (visiting.has(stepId)) throw new Error("Plan dependencies contain a cycle.");
    if (visited.has(stepId)) return;
    visiting.add(stepId);
    for (const dependency of byId.get(stepId).dependsOn) visit(dependency);
    visiting.delete(stepId);
    visited.add(stepId);
  }
  for (const step of steps) visit(step.id);

  for (const step of steps) {
    for (const reference of collectReferences(step.input)) {
      const source = byId.get(reference.stepId);
      if (!source || !step.dependsOn.includes(reference.stepId)) {
        throw new Error(`${step.id} input references must come from a declared direct dependency.`);
      }
      const canonicalPath = reference.path.replace(/\[\d+\]/g, "[]");
      const outputType = TOOL_CONTRACTS[source.tool].outputPaths[canonicalPath];
      if (outputType !== reference.type) throw new Error(`${step.id} input reference has no matching typed output.`);
    }
  }
}

export function normalizePlan(value) {
  requireObjectKeys(value, ["title", "summary", "steps"], [], "Plan");
  if (!Array.isArray(value.steps) || value.steps.length < 2 || value.steps.length > 5) {
    throw new Error("A plan must have between 2 and 5 ordered steps.");
  }

  const candidateIds = value.steps.map((step, index) => step?.id ?? `step-${index + 1}`);
  const rawSteps = value.steps.map((step, index) => {
    requireObjectKeys(step, ["title", "tool", "input"], ["id", "dependsOn", "inputType", "outputType"], "Plan step");
    const id = step.id ?? `step-${index + 1}`;
    if (typeof id !== "string" || !/^step-\d+$/.test(id)) {
      throw new Error("Plan step id is invalid.");
    }
    if (!ALLOWED_TOOLS.has(step.tool)) throw new Error("The plan requested a tool that is not allowed.");
    const contract = TOOL_CONTRACTS[step.tool];
    if ((step.inputType !== undefined && step.inputType !== contract.inputType)
      || (step.outputType !== undefined && step.outputType !== contract.outputType)) {
      throw new Error(`Step ${id} does not match the ${step.tool} tool contract.`);
    }
    const input = normalizeToolInput(step.tool, step.input);
    const dependsOn = step.dependsOn === undefined
      ? (index === 0 ? [] : [candidateIds[index - 1]])
      : step.dependsOn;
    if (!Array.isArray(dependsOn) || dependsOn.length > 4
      || dependsOn.some((dependency) => typeof dependency !== "string" || !/^step-\d+$/.test(dependency))
      || new Set(dependsOn).size !== dependsOn.length) {
      throw new Error(`Step ${id} dependencies are invalid.`);
    }
    return {
      id,
      title: cleanText(step.title, 100, "Step title"),
      tool: step.tool,
      input,
      dependsOn,
      inputType: contract.inputType,
      outputType: contract.outputType,
    };
  });

  if (new Set(rawSteps.map((step) => step.id)).size !== rawSteps.length) throw new Error("Plan step ids must be unique.");
  validateDependencies(rawSteps);

  return {
    title: cleanText(value.title, 100, "Plan title"),
    summary: cleanText(value.summary, 500, "Plan summary"),
    steps: rawSteps,
  };
}

function outputValueMatches(type, value) {
  if (type === "string") return typeof value === "string";
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "date") {
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  }
  return false;
}

function requireOutput(condition, message) {
  if (!condition) throw new Error(`Tool output does not match its declared contract: ${message}`);
}

function hasAllowedUrlHost(value, hostname) {
  try { return new URL(value).protocol === "https:" && new URL(value).hostname === hostname; } catch { return false; }
}

export function validateToolOutput(tool, output) {
  requireOutput(Boolean(TOOL_CONTRACTS[tool]), "unknown tool");
  requireOutput(output && typeof output === "object" && !Array.isArray(output), "expected an object");
  if (tool === "public_search") {
    requireOutput(output.kind === "public_search" && output.provider === "Wikipedia", "expected Wikipedia search results");
    requireOutput(typeof output.query === "string" && output.query.length <= 160, "query must be bounded text");
    requireOutput(Array.isArray(output.results) && output.results.length <= 3, "results must be a bounded array");
    requireOutput(output.results.every((row) => typeof row?.title === "string" && row.title.length <= 160
      && typeof row?.snippet === "string" && row.snippet.length <= 500
      && typeof row?.url === "string" && hasAllowedUrlHost(row.url, "en.wikipedia.org")), "result fields must match SearchResults");
    requireOutput(Number.isInteger(output.attempts) && output.attempts >= 1 && output.attempts <= 2, "attempt count is invalid");
    return output;
  }
  if (tool === "weather") {
    requireOutput(output.kind === "weather" && output.provider === "Open-Meteo", "expected an Open-Meteo forecast");
    requireOutput(typeof output.place === "string" && output.place.length <= 240 && typeof output.timezone === "string" && output.timezone.length <= 100, "place and timezone must be bounded text");
    requireOutput(Array.isArray(output.forecast) && output.forecast.length >= 1 && output.forecast.length <= 7, "forecast must be a bounded array");
    requireOutput(output.forecast.every((row) => outputValueMatches("date", row?.date)
      && (row.lowC === null || outputValueMatches("number", row.lowC))
      && (row.highC === null || outputValueMatches("number", row.highC))
      && (row.precipitationChance === null || outputValueMatches("number", row.precipitationChance))
      && typeof row.condition === "string" && row.condition.length <= 80), "forecast days must match WeatherForecast");
    requireOutput(Number.isInteger(output.attempts) && output.attempts >= 2 && output.attempts <= 4, "attempt count is invalid");
    return output;
  }
  if (tool === "draft") {
    requireOutput(output.kind === "draft" && typeof output.title === "string" && output.title.length <= 100
      && typeof output.body === "string" && output.body.length <= 1_400
      && Number.isInteger(output.wordCount) && output.wordCount === output.body.split(/\s+/).filter(Boolean).length, "draft must match Draft");
    return output;
  }
  if (tool === "website") {
    requireOutput(output.kind === "website" && typeof output.title === "string" && output.title.length <= 90
      && typeof output.tagline === "string" && output.tagline.length <= 240
      && typeof output.html === "string" && output.html.length <= MAX_WEBSITE_HTML_CHARS
      && output.html.startsWith("<!doctype html>")
      && output.html.includes("default-src 'none'; style-src 'unsafe-inline'")
      && !/<\/?(?:script|iframe|form|object|embed)\b/i.test(output.html)
      && !/<[a-z][^>]*\son[a-z]+\s*=/i.test(output.html)
      && !/<[a-z][^>]*\s(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(output.html), "website must be bounded, standalone, and script-free");
    return output;
  }
  if (tool === "checklist") {
    requireOutput(output.kind === "checklist" && Array.isArray(output.items) && output.items.length >= 1 && output.items.length <= 8
      && output.count === output.items.length
      && output.items.every((item) => typeof item?.text === "string" && item.text.length <= 200
        && PRIORITIES.has(item.priority) && typeof item.completed === "boolean"), "items must match Checklist");
    return output;
  }
  requireOutput(output.kind === "calculation" && typeof output.expression === "string" && output.expression.length <= 80
    && outputValueMatches("number", output.result) && Math.abs(output.result) <= 1_000_000_000_000
    && output.result === calculate(output.expression), "result must match Calculation");
  return output;
}

function readOutputPath(output, path) {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".");
  return parts.reduce((value, part) => value?.[part], output);
}

function resolveReferences(value, completedTraces, bindings, fieldPath) {
  if (!value || typeof value !== "object") return value;
  if (!Array.isArray(value) && Object.hasOwn(value, "$ref")) {
    const reference = value.$ref;
    const trace = completedTraces.find((item) => item.stepId === reference.stepId && item.status === "done");
    if (!trace) throw new Error(`Input ${fieldPath} is waiting for completed step ${reference.stepId}.`);
    const resolved = readOutputPath(trace.observation, reference.path);
    if (!outputValueMatches(reference.type, resolved)) throw new Error(`Input ${fieldPath} no longer matches its declared ${reference.type} output.`);
    bindings.push({ field: fieldPath, ...reference, value: resolved });
    return resolved;
  }
  if (Array.isArray(value)) return value.map((item, index) => resolveReferences(item, completedTraces, bindings, `${fieldPath}[${index}]`));
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveReferences(child, completedTraces, bindings, fieldPath ? `${fieldPath}.${key}` : key)]));
}

export function resolveToolInput(step, completedTraces = []) {
  const bindings = [];
  const resolved = resolveReferences(step.input, completedTraces, bindings, "input");
  return { input: normalizeToolInput(step.tool, resolved), bindings };
}

export function nextReadyStepIndex(inputPlan, stepStates) {
  const plan = normalizePlan(inputPlan);
  if (!Array.isArray(stepStates)) return -1;
  const stateById = new Map(stepStates.map((state) => [state.stepId, state]));
  return plan.steps.findIndex((step) => {
    const state = stateById.get(step.id);
    return state && ["pending", "running"].includes(state.status)
      && step.dependsOn.every((dependency) => stateById.get(dependency)?.status === "done");
  });
}

export function assertStepReady(inputPlan, stepStates, requestedIndex) {
  const nextIndex = nextReadyStepIndex(inputPlan, stepStates);
  if (!Number.isInteger(requestedIndex) || requestedIndex !== nextIndex) {
    throw new Error("The requested step is not the next dependency-ready step.");
  }
  return nextIndex;
}

export function calculate(expression) {
  if (typeof expression !== "string" || expression.length > 80) throw new Error("Expression must be 80 characters or fewer.");
  const compact = expression.replace(/\s+/g, "");
  if (!compact || !/^[\d.()+\-*/%]+$/.test(compact)) throw new Error("Use numbers, parentheses, and +, -, *, /, or % only.");
  const tokens = compact.match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/%]/g) ?? [];
  if (tokens.join("") !== compact || tokens.length > 60) throw new Error("That expression is not supported.");

  let cursor = 0;
  const peek = () => tokens[cursor];
  const consume = () => tokens[cursor++];

  function parseFactor() {
    if (peek() === "+") { consume(); return parseFactor(); }
    if (peek() === "-") { consume(); return -parseFactor(); }
    if (peek() === "(") {
      consume();
      const result = parseExpression();
      if (consume() !== ")") throw new Error("Missing closing parenthesis.");
      return result;
    }
    const token = consume();
    if (token === undefined || (!/^\d/.test(token) && !/^\.\d/.test(token))) throw new Error("Expected a number.");
    const number = Number(token);
    if (!Number.isFinite(number)) throw new Error("Numbers must be finite.");
    return number;
  }

  function parseTerm() {
    let result = parseFactor();
    while (["*", "/", "%"].includes(peek())) {
      const operator = consume();
      const next = parseFactor();
      if ((operator === "/" || operator === "%") && next === 0) throw new Error("Division by zero is not allowed.");
      if (operator === "*") result *= next;
      if (operator === "/") result /= next;
      if (operator === "%") result %= next;
    }
    return result;
  }

  function parseExpression() {
    let result = parseTerm();
    while (["+", "-"].includes(peek())) {
      const operator = consume();
      const next = parseTerm();
      result = operator === "+" ? result + next : result - next;
    }
    return result;
  }

  const result = parseExpression();
  if (cursor !== tokens.length) throw new Error("That expression is not supported.");
  if (!Number.isFinite(result) || Math.abs(result) > 1_000_000_000_000) throw new Error("The result is outside the supported range.");
  return Number(result.toFixed(8));
}

async function runTool(step, fetchImpl) {
  if (step.tool === "public_search") return searchWikipedia(step.input.query, fetchImpl);
  if (step.tool === "weather") return lookupWeather(step.input, fetchImpl);
  if (step.tool === "draft") {
    return { kind: "draft", title: step.input.title, body: step.input.body, wordCount: step.input.body.split(/\s+/).filter(Boolean).length };
  }
  if (step.tool === "checklist") {
    return { kind: "checklist", count: step.input.items.length, items: step.input.items.map((item) => ({ ...item, completed: false })) };
  }
  if (step.tool === "website") return renderStaticWebsite(step.input.brief);
  return { kind: "calculation", expression: step.input.expression, result: calculate(step.input.expression) };
}

export async function executeApprovedStep({ plan: inputPlan, stepIndex, approved, completedTraces = [], planRevision, fetchImpl = fetch }) {
  if (approved !== true) throw new Error("Review and explicitly approve this plan before execution.");
  const plan = normalizePlan(inputPlan);
  if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex >= plan.steps.length) throw new Error("Step number is outside this plan.");
  const step = plan.steps[stepIndex];
  const activeRevisionTraces = Number.isInteger(planRevision)
    ? completedTraces.filter((trace) => trace.revision === planRevision || (planRevision === 1 && trace.revision === undefined))
    : completedTraces;
  const completedStepIds = new Set(activeRevisionTraces.filter((trace) => trace.status === "done").map((trace) => trace.stepId));
  if (step.dependsOn.some((dependency) => !completedStepIds.has(dependency))) {
    throw new Error("Prerequisite steps must finish before this step can run.");
  }
  const traceId = crypto.randomUUID();
  const started = Date.now();
  let resolvedInput = step.input;
  let inputBindings = [];
  let toolStarted = false;

  try {
    ({ input: resolvedInput, bindings: inputBindings } = resolveToolInput(step, activeRevisionTraces));
    toolStarted = true;
    const output = validateToolOutput(step.tool, await runTool({ ...step, input: resolvedInput }, fetchImpl));
    return {
      traceId,
      status: "done",
      step: {
        stepId: step.id,
        title: step.title,
        tool: step.tool,
        input: resolvedInput,
        plannedInput: step.input,
        inputBindings,
        inputType: step.inputType,
        outputType: step.outputType,
        observation: output,
        status: "done",
        attempts: output.attempts ?? (step.tool === "public_search" || step.tool === "weather" ? 1 : 0),
        durationMs: Math.max(0, Date.now() - started),
      },
    };
  } catch (error) {
    return {
      traceId,
      status: "failed",
      retryable: false,
      error: error.message,
      step: {
        stepId: step.id,
        title: step.title,
        tool: step.tool,
        input: resolvedInput,
        plannedInput: step.input,
        inputBindings,
        inputType: step.inputType,
        outputType: step.outputType,
        observation: { error: error.message },
        status: "failed",
        attempts: Number.isInteger(error.attempts) ? error.attempts : toolStarted ? 1 : 0,
        durationMs: Math.max(0, Date.now() - started),
      },
    };
  }
}
