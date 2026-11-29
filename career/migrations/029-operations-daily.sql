CREATE TABLE IF NOT EXISTS vp_operations_daily (
  day DATE NOT NULL,
  metric VARCHAR(60) NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (day,metric)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
