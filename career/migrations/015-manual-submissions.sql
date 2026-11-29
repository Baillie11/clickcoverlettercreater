CREATE TABLE IF NOT EXISTS vp_manual_submissions (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  package_id CHAR(36) NOT NULL,
  vacancy_id CHAR(36) NOT NULL,
  manifest_hash CHAR(64) NOT NULL,
  pathway JSON NOT NULL,
  status ENUM('queued','submitted','withdrawn') NOT NULL,
  history JSON NOT NULL,
  reference VARCHAR(180) NOT NULL DEFAULT '',
  submitted_at DATETIME(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY (user_id,vacancy_id),
  INDEX (user_id,status,updated_at),
  FOREIGN KEY (package_id) REFERENCES vp_preparation_packages(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
