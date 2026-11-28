CREATE TABLE IF NOT EXISTS vp_job_sources (
  id CHAR(36) PRIMARY KEY,
  vacancy_id CHAR(36) NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  source_key CHAR(64) NOT NULL,
  url_key CHAR(64),
  detail_key CHAR(64),
  listing JSON NOT NULL,
  added_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY (user_id, source_key),
  INDEX (user_id, url_key),
  INDEX (user_id, detail_key),
  INDEX (vacancy_id),
  FOREIGN KEY (vacancy_id) REFERENCES vp_job_vacancies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
