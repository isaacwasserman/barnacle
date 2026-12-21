CREATE TABLE IF NOT EXISTS barnacle_traces (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT,
  user_id TEXT,
  session_id TEXT,
  environment TEXT NOT NULL,
  release TEXT,
  version TEXT,
  tags TEXT,
  metadata TEXT,
  input TEXT,
  output TEXT,
  timestamp TEXT NOT NULL,
  end_time TEXT,
  latency_ms INTEGER,
  level TEXT NOT NULL,
  observation_count INTEGER NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  total_tokens INTEGER NOT NULL,
  total_cost REAL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_traces_timestamp_idx ON barnacle_traces (timestamp);
CREATE INDEX IF NOT EXISTS barnacle_traces_session_id_idx ON barnacle_traces (session_id);
CREATE INDEX IF NOT EXISTS barnacle_traces_user_id_idx ON barnacle_traces (user_id);
CREATE INDEX IF NOT EXISTS barnacle_traces_updated_at_idx ON barnacle_traces (updated_at);

CREATE TABLE IF NOT EXISTS barnacle_observations (
  id TEXT PRIMARY KEY NOT NULL,
  trace_id TEXT NOT NULL,
  parent_observation_id TEXT,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  environment TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT,
  completion_start_time TEXT,
  latency_ms INTEGER,
  time_to_first_token_ms INTEGER,
  level TEXT NOT NULL,
  status_message TEXT,
  version TEXT,
  model TEXT,
  model_parameters TEXT,
  input TEXT,
  output TEXT,
  metadata TEXT,
  usage_details TEXT,
  cost_details TEXT,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  total_tokens INTEGER NOT NULL,
  input_cost REAL,
  output_cost REAL,
  total_cost REAL,
  prompt_name TEXT,
  prompt_version INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_observations_trace_id_idx ON barnacle_observations (trace_id);
CREATE INDEX IF NOT EXISTS barnacle_observations_start_time_id_idx ON barnacle_observations (start_time, id);

CREATE TABLE IF NOT EXISTS barnacle_ingest_queue (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  span_count INTEGER NOT NULL,
  spans TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_ingest_queue_created_at_idx ON barnacle_ingest_queue (created_at);

CREATE TABLE IF NOT EXISTS barnacle_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  target TEXT NOT NULL,
  alias TEXT NOT NULL,
  url TEXT,
  metadata TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS barnacle_aliases_target_unique ON barnacle_aliases (target);

CREATE TABLE IF NOT EXISTS barnacle_scores (
  id TEXT PRIMARY KEY NOT NULL,
  trace_id TEXT,
  observation_id TEXT,
  session_id TEXT,
  name TEXT NOT NULL,
  data_type TEXT NOT NULL,
  value REAL,
  string_value TEXT,
  comment TEXT,
  metadata TEXT,
  environment TEXT NOT NULL,
  source TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_scores_trace_id_idx ON barnacle_scores (trace_id);
CREATE INDEX IF NOT EXISTS barnacle_scores_session_id_idx ON barnacle_scores (session_id);
CREATE INDEX IF NOT EXISTS barnacle_scores_timestamp_id_idx ON barnacle_scores (timestamp, id);

CREATE TABLE IF NOT EXISTS barnacle_oauth_records (
  key TEXT PRIMARY KEY NOT NULL,
  model TEXT NOT NULL,
  payload TEXT NOT NULL,
  grant_id TEXT,
  uid TEXT,
  user_code TEXT,
  expires_at INTEGER,
  consumed_at INTEGER
);

CREATE INDEX IF NOT EXISTS barnacle_oauth_records_grant_id_idx ON barnacle_oauth_records (grant_id);
CREATE INDEX IF NOT EXISTS barnacle_oauth_records_uid_idx ON barnacle_oauth_records (uid);
CREATE INDEX IF NOT EXISTS barnacle_oauth_records_expires_at_idx ON barnacle_oauth_records (expires_at);

CREATE TABLE IF NOT EXISTS barnacle_oauth_identities (
  subject TEXT PRIMARY KEY NOT NULL,
  identity TEXT NOT NULL,
  state TEXT,
  updated_at INTEGER NOT NULL
);
