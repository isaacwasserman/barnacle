DROP INDEX IF EXISTS barnacle_traces_timestamp_idx;
CREATE INDEX barnacle_traces_timestamp_id_idx ON barnacle_traces (timestamp, id);
