const form = document.querySelector("#goal-form");
const goalInput = document.querySelector("#goal");
const reminderInput = document.querySelector("#remind-at");
const charCount = document.querySelector("#char-count");
const planButton = document.querySelector("#plan-button");
const notice = document.querySelector("#notice");
const planSection = document.querySelector("#plan-section");
const resultsSection = document.querySelector("#results-section");
const approveCheck = document.querySelector("#approve-check");
const runButton = document.querySelector("#run-button");
const historyList = document.querySelector("#history-list");
const promptChips = [...document.querySelectorAll(".prompt-chip")];
const voiceButton = document.querySelector("#voice-button");
const voiceButtonLabel = document.querySelector("#voice-button-label");
const voiceStatus = document.querySelector("#voice-status");
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

let activeTask = null;
let isExecuting = false;
let reminderTimer = null;
let hostedDemoOnly = false;
let hostedDemoGoal = "";
let storageProvider = "persistent task database";
let voiceRecognition = null;
let voicePrefix = "";
let voiceTranscript = "";
let voiceHadError = false;
let autoWebsiteVoiceCommand = false;

function goalRequestsWebsite(goal) {
  return /\b(?:create|build|make|generate|design|develop)\b[\s\S]{0,80}\b(?:website|web\s*site|web\s*page|webpage|landing\s+page|site)\b/i.test(goal)
    || /\b(?:website|web\s*site|web\s*page|webpage|landing\s+page)\b[\s\S]{0,80}\b(?:for|about|to\s+promote)\b/i.test(goal);
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setNotice(message = "", kind = "info") {
  notice.textContent = message;
  notice.dataset.kind = kind;
  notice.hidden = !message;
}

function setVoiceButtonState(listening) {
  voiceButton.setAttribute("aria-pressed", String(listening));
  voiceButtonLabel.textContent = listening ? "Stop listening" : "Speak your goal";
  voiceButton.setAttribute("aria-label", listening ? "Stop voice input" : "Speak your goal");
}

function configureVoiceInput() {
  if (hostedDemoOnly) {
    voiceButton.disabled = true;
    voiceButtonLabel.textContent = "Voice disabled in hosted sample";
    voiceStatus.textContent = "Voice input is off for the hosted sample. Use Buddy's local preview for dictation.";
    return;
  }
  if (!SpeechRecognition) {
    voiceButton.disabled = true;
    voiceButtonLabel.textContent = "Voice unavailable";
    voiceStatus.textContent = "This browser does not support speech recognition. Type your goal instead.";
    return;
  }
  voiceButton.disabled = false;
  setVoiceButtonState(false);
  voiceStatus.textContent = "Your browser may send audio to its speech service. Buddy receives the transcript for planning; website requests auto-start a plan, and tools still need approval.";
}

function startVoiceInput() {
  if (hostedDemoOnly || !SpeechRecognition) return;
  if (voiceRecognition) {
    voiceStatus.textContent = "Stopping speech input…";
    voiceRecognition.stop();
    return;
  }

  voicePrefix = goalInput.value.trim();
  voiceTranscript = "";
  voiceHadError = false;
  try {
    const recognition = new SpeechRecognition();
    voiceRecognition = recognition;
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    setVoiceButtonState(true);
    voiceStatus.textContent = "Starting microphone access…";

    recognition.onstart = () => {
      voiceStatus.textContent = "Listening… say your goal, then tap Stop listening or pause.";
    };
    recognition.onresult = (event) => {
      const results = Array.from(event.results || []);
      const finalParts = results.filter((result) => result.isFinal).map((result) => result[0]?.transcript?.trim()).filter(Boolean);
      const interimParts = results.filter((result) => !result.isFinal).map((result) => result[0]?.transcript?.trim()).filter(Boolean);
      voiceTranscript = finalParts.join(" ").replace(/\s+/g, " ").trim();
      if (voiceTranscript) {
        goalInput.value = [voicePrefix, voiceTranscript].filter(Boolean).join(" ").slice(0, goalInput.maxLength || 1200);
        goalInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
      voiceStatus.textContent = interimParts.length
        ? `Listening: ${interimParts.join(" ")}`
        : voiceTranscript && goalRequestsWebsite([voicePrefix, voiceTranscript].filter(Boolean).join(" "))
          ? "Website command recognized. Finish speaking to start its editable plan; tools still need approval."
          : voiceTranscript ? "Speech recognized. Review the goal before submitting." : "Listening…";
    };
    recognition.onerror = (event) => {
      voiceHadError = true;
      const messages = {
        "not-allowed": "Microphone or speech permission was denied. Check your browser settings.",
        "service-not-allowed": "The browser denied access to its speech-recognition service.",
        "no-speech": "No speech was detected. Tap the mic and try again.",
        "audio-capture": "No microphone is available to the browser.",
        network: "The browser speech service is unavailable. Try again or type your goal.",
        aborted: "Voice input was stopped.",
      };
      voiceStatus.textContent = messages[event.error] || "Voice input could not start. Try again or type your goal.";
    };
    recognition.onend = () => {
      voiceRecognition = null;
      setVoiceButtonState(false);
      if (voiceHadError) return;
      if (!voiceTranscript) {
        voiceStatus.textContent = "No speech was transcribed. Tap the mic to try again or type your goal.";
        return;
      }
      if (goalRequestsWebsite(goalInput.value)) {
        autoWebsiteVoiceCommand = true;
        voiceStatus.textContent = "Website command recognized. Buddy is preparing an editable plan; nothing will run before your approval.";
        form.requestSubmit(planButton);
      } else {
        voiceStatus.textContent = "Speech added to your goal. Review or edit it, then make your plan.";
      }
    };
    recognition.start();
  } catch {
    voiceRecognition = null;
    setVoiceButtonState(false);
    voiceStatus.textContent = "Voice input could not start. Check microphone permission or type your goal.";
  }
}

function setExecutionMessage(message = "", kind = "info") {
  const target = document.querySelector("#execution-message");
  target.textContent = message;
  target.dataset.kind = kind;
}

async function request(path, options = {}) {
  let response;
  try { response = await fetch(path, { credentials: "same-origin", ...options }); }
  catch (error) {
    if (error instanceof TypeError) {
      throw new Error("Buddy could not reach its local server. Confirm the Buddy server is running, then reload this page.");
    }
    throw error;
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

function postJson(path, payload) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function statusLabel(status) {
  return String(status || "pending").replaceAll("_", " ").toUpperCase();
}

function statusClass(status) {
  return `status-${status || "pending"}`;
}

function shortDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function planFromEditor() {
  if (!activeTask?.plan) throw new Error("There is no plan to save.");
  const steps = [...document.querySelectorAll("#plan-steps .editable-step")].map((row) => {
    let input;
    try { input = JSON.parse(row.querySelector(".step-input").value); } catch { throw new Error("Each step input must be valid JSON."); }
    return {
      id: row.dataset.stepId,
      title: row.querySelector(".step-title-input").value,
      tool: row.querySelector(".step-tool-select").value,
      dependsOn: row.querySelector(".step-dependencies").value.split(/[\s,]+/).filter(Boolean),
      input,
    };
  });
  return {
    title: document.querySelector("#plan-title-edit").value,
    summary: document.querySelector("#plan-summary-edit").value,
    steps,
  };
}

function createEditableStep(step, index, total, locked) {
  const row = make("li", `editable-step ${statusClass(activeTask.steps[index]?.status)}`);
  row.dataset.stepId = step.id;
  const head = make("div", "editable-step-head");
  head.append(make("span", "step-index", String(index + 1).padStart(2, "0")));
  const title = document.createElement("input");
  title.className = "step-title-input";
  title.value = step.title;
  title.maxLength = 100;
  title.setAttribute("aria-label", `Step ${index + 1} title`);
  title.disabled = locked;
  head.append(title);

  const stepStatus = make("span", `state-pill step-state ${statusClass(activeTask.steps[index]?.status)}`, statusLabel(activeTask.steps[index]?.status));
  head.append(stepStatus);
  const controls = make("div", "step-order-controls");
  const up = make("button", "icon-button move-step", "↑");
  up.type = "button";
  up.setAttribute("aria-label", `Move step ${index + 1} up`);
  up.disabled = locked || index === 0;
  up.addEventListener("click", () => moveStep(index, -1));
  const down = make("button", "icon-button move-step", "↓");
  down.type = "button";
  down.setAttribute("aria-label", `Move step ${index + 1} down`);
  down.disabled = locked || index === total - 1;
  down.addEventListener("click", () => moveStep(index, 1));
  controls.append(up, down);
  head.append(controls);

  const toolRow = make("div", "step-editor-fields");
  const toolLabel = make("label", "edit-label", "Tool");
  const tool = document.createElement("select");
  tool.className = "step-tool-select";
  tool.setAttribute("aria-label", `Step ${index + 1} tool`);
  tool.disabled = locked;
  for (const value of ["public_search", "weather", "checklist", "draft", "calculator", "website"]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    option.selected = value === step.tool;
    tool.append(option);
  }
  toolLabel.append(tool);
  const inputLabel = make("label", "edit-label", "Tool input · JSON");
  const input = document.createElement("textarea");
  input.className = "step-input";
  input.value = JSON.stringify(step.input, null, 2);
  input.rows = 3;
  input.spellcheck = false;
  input.setAttribute("aria-label", `Step ${index + 1} tool input JSON`);
  input.disabled = locked;
  inputLabel.append(input);
  const dependencyLabel = make("label", "edit-label", "Depends on · step IDs (blank means none)");
  const dependencies = document.createElement("input");
  dependencies.className = "step-dependencies";
  dependencies.value = (step.dependsOn || []).join(", ");
  dependencies.setAttribute("aria-label", `Step ${index + 1} dependencies`);
  dependencies.disabled = locked;
  dependencyLabel.append(dependencies);
  const contract = make("p", "step-contract", `${step.id || `step-${index + 1}`} · ${step.inputType || step.tool} → ${step.outputType || "validated output"}`);
  toolRow.append(toolLabel, inputLabel, dependencyLabel, contract);
  row.append(head, toolRow);
  return row;
}

function moveStep(index, amount) {
  try {
    const plan = planFromEditor();
    const next = index + amount;
    if (next < 0 || next >= plan.steps.length) return;
    [plan.steps[index], plan.steps[next]] = [plan.steps[next], plan.steps[index]];
    activeTask = { ...activeTask, plan: { ...activeTask.plan, ...plan } };
    renderTask(activeTask, { scroll: false });
  } catch (error) { setExecutionMessage(error.message, "error"); }
}

function renderPlan(task) {
  const locked = task.status !== "pending" || isExecuting || hostedDemoOnly;
  const needsClarification = task.status === "needs_clarification";
  document.querySelector("#plan-section .section-kicker").textContent = needsClarification ? "ONE QUICK CLARIFICATION" : "YOUR PLAN IS READY";
  document.querySelector("#plan-heading").textContent = needsClarification
    ? "One detail will make this plan useful."
    : hostedDemoOnly ? "Review the fictional sample plan." : "Review and edit every step.";
  document.querySelector(".ai-pill").textContent = needsClarification ? "WAITING FOR DETAILS" : "PLANNED WITH LIVE AI";
  document.querySelector("#plan-title-edit").value = task.plan?.title || "";
  document.querySelector("#plan-summary-edit").value = task.plan?.summary || "";
  document.querySelector("#plan-id").textContent = `TASK ${task.id.slice(0, 8).toUpperCase()}`;
  document.querySelector("#plan-model").textContent = task.model ? `AI · ${task.model}` : "Awaiting details";
  document.querySelector("#plan-revision").textContent = task.revision ? `Plan revision ${task.revision}` : "Clarification needed";
  const pill = document.querySelector("#task-status-pill");
  pill.textContent = statusLabel(task.status);
  pill.className = `state-pill ${statusClass(task.status)}`;

  const list = document.querySelector("#plan-steps");
  list.replaceChildren();
  (task.plan?.steps || []).forEach((step, index) => list.append(createEditableStep(step, index, task.plan.steps.length, locked)));
  document.querySelector("#plan-title-label").hidden = needsClarification;
  document.querySelector("#plan-title-edit").hidden = needsClarification;
  document.querySelector("#plan-summary-label").hidden = needsClarification;
  document.querySelector("#plan-summary-edit").hidden = needsClarification;
  list.hidden = needsClarification;
  document.querySelector("#plan-title-edit").disabled = locked;
  document.querySelector("#plan-summary-edit").disabled = locked;
  document.querySelector("#save-plan").disabled = locked;
  document.querySelector("#save-plan").hidden = hostedDemoOnly;
  document.querySelector("#cancel-plan").disabled = ["done", "cancelled"].includes(task.status) || isExecuting;
  document.querySelector("#approve-check").disabled = task.status !== "pending" || isExecuting;
  runButton.disabled = !approveCheck.checked || task.status !== "pending" || isExecuting;
  runButton.querySelector("span:first-child").textContent = task.status === "running" ? "Running approved steps…" : "Approve plan & run";

  const clarificationBox = document.querySelector("#clarification-box");
  clarificationBox.hidden = !needsClarification;
  document.querySelector("#clarification-question").textContent = task.clarification || "Add the missing detail so Buddy can make a useful plan.";
  document.querySelector("#clarification-input").disabled = hostedDemoOnly;
  document.querySelector("#clarification-submit").hidden = hostedDemoOnly;
  document.querySelector(".approval-check").hidden = task.status === "needs_clarification";
  document.querySelector(".approval-box").hidden = needsClarification;

  const history = document.querySelector("#revision-history");
  history.hidden = !(task.planHistory || []).length;
  const historyContent = document.querySelector("#revision-history-content");
  historyContent.replaceChildren();
  for (const revision of task.planHistory || []) {
    const row = make("p", "revision-entry", `Revision ${revision.revision} · ${revision.plan?.title || revision.clarification || revision.status} · ${revision.status}`);
    historyContent.append(row);
  }
}

function renderTraces(task) {
  const cards = document.querySelector("#result-cards");
  cards.replaceChildren();
  for (const trace of task.traces || []) {
    const card = make("article", `result-card ${statusClass(trace.status)}`);
    const heading = make("div", "result-card-head");
    const position = Number.isInteger(trace.position) ? trace.position : (task.traces || []).indexOf(trace);
    heading.append(make("span", "step-index", String(position + 1).padStart(2, "0")));
    heading.append(make("strong", "", trace.title));
    heading.append(make("span", `state-pill ${statusClass(trace.status)}`, statusLabel(trace.status)));
    card.append(heading);
    const body = make("div", "result-card-body");
    const observation = trace.observation || {};
    if (observation.kind === "draft") {
      body.append(make("strong", "result-draft-title", observation.title));
      body.append(make("p", "result-draft-body", observation.body));
      const copy = make("button", "copy-button", "Copy draft");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(observation.body); copy.textContent = "Copied"; } catch { copy.textContent = "Clipboard unavailable"; }
      });
      body.append(copy);
    } else if (observation.kind === "website") {
      body.append(make("p", "website-preview-note", "In-app website preview · script-free · not published"));
      const preview = document.createElement("iframe");
      preview.className = "website-preview-frame";
      preview.title = `${observation.title} website preview`;
      preview.loading = "lazy";
      preview.referrerPolicy = "no-referrer";
      preview.setAttribute("sandbox", "");
      preview.srcdoc = observation.html;
      body.append(preview);
      const download = make("button", "copy-button", "Download website HTML");
      download.type = "button";
      download.addEventListener("click", () => {
        const blobUrl = URL.createObjectURL(new Blob([observation.html], { type: "text/html;charset=utf-8" }));
        const link = document.createElement("a");
        const filename = observation.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "buddy-website";
        link.href = blobUrl;
        link.download = `${filename}.html`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1_000);
      });
      body.append(download);
    } else if (observation.kind === "checklist") {
      const items = make("ul", "check-items");
      observation.items.forEach((item) => {
        const li = make("li", "check-item");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.setAttribute("aria-label", `Mark complete: ${item.text}`);
        li.append(check, make("span", "", item.text), make("span", "priority", item.priority));
        items.append(li);
      });
      body.append(items);
    } else if (observation.kind === "calculation") {
      body.append(make("span", "calc-result", String(observation.result)), make("span", "calc-expression", observation.expression));
    } else if (observation.kind === "public_search") {
      for (const result of observation.results || []) {
        const item = make("p", "search-result");
        const link = document.createElement("a");
        link.href = result.url;
        link.target = "_blank";
        link.rel = "noreferrer";
        link.textContent = result.title;
        item.append(link, document.createTextNode(` — ${result.snippet}`));
        body.append(item);
      }
      body.append(make("p", "tool-note", observation.note || ""));
    } else if (observation.kind === "weather") {
      body.append(make("strong", "result-draft-title", `${observation.place} · ${observation.timezone}`));
      for (const day of observation.forecast || []) {
        body.append(make("p", "forecast-row", `${day.date} · ${day.condition} · ${day.lowC ?? "—"}–${day.highC ?? "—"}°C · rain ${day.precipitationChance ?? "—"}%`));
      }
      body.append(make("p", "tool-note", observation.note || observation.attribution || ""));
    } else if (observation.error) {
      body.append(make("p", "error-observation", observation.error));
    } else {
      body.append(make("p", "tool-note", "The tool completed without a text result."));
    }
    const details = make("details", "trace-details");
    details.append(make("summary", "", `Actual tool trace · ${trace.tool} · ${trace.durationMs} ms · ${trace.attempts} attempt(s)`));
    details.append(make("pre", "", JSON.stringify({ inputType: trace.inputType, outputType: trace.outputType, plannedInput: trace.plannedInput, input: trace.input, inputBindings: trace.inputBindings, observation: trace.observation, status: trace.status }, null, 2)));
    card.append(body, details);
    cards.append(card);
  }
  document.querySelector("#trace-meta").textContent = `${(task.traces || []).length} recorded tool call(s) · updated ${shortDate(task.updatedAt)}`;
  document.querySelector("#results-summary").textContent = task.status === "done"
    ? "The approved plan finished. Check each observation below."
    : task.status === "failed"
      ? "A tool step failed. Buddy saved the observation and recovery options."
      : "Buddy saved each step as it ran.";
  document.querySelector("#complete-mark").textContent = task.status === "done" ? "✓" : task.status === "failed" ? "!" : "·";
  document.querySelector("#complete-mark").className = `complete-mark ${statusClass(task.status)}`;
  resultsSection.hidden = !(task.traces || []).length;
  const replanBox = document.querySelector("#replan-box");
  replanBox.hidden = hostedDemoOnly || ["done", "cancelled"].includes(task.status) || isExecuting;
}

