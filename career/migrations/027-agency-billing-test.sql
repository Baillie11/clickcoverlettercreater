CREATE TABLE IF NOT EXISTS vp_agency_billing_test (
  org_id CHAR(36) NOT NULL,
  request_id CHAR(36) NOT NULL,
  plan_id VARCHAR(36),
  status ENUM('succeeded','declined','cancelled') NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (org_id,request_id),
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
