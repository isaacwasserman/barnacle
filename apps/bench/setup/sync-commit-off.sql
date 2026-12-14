-- Stands in for `SET LOCAL synchronous_commit = off` in the ingestion transaction:
-- during a run, the host connections do only ingestion.
DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET synchronous_commit = off', current_database()); END $$;
