CREATE TABLE IF NOT EXISTS vp_preparation_review (
  package_id CHAR(36) PRIMARY KEY,
  revision INT UNSIGNED NOT NULL,
  settings JSON NOT NULL,
  approved_hash CHAR(64),
  approved_at DATETIME(3),
  FOREIGN KEY (package_id) REFERENCES vp_preparation_packages(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
