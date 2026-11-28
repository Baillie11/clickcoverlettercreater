CREATE TABLE IF NOT EXISTS vp_community_reports (
  example_id CHAR(36) NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  reason ENUM('privacy','personal-claim','inappropriate','duplicate','other') NOT NULL,
  resolved_at DATETIME(3) NULL,
  reported_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (example_id, user_id),
  FOREIGN KEY (example_id) REFERENCES vp_community_examples(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
