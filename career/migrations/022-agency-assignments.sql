CREATE TABLE IF NOT EXISTS vp_org_assignments (
  org_id CHAR(36) NOT NULL,
  consultant_id VARCHAR(255) NOT NULL,
  client_id VARCHAR(255) NOT NULL,
  consent TINYINT NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id,consultant_id,client_id),
  FOREIGN KEY (org_id,consultant_id) REFERENCES vp_org_members(org_id,user_id),
  FOREIGN KEY (org_id,client_id) REFERENCES vp_org_members(org_id,user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
