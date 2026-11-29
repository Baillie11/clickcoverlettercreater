CREATE TABLE IF NOT EXISTS vp_agency_licences (
  org_id CHAR(36) PRIMARY KEY,
  plan_id VARCHAR(36) NOT NULL,
  terms JSON NOT NULL,
  status ENUM('active','cancelled') NOT NULL,
  period_ends DATETIME(3) NOT NULL,
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id),
  FOREIGN KEY (plan_id) REFERENCES vp_agency_plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
