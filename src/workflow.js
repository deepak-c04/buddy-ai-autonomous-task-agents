import { lookupWeather, searchWikipedia } from "./integrations.js";

export const MAX_GOAL_CHARS = 1_200;
export const MAX_CONTEXT_CHARS = 700;
export const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const ALLOWED_TOOLS = new Set(["public_search", "weather", "draft", "checklist", "calculator"]);
const PRIORITIES = new Set(["high", "normal", "low"]);

function cleanText(value, maxLength, label) {
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const result = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (!result || result.length > maxLength) {
    throw new Error(`${label} must be between 1 and ${maxLength} characters.`);
  }
  return result;
}

export function validateGoal(value) {
  return cleanText(value, MAX_GOAL_CHARS, "Goal");
}

export function validateContext(value) {
  if (value === undefined || value === null || value === "") return "";
  return cleanText(value, MAX_CONTEXT_CHARS, "Additional information");
}

function normalizeDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Draft input must be an object.");
  return {
    title: cleanText(input.title, 100, "Draft title"),
    body: cleanText(input.body, 1_400, "Draft body"),
  };
}

function normalizeChecklist(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Checklist input must be an object.");
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 8) {
    throw new Error("A checklist must contain between 1 and 8 items.");
  }
  return {
    items: input.items.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Each checklist item must be an object.");
      const priority = item.priority ?? "normal";
      if (!PRIORITIES.has(priority)) throw new Error("Checklist priority must be high, normal, or low.");
      return { text: cleanText(item.text, 200, "Checklist item"), priority };
    }),
  };
}

function normalizeSearch(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Search input must be an object.");
  return { query: cleanText(input.query, 160, "Search query") };
}

function normalizeWeather(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Weather input must be an object.");
  const date = input.date === undefined || input.date === null || input.date === "" ? null : input.date;
  if (date !== null && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)))) {
    throw new Error("Weather date must use YYYY-MM-DD format.");
  }
  const days = input.days ?? 3;
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new Error("Weather days must be from 1 to 7.");
  return { location: cleanText(input.location, 120, "Weather location"), date, days };
}

function normalizeCalculator(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Calculator input must be an object.");
  return { expression: cleanText(input.expression, 80, "Expression") };
}

export function normalizePlan(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The AI did not return a plan object.");
  if (!Array.isArray(value.steps) || value.steps.length < 2 || value.steps.length > 5) {
    throw new Error("A plan must have between 2 and 5 ordered steps.");
  }

  const steps = value.steps.map((step, index) => {
    if (!step || typeof step !== "object" || Array.isArray(step)) throw new Error("Each plan step must be an object.");
    if (!ALLOWED_TOOLS.has(step.tool)) throw new Error("The plan requested a tool that is not allowed.");
    let input;
    if (step.tool === "public_search") input = normalizeSearch(step.input);
    if (step.tool === "weather") input = normalizeWeather(step.input);
    if (step.tool === "draft") input = normalizeDraft(step.input);
    if (step.tool === "checklist") input = normalizeChecklist(step.input);
    if (step.tool === "calculator") input = normalizeCalculator(step.input);
    return {
      id: `step-${index + 1}`,
      title: cleanText(step.title, 100, "Step title"),
      tool: step.tool,
      input,
    };
  });

  return {
    title: cleanText(value.title, 100, "Plan title"),
    summary: cleanText(value.summary, 500, "Plan summary"),
    steps,
  };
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
  return { kind: "calculation", expression: step.input.expression, result: calculate(step.input.expression) };
}

export async function executeApprovedStep({ plan: inputPlan, stepIndex, approved, fetchImpl = fetch }) {
  if (approved !== true) throw new Error("Review and explicitly approve this plan before execution.");
  const plan = normalizePlan(inputPlan);
  if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex >= plan.steps.length) throw new Error("Step number is outside this plan.");
  const step = plan.steps[stepIndex];
  const traceId = crypto.randomUUID();
  const started = Date.now();

  try {
    const output = await runTool(step, fetchImpl);
    return {
      traceId,
      status: "done",
      step: {
        stepId: step.id,
        title: step.title,
        tool: step.tool,
        input: step.input,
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
        input: step.input,
        observation: { error: error.message },
        status: "failed",
        attempts: Number.isInteger(error.attempts) ? error.attempts : 1,
        durationMs: Math.max(0, Date.now() - started),
      },
    };
  }
}