function renderTask(task, { scroll = false } = {}) {
  activeTask = task;
  if (task.plan || task.status === "needs_clarification") {
    planSection.hidden = false;
    renderPlan(task);
  } else {
    planSection.hidden = true;
  }
  renderTraces(task);
  if (scroll) (task.traces?.length ? resultsSection : planSection).scrollIntoView({ behavior: "smooth", block: "start" });
}

async function saveCurrentPlan() {
  if (!activeTask) return;
  let plan;
  try { plan = planFromEditor(); } catch (error) { setExecutionMessage(error.message, "error"); throw error; }
  const { task } = await postJson(`/api/tasks/${activeTask.id}/save-plan`, { revision: activeTask.revision, plan });
  approveCheck.checked = false;
  renderTask(task);
  setExecutionMessage("Edits saved to this task. Review them, then approve to run.");
  return task;
}

async function refreshHistory() {
  const { tasks } = await request("/api/tasks");
  historyList.replaceChildren();
  document.querySelector("#history-count").textContent = `${tasks.length} saved`;
  if (!tasks.length) {
    historyList.append(make("p", "history-empty", "Your approved plans and tool traces will appear here."));
    return;
  }
  for (const task of tasks) {
    const row = make("article", "history-row");
    const open = make("button", "history-open");
    open.type = "button";
    open.disabled = isExecuting;
    open.append(make("span", `state-pill ${statusClass(task.status)}`, statusLabel(task.status)), make("strong", "", task.title));
    open.append(make("span", "history-goal", task.goal));
    open.append(make("span", "history-meta", `${task.steps.length} steps · ${shortDate(task.updatedAt)}`));
    open.addEventListener("click", () => loadTask(task.id));
    const remove = make("button", "icon-button history-delete", "×");
    remove.type = "button";
    remove.disabled = isExecuting || ["approved", "running"].includes(task.status);
    remove.setAttribute("aria-label", `Delete task: ${task.title}`);
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await request(`/api/tasks/${task.id}`, { method: "DELETE" });
        if (activeTask?.id === task.id) {
          activeTask = null;
          planSection.hidden = true;
          resultsSection.hidden = true;
        }
        await refreshHistory();
      } catch (error) { setNotice(error.message, "error"); remove.disabled = false; }
    });
    row.append(open, remove);
    historyList.append(row);
  }
}

