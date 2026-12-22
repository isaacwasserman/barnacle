CREATE TABLE IF NOT EXISTS barnacle_traces (
  id text PRIMARY KEY NOT NULL,
  name text,
  user_id text,
  session_id text,
  environment text NOT NULL,
  release text,
  version text,
  tags jsonb,
  metadata jsonb,
  input jsonb,
  output jsonb,
  timestamp text NOT NULL,
  end_time text,
  latency_ms integer,
  level text NOT NULL,
  observation_count integer NOT NULL,
  input_tokens integer NOT NULL,
  output_tokens integer NOT NULL,
  total_tokens integer NOT NULL,
  total_cost double precision,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_traces_timestamp_idx ON barnacle_traces (timestamp);
CREATE INDEX IF NOT EXISTS barnacle_traces_session_id_idx ON barnacle_traces (session_id);
CREATE INDEX IF NOT EXISTS barnacle_traces_user_id_idx ON barnacle_traces (user_id);
CREATE INDEX IF NOT EXISTS barnacle_traces_updated_at_idx ON barnacle_traces (updated_at);

CREATE TABLE IF NOT EXISTS barnacle_observations (
  id text PRIMARY KEY NOT NULL,
  trace_id text NOT NULL,
  parent_observation_id text,
  type text NOT NULL,
  name text NOT NULL,
  environment text NOT NULL,
  start_time text NOT NULL,
  end_time text,
  completion_start_time text,
  latency_ms integer,
  time_to_first_token_ms integer,
  level text NOT NULL,
  status_message text,
  version text,
  model text,
  model_parameters jsonb,
  input jsonb,
  output jsonb,
  metadata jsonb,
  usage_details jsonb,
  cost_details jsonb,
  input_tokens integer NOT NULL,
  output_tokens integer NOT NULL,
  total_tokens integer NOT NULL,
  input_cost double precision,
  output_cost double precision,
  total_cost double precision,
  prompt_name text,
  prompt_version integer,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_observations_trace_id_idx ON barnacle_observations (trace_id);
CREATE INDEX IF NOT EXISTS barnacle_observations_start_time_id_idx ON barnacle_observations (start_time, id);

CREATE TABLE IF NOT EXISTS barnacle_ingest_queue (
  id text PRIMARY KEY,
  created_at text NOT NULL,
  span_count integer NOT NULL,
  spans jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_ingest_queue_created_at_idx ON barnacle_ingest_queue (created_at);

CREATE TABLE IF NOT EXISTS barnacle_aliases (
  id text PRIMARY KEY,
  target text NOT NULL,
  alias text NOT NULL,
  url text,
  metadata jsonb
);

CREATE UNIQUE INDEX IF NOT EXISTS barnacle_aliases_target_unique ON barnacle_aliases (target);

CREATE TABLE IF NOT EXISTS barnacle_scores (
  id text PRIMARY KEY NOT NULL,
  trace_id text,
  observation_id text,
  session_id text,
  name text NOT NULL,
  data_type text NOT NULL,
  value double precision,
  string_value text,
  comment text,
  metadata jsonb,
  environment text NOT NULL,
  source text NOT NULL,
  timestamp text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);

CREATE INDEX IF NOT EXISTS barnacle_scores_trace_id_idx ON barnacle_scores (trace_id);
CREATE INDEX IF NOT EXISTS barnacle_scores_session_id_idx ON barnacle_scores (session_id);
CREATE INDEX IF NOT EXISTS barnacle_scores_timestamp_id_idx ON barnacle_scores (timestamp, id);

CREATE TABLE IF NOT EXISTS barnacle_oauth_records (
  key text PRIMARY KEY,
  model text NOT NULL,
  payload text NOT NULL,
  grant_id text,
  uid text,
  user_code text,
  expires_at integer,
  consumed_at integer
);

CREATE INDEX IF NOT EXISTS barnacle_oauth_records_grant_id_idx ON barnacle_oauth_records (grant_id);
CREATE INDEX IF NOT EXISTS barnacle_oauth_records_uid_idx ON barnacle_oauth_records (uid);
CREATE INDEX IF NOT EXISTS barnacle_oauth_records_expires_at_idx ON barnacle_oauth_records (expires_at);

CREATE TABLE IF NOT EXISTS barnacle_oauth_identities (
  subject text PRIMARY KEY,
  identity text NOT NULL,
  state text,
  updated_at integer NOT NULL
);
