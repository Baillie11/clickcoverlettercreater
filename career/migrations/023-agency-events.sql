CREATE TABLE IF NOT EXISTS vp_org_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  org_id CHAR(36) NOT NULL,
  actor_id VARCHAR(255) NOT NULL,
  actor_type ENUM('platform','member') NOT NULL,
  action VARCHAR(60) NOT NULL,
  target_id VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX (org_id,id),
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