async function loadTask(id) {
  try {
    const { task } = await request(`/api/tasks/${id}`);
    approveCheck.checked = false;
    renderTask(task, { scroll: true });
    setExecutionMessage(`Loaded from ${storageProvider} task history.`);
  } catch (error) { setNotice(error.message, "error"); }
}

async function claimReminders() {
  try {
    const { reminders } = await postJson("/api/reminders/claim", {});
    if (!reminders.length) return;
    const banner = document.querySelector("#reminder-banner");
    const message = document.querySelector("#reminder-message");
    message.replaceChildren();
    message.append(make("strong", "", `${reminders.length} task reminder${reminders.length === 1 ? "" : "s"} due`));
    for (const reminder of reminders) message.append(make("span", "", `${reminder.title} · ${reminder.goal}`));
    banner.hidden = false;
    if ("Notification" in window && Notification.permission === "granted") {
      reminders.forEach((reminder) => new Notification(`Buddy reminder: ${reminder.title}`, { body: reminder.goal }));
    }
  } catch {
    // A reminder check should not interrupt planning when the browser is offline.
  }
}

async function initialize() {
  await request("/api/session");
  const health = await request("/api/health");
  storageProvider = health.storageProvider || "persistent task database";
  const aiProvider = health.aiProvider || "server-side AI";
  hostedDemoOnly = health.hostedDemoOnly === true;
  configureVoiceInput();
  if (hostedDemoOnly) {
    hostedDemoGoal = String(health.demoGoal || "");
    goalInput.value = hostedDemoGoal;
    goalInput.readOnly = true;
    reminderInput.disabled = true;
    document.querySelector(".reminder-field").hidden = true;
    document.querySelector(".input-hint").textContent = "Hosted preview is locked to the built-in fictional student meetup.";
    document.querySelector("#plan-button span:first-child").textContent = "Plan safe sample";
    promptChips.forEach((chip) => { chip.hidden = true; });
    const disclosure = document.querySelector("#hosted-data-notice");
    disclosure.textContent = health.hostedDataNotice || disclosure.textContent;
  } else {
    document.querySelector("#hosted-data-notice").hidden = true;
  }
  goalInput.dispatchEvent(new Event("input"));
  document.querySelector("#history-kicker").textContent = `SAVED IN ${storageProvider.toUpperCase()}`;
  document.querySelector("#privacy-copy").textContent = hostedDemoOnly
    ? `Only the built-in fictional sample can be sent to ${aiProvider}. NVIDIA may log its prompt and response. The sample task trace is saved in ${storageProvider} for this secure browser session.`
    : `Goals and traces are saved to ${storageProvider} for this secure browser session. ${aiProvider} receives your goal; approved lookup terms go to their listed public sources.`;
  document.querySelector("#ai-provider-label").textContent = aiProvider;
  await refreshHistory();
  await claimReminders();
  reminderTimer = window.setInterval(claimReminders, 30_000);
}

