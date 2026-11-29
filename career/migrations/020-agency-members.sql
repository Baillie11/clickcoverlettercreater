CREATE TABLE IF NOT EXISTS vp_org_members (
  org_id CHAR(36) NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  unit_id CHAR(36),
  role ENUM('org-admin','manager','consultant','client') NOT NULL,
  active TINYINT NOT NULL DEFAULT 1,
  PRIMARY KEY (org_id,user_id),
  INDEX (user_id,active),
  INDEX (org_id,unit_id,active),
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id),
  FOREIGN KEY (unit_id) REFERENCES vp_org_units(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
