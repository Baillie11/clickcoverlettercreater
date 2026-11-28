CREATE TABLE IF NOT EXISTS vp_community_examples (
  id CHAR(36) NOT NULL PRIMARY KEY,
  contributor_id VARCHAR(255) NOT NULL,
  title VARCHAR(120) NOT NULL,
  body TEXT NOT NULL,
  category VARCHAR(50) NOT NULL,
  industry VARCHAR(80) NOT NULL,
  tags JSON NOT NULL,
  fingerprint CHAR(64) NOT NULL UNIQUE,
  status ENUM('pending','approved','rejected','withdrawn') NOT NULL DEFAULT 'pending',
  consent_version VARCHAR(30) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX (status, created_at),
  INDEX (contributor_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