goalInput.addEventListener("input", () => { charCount.textContent = `${goalInput.value.length} / 1200`; });
voiceButton.addEventListener("click", startVoiceInput);
promptChips.forEach((chip) => chip.addEventListener("click", () => {
  goalInput.value = chip.dataset.prompt;
  goalInput.dispatchEvent(new Event("input"));
  goalInput.focus();
}));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (voiceRecognition) {
    voiceStatus.textContent = "Stop voice input and review the transcript before making your plan.";
    voiceRecognition.stop();
    return;
  }
  setNotice();
  planButton.disabled = true;
  planButton.querySelector("span:first-child").textContent = "Thinking…";
  try {
    const payload = hostedDemoOnly
      ? { goal: hostedDemoGoal }
      : { goal: goalInput.value, reminderAt: reminderInput.value || null };
    const { task } = await postJson("/api/plan", payload);
    approveCheck.checked = false;
    renderTask(task, { scroll: true });
    setExecutionMessage(task.status === "needs_clarification" ? "Answer the question below, then review the new plan." : task.plan?.steps.some((step) => step.tool === "website")
      ? "Website plan ready. Edit the copy, then approve to generate a local preview and downloadable HTML. Nothing will be published."
      : "Plan ready. Edit the ordered steps, then approve before the tools run.");
    await refreshHistory();
  } catch (error) {
    setNotice(error.message, "error");
    if (autoWebsiteVoiceCommand) voiceStatus.textContent = error.message;
  } finally {
    autoWebsiteVoiceCommand = false;
    planButton.disabled = false;
    planButton.querySelector("span:first-child").textContent = hostedDemoOnly ? "Plan safe sample" : "Make my plan";
  }
});

