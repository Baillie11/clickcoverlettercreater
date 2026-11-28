CREATE TABLE IF NOT EXISTS vp_admin_password_resets (
  admin_id VARCHAR(36) PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL
) ENGINE=InnoDB;
