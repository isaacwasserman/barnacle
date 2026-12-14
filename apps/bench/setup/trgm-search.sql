-- The free-text search ORs over name, user_id and session_id, so all three need an index.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX barnacle_traces_name_trgm ON barnacle_traces USING gin (lower(name) gin_trgm_ops);
CREATE INDEX barnacle_traces_user_id_trgm ON barnacle_traces USING gin (lower(user_id) gin_trgm_ops);
CREATE INDEX barnacle_traces_session_id_trgm ON barnacle_traces USING gin (lower(session_id) gin_trgm_ops);
