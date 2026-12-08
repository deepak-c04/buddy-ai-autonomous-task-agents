CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  goal TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('needs_clarification', 'pending', 'approved', 'running', 'done', 'failed', 'cancelled')),
  plan_json TEXT,
  model_name TEXT,
  clarification TEXT,
  plan_history_json TEXT NOT NULL DEFAULT '[]',
  revision INTEGER NOT NULL DEFAULT 0,
  step_states_json TEXT NOT NULL DEFAULT '[]',
  traces_json TEXT NOT NULL DEFAULT '[]',
  reminder_at TEXT,
  reminder_sent_at TEXT,
  auto_replans INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_tasks_session_updated ON tasks(session_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_due_reminders ON tasks(session_id, reminder_at, reminder_sent_at);

CREATE TABLE IF NOT EXISTS buddy_request_budget (
  scope TEXT PRIMARY KEY,
  window_start BIGINT NOT NULL,
  request_count INTEGER NOT NULL
);
