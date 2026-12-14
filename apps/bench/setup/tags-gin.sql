CREATE INDEX barnacle_traces_tags_gin ON barnacle_traces USING gin (tags jsonb_path_ops);
