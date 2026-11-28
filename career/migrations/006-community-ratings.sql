CREATE TABLE IF NOT EXISTS vp_community_ratings (
  example_id CHAR(36) NOT NULL,
  user_id VARCHAR(255) NOT NULL,
  rating TINYINT UNSIGNED NOT NULL CHECK (rating BETWEEN 1 AND 5),
  PRIMARY KEY (example_id, user_id),
  FOREIGN KEY (example_id) REFERENCES vp_community_examples(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