document.querySelector("#save-plan").addEventListener("click", async () => {
  try { await saveCurrentPlan(); await refreshHistory(); } catch (error) { setNotice(error.message, "error"); }
});

approveCheck.addEventListener("change", () => { runButton.disabled = !approveCheck.checked || activeTask?.status !== "pending" || isExecuting; });

runButton.addEventListener("click", async () => {
  if (!activeTask || !approveCheck.checked || activeTask.status !== "pending" || isExecuting) return;
  isExecuting = true;
  runButton.disabled = true;
  try {
    let task = activeTask;
    if (!hostedDemoOnly) {
      const editedPlan = planFromEditor();
      const saved = await postJson(`/api/tasks/${activeTask.id}/save-plan`, { revision: activeTask.revision, plan: editedPlan });
      task = saved.task;
    }
    approveCheck.checked = false;
    renderTask(task);
    const approved = await postJson(`/api/tasks/${task.id}/approve`, { revision: task.revision, approved: true });
    task = approved.task;
    renderTask(task);
    setExecutionMessage("Approval saved. Running one step at a time; each actual tool observation is recorded below.");

    let executedSteps = 0;
    while (executedSteps < task.plan.steps.length) {
      const index = task.nextStepIndex;
      if (!Number.isInteger(index)) break;
      task = {
        ...task,
        status: "running",
        steps: task.steps.map((step, stepIndex) => stepIndex === index ? { ...step, status: "running" } : step),
      };
      renderTask(task);
      const result = await postJson(`/api/tasks/${task.id}/execute-step`, { revision: task.revision, stepIndex: index });
      task = result.task;
      renderTask(task);
      if (result.autoReplanned) {
        setExecutionMessage(result.recoveryNote, "info");
        break;
      }
      if (result.trace?.status === "failed") {
        setExecutionMessage(result.recoveryNote || "This step failed. Review the observation or add information to replan.", "error");
        break;
      }
      executedSteps += 1;
      setExecutionMessage(task.status === "done" ? "All dependency-ready steps finished. Review the recorded observations." : `Step ${index + 1} finished. Continuing with the next dependency-ready step…`);
    }
  } catch (error) {
    setExecutionMessage(error.message, "error");
    if (activeTask) {
      try { const { task } = await request(`/api/tasks/${activeTask.id}`); renderTask(task); } catch {}
    }
  } finally {
    isExecuting = false;
    if (activeTask) renderTask(activeTask);
    runButton.disabled = !approveCheck.checked || activeTask?.status !== "pending";
    await refreshHistory().catch(() => {});
  }
});

