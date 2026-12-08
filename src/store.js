const TASK_FIELDS = `id, session_id, goal, context, status, plan_json, model_name, clarification, plan_history_json,
  revision, step_states_json, traces_json, reminder_at, reminder_sent_at,
  auto_replans, created_at, updated_at, version`;

function parseJson(value, fallback, label) {
  if (value === null || value === undefined || value === "") return fallback;
  try { return JSON.parse(value); } catch { throw new Error(`Saved ${label} data could not be read.`); }
}

export function decodeTask(row) {
  if (!row) return null;
  return {
    id: row.id,
    goal: row.goal,
    context: row.context || "",
    status: row.status,
    plan: parseJson(row.plan_json, null, "plan"),
    model: row.model_name,
    clarification: row.clarification,
    planHistory: parseJson(row.plan_history_json, [], "plan history"),
    revision: row.revision,
    steps: parseJson(row.step_states_json, [], "step"),
    traces: parseJson(row.traces_json, [], "trace"),
    reminderAt: row.reminder_at,
    reminderSentAt: row.reminder_sent_at,
    autoReplans: row.auto_replans,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    version: row.version,
  };
}

export function encodeTask(task) {
  return {
    id: task.id,
    session_id: task.sessionId,
    goal: task.goal,
    context: task.context || "",
    status: task.status,
    plan_json: task.plan ? JSON.stringify(task.plan) : null,
    model_name: task.model || null,
    clarification: task.clarification || null,
    plan_history_json: JSON.stringify(task.planHistory || []),
    revision: task.revision,
    step_states_json: JSON.stringify(task.steps || []),
    traces_json: JSON.stringify(task.traces || []),
    reminder_at: task.reminderAt || null,
    reminder_sent_at: task.reminderSentAt || null,
    auto_replans: task.autoReplans || 0,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
    version: task.version || 1,
  };
}

export async function getTask(db, id, sessionId) {
  const row = await db.prepare(`SELECT ${TASK_FIELDS} FROM tasks WHERE id = ? AND session_id = ? LIMIT 1`).bind(id, sessionId).first();
  return decodeTask(row);
}

export async function listTasks(db, sessionId, limit = 20) {
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  const result = await db.prepare(`SELECT ${TASK_FIELDS} FROM tasks WHERE session_id = ? ORDER BY updated_at DESC LIMIT ?`).bind(sessionId, safeLimit).all();
  return (result.results || []).map(decodeTask);
}

export async function createTask(db, task) {
  const row = encodeTask(task);
  return db.prepare(`INSERT INTO tasks (${TASK_FIELDS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(row.id, row.session_id, row.goal, row.context, row.status, row.plan_json, row.model_name, row.clarification, row.plan_history_json,
      row.revision, row.step_states_json, row.traces_json, row.reminder_at, row.reminder_sent_at,
      row.auto_replans, row.created_at, row.updated_at, row.version).run();
}

export async function saveTask(db, previous, next) {
  const row = encodeTask({ ...next, sessionId: previous.session_id || previous.sessionId, version: (previous.version || 1) + 1 });
  const result = await db.prepare(`UPDATE tasks SET goal = ?, context = ?, status = ?, plan_json = ?, model_name = ?, clarification = ?, plan_history_json = ?,
      revision = ?, step_states_json = ?, traces_json = ?, reminder_at = ?, reminder_sent_at = ?, auto_replans = ?,
      updated_at = ?, version = version + 1 WHERE id = ? AND session_id = ? AND version = ?`)
    .bind(row.goal, row.context, row.status, row.plan_json, row.model_name, row.clarification, row.plan_history_json, row.revision, row.step_states_json,
      row.traces_json, row.reminder_at, row.reminder_sent_at, row.auto_replans, row.updated_at,
      row.id, row.session_id, previous.version).run();
  return Number(result.meta?.changes || 0) === 1;
}

export async function deleteTask(db, id, sessionId) {
  const result = await db.prepare("DELETE FROM tasks WHERE id = ? AND session_id = ?").bind(id, sessionId).run();
  return Number(result.meta?.changes || 0) === 1;
}

export async function claimDueReminders(db, sessionId, nowIso) {
  const result = await db.prepare(`UPDATE tasks SET reminder_sent_at = ?, updated_at = ?, version = version + 1
      WHERE session_id = ? AND reminder_at IS NOT NULL AND reminder_at <= ? AND reminder_sent_at IS NULL
      AND status NOT IN ('cancelled', 'needs_clarification')
      RETURNING id, goal, plan_json, reminder_at`)
    .bind(nowIso, nowIso, sessionId, nowIso).all();
  return (result.results || []).map((row) => ({
    id: row.id,
    goal: row.goal,
    title: parseJson(row.plan_json, null, "plan")?.title || "Task reminder",
    reminderAt: row.reminder_at,
  }));
}

export async function countTasks(db, sessionId) {
  const row = await db.prepare("SELECT count(*) AS total FROM tasks WHERE session_id = ?").bind(sessionId).first();
  return Number(row?.total || 0);
}
