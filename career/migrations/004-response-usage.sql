CREATE TABLE IF NOT EXISTS vp_response_usage (
  user_id VARCHAR(255) NOT NULL,
  response_id VARCHAR(255) NOT NULL,
  application_id VARCHAR(255) NOT NULL,
  used_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, response_id, application_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
