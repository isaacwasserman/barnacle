-- MySQL cannot index a TEXT column without a prefix length, so keys and indexed
-- strings are varchar(255), as generateBarnacleSchema("mysql", ...) makes them.
-- MySQL has no CREATE INDEX IF NOT EXISTS, so the indexes are in CREATE TABLE.

CREATE TABLE IF NOT EXISTS `barnacle_traces` (
  `id` varchar(255) PRIMARY KEY NOT NULL,
  `name` text,
  `user_id` varchar(255),
  `session_id` varchar(255),
  `environment` text NOT NULL,
  `release` text,
  `version` text,
  `tags` json,
  `metadata` json,
  `input` json,
  `output` json,
  `timestamp` varchar(255) NOT NULL,
  `end_time` text,
  `latency_ms` int,
  `level` text NOT NULL,
  `observation_count` int NOT NULL,
  `input_tokens` int NOT NULL,
  `output_tokens` int NOT NULL,
  `total_tokens` int NOT NULL,
  `total_cost` double,
  `created_at` text NOT NULL,
  `updated_at` varchar(255) NOT NULL,
  INDEX `barnacle_traces_timestamp_idx` (`timestamp`),
  INDEX `barnacle_traces_session_id_idx` (`session_id`),
  INDEX `barnacle_traces_user_id_idx` (`user_id`),
  INDEX `barnacle_traces_updated_at_idx` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `barnacle_observations` (
  `id` varchar(255) PRIMARY KEY NOT NULL,
  `trace_id` varchar(255) NOT NULL,
  `parent_observation_id` text,
  `type` text NOT NULL,
  `name` text NOT NULL,
  `environment` text NOT NULL,
  `start_time` varchar(255) NOT NULL,
  `end_time` text,
  `completion_start_time` text,
  `latency_ms` int,
  `time_to_first_token_ms` int,
  `level` text NOT NULL,
  `status_message` text,
  `version` text,
  `model` text,
  `model_parameters` json,
  `input` json,
  `output` json,
  `metadata` json,
  `usage_details` json,
  `cost_details` json,
  `input_tokens` int NOT NULL,
  `output_tokens` int NOT NULL,
  `total_tokens` int NOT NULL,
  `input_cost` double,
  `output_cost` double,
  `total_cost` double,
  `prompt_name` text,
  `prompt_version` int,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  INDEX `barnacle_observations_trace_id_idx` (`trace_id`),
  INDEX `barnacle_observations_start_time_id_idx` (`start_time`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `barnacle_ingest_queue` (
  `id` varchar(255) PRIMARY KEY NOT NULL,
  `created_at` varchar(255) NOT NULL,
  `span_count` int NOT NULL,
  `spans` json NOT NULL,
  INDEX `barnacle_ingest_queue_created_at_idx` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `barnacle_aliases` (
  `id` varchar(255) PRIMARY KEY NOT NULL,
  `target` varchar(255) NOT NULL,
  `alias` text NOT NULL,
  `url` text,
  `metadata` json,
  UNIQUE INDEX `barnacle_aliases_target_unique` (`target`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `barnacle_scores` (
  `id` varchar(255) PRIMARY KEY NOT NULL,
  `trace_id` varchar(255),
  `observation_id` text,
  `session_id` varchar(255),
  `name` text NOT NULL,
  `data_type` text NOT NULL,
  `value` double,
  `string_value` text,
  `comment` text,
  `metadata` json,
  `environment` text NOT NULL,
  `source` text NOT NULL,
  `timestamp` varchar(255) NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  INDEX `barnacle_scores_trace_id_idx` (`trace_id`),
  INDEX `barnacle_scores_session_id_idx` (`session_id`),
  INDEX `barnacle_scores_timestamp_id_idx` (`timestamp`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `barnacle_oauth_records` (
  `key` varchar(255) PRIMARY KEY NOT NULL,
  `model` varchar(255) NOT NULL,
  `payload` text NOT NULL,
  `grant_id` varchar(255),
  `uid` varchar(255),
  `user_code` varchar(255),
  `expires_at` int,
  `consumed_at` int,
  INDEX `barnacle_oauth_records_grant_id_idx` (`grant_id`),
  INDEX `barnacle_oauth_records_uid_idx` (`uid`),
  INDEX `barnacle_oauth_records_expires_at_idx` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `barnacle_oauth_identities` (
  `subject` varchar(255) PRIMARY KEY NOT NULL,
  `identity` text NOT NULL,
  `state` text,
  `updated_at` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