document.querySelector("#clarification-submit").addEventListener("click", async () => {
  const answer = document.querySelector("#clarification-input").value.trim();
  if (!activeTask || !answer) { setExecutionMessage("Add the missing detail first.", "error"); return; }
  try {
    const result = await postJson(`/api/tasks/${activeTask.id}/replan`, { revision: activeTask.revision, context: answer });
    document.querySelector("#clarification-input").value = "";
    renderTask(result.task, { scroll: true });
    setExecutionMessage(result.task.status === "needs_clarification" ? result.task.clarification : "New plan saved. Review and approve before it runs.");
    await refreshHistory();
  } catch (error) { setExecutionMessage(error.message, "error"); }
});

document.querySelector("#replan-button").addEventListener("click", async () => {
  const context = document.querySelector("#replan-input").value.trim();
  if (!activeTask || !context) { setExecutionMessage("Add the new information before replanning.", "error"); return; }
  try {
    const { task } = await postJson(`/api/tasks/${activeTask.id}/replan`, { revision: activeTask.revision, context });
    document.querySelector("#replan-input").value = "";
    approveCheck.checked = false;
    renderTask(task, { scroll: true });
    setExecutionMessage(task.status === "needs_clarification" ? task.clarification : "Replacement plan ready. Review it and approve again before any tool runs.");
    await refreshHistory();
  } catch (error) { setExecutionMessage(error.message, "error"); }
});

