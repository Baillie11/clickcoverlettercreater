CREATE TABLE IF NOT EXISTS vp_org_invites (
  id CHAR(36) PRIMARY KEY,
  org_id CHAR(36) NOT NULL,
  unit_id CHAR(36),
  email VARCHAR(255) NOT NULL,
  recipient_id VARCHAR(255) NOT NULL,
  role ENUM('org-admin','manager','consultant','client') NOT NULL,
  status ENUM('pending','accepted','declined','revoked') NOT NULL DEFAULT 'pending',
  expires_at DATETIME(3) NOT NULL,
  INDEX (recipient_id,status,expires_at),
  INDEX (org_id,status,expires_at),
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id),
  FOREIGN KEY (unit_id) REFERENCES vp_org_units(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
