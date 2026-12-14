CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX barnacle_traces_input_trgm ON barnacle_traces USING gin (lower(cast(input AS text)) gin_trgm_ops);