document.querySelector("#new-task").addEventListener("click", () => {
  activeTask = null;
  goalInput.value = hostedDemoOnly ? hostedDemoGoal : "";
  reminderInput.value = "";
  goalInput.dispatchEvent(new Event("input"));
  approveCheck.checked = false;
  planSection.hidden = true;
  resultsSection.hidden = true;
  setNotice();
  goalInput.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

document.querySelector("#cancel-plan").addEventListener("click", async () => {
  if (!activeTask) return;
  try {
    const result = await request(`/api/tasks/${activeTask.id}`, { method: "DELETE" });
    activeTask = null;
    planSection.hidden = true;
    resultsSection.hidden = true;
    setNotice(`Deleted task ${result.id.slice(0, 8)} from this browser session.`);
    await refreshHistory();
  } catch (error) { setNotice(error.message, "error"); }
});

document.querySelector("#enable-notifications").addEventListener("click", async () => {
  if (!("Notification" in window)) { setNotice("This browser does not support notifications. In-app reminders still work while Buddy is open."); return; }
  const permission = await Notification.requestPermission();
  setNotice(permission === "granted" ? "Browser alerts enabled for due reminders while Buddy is open." : "Browser alerts were not enabled. In-app reminders will still appear while Buddy is open.");
});

document.querySelector("#dismiss-reminders").addEventListener("click", () => { document.querySelector("#reminder-banner").hidden = true; });

window.addEventListener("beforeunload", () => { if (reminderTimer) window.clearInterval(reminderTimer); });

initialize().catch((error) => {
  setNotice(`Buddy could not start a saved browser session: ${error.message}`, "error");
  document.querySelector("#history-count").textContent = "Unavailable";
});
