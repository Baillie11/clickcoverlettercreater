CREATE TABLE IF NOT EXISTS vp_preparation_packages (
  id CHAR(36) PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  vacancy_id CHAR(36) NOT NULL,
  job_snapshot JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY (user_id, vacancy_id),
  FOREIGN KEY (vacancy_id) REFERENCES vp_job_vacancies(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
