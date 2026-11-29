CREATE TABLE IF NOT EXISTS vp_simulated_submissions (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  vacancy_id CHAR(36) NOT NULL,
  manifest_hash CHAR(64) NOT NULL,
  source_label VARCHAR(80) NOT NULL,
  title VARCHAR(180) NOT NULL,
  employer VARCHAR(180) NOT NULL,
  mode ENUM('assisted','autopilot') NOT NULL,
  outcome ENUM('verified','uncertain','rejected') NOT NULL,
  status ENUM('pending','verified','uncertain','rejected') NOT NULL DEFAULT 'pending',
  receipt VARCHAR(80) NOT NULL,
  attempt_day DATE NOT NULL,
  attempted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  verified_at DATETIME(3),
  UNIQUE KEY (user_id,vacancy_id),
  INDEX (user_id,attempt_day,mode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
