-- Optional Postgres indexes for trace search and tag filters. Run after postgres.sql.
-- pg_trgm is a trusted extension (Postgres 13+): a user with CREATE on the database can install it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Free-text search matches name, user id and session id, so each needs an index.
CREATE INDEX IF NOT EXISTS barnacle_traces_name_trgm_idx ON barnacle_traces USING gin (lower(name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS barnacle_traces_user_id_trgm_idx ON barnacle_traces USING gin (lower(user_id) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS barnacle_traces_session_id_trgm_idx ON barnacle_traces USING gin (lower(session_id) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS barnacle_traces_tags_idx ON barnacle_traces USING gin (tags jsonb_path_ops);
