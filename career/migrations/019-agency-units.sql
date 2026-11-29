CREATE TABLE IF NOT EXISTS vp_org_units (
  id CHAR(36) PRIMARY KEY,
  org_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  type ENUM('location','group') NOT NULL,
  UNIQUE KEY (org_id,name),
  FOREIGN KEY (org_id) REFERENCES vp_organisations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
