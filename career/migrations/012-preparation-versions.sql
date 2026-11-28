CREATE TABLE IF NOT EXISTS vp_preparation_versions (
  id CHAR(36) PRIMARY KEY,
  package_id CHAR(36) NOT NULL,
  kind ENUM('resume','coverLetter') NOT NULL,
  revision INT UNSIGNED NOT NULL,
  content TEXT NOT NULL,
  provenance JSON NOT NULL,
  origin ENUM('generated','edited') NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  approved_at DATETIME(3) NULL,
  UNIQUE KEY (package_id, kind, revision),
  FOREIGN KEY (package_id) REFERENCES vp_preparation_packages(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
