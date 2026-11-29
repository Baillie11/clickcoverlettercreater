CREATE TABLE IF NOT EXISTS vp_agency_feedback_test (
  id CHAR(36) PRIMARY KEY,
  org_id CHAR(36) NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  trigger_name ENUM('agency_onboarding','agency_support') NOT NULL,
  status ENUM('queued','accepted','suppressed') NOT NULL DEFAULT 'queued',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY (org_id,user_id,trigger_name),
  INDEX (status,id),
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
