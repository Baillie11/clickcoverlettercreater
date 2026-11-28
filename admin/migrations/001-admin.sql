CREATE TABLE IF NOT EXISTS vp_admins (
 id CHAR(36) PRIMARY KEY, email VARCHAR(190) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
 role ENUM('super','administrator','analyst') NOT NULL, mfa_secret TEXT NOT NULL,
 last_counter BIGINT NOT NULL DEFAULT -1, enabled TINYINT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_admin_sessions (
 token_hash CHAR(64) PRIMARY KEY, admin_id CHAR(36) NOT NULL, csrf CHAR(64) NOT NULL,
 expires_at DATETIME NOT NULL, INDEX(expires_at), INDEX(admin_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_login_limits (
 bucket CHAR(64) PRIMARY KEY, attempts INT NOT NULL, expires_at DATETIME NOT NULL, INDEX(expires_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_audit (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, actor VARCHAR(50) NOT NULL, action VARCHAR(100) NOT NULL,
 target VARCHAR(190) NOT NULL, created_at DATETIME NOT NULL, INDEX(created_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_events (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id VARCHAR(50) NOT NULL, kind VARCHAR(40) NOT NULL,
 event_key VARCHAR(100) NOT NULL, quantity INT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL,
 UNIQUE KEY dedup(user_id,kind,event_key), INDEX(kind,created_at), INDEX(user_id,created_at), INDEX(created_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_customer_state (
 user_id VARCHAR(50) PRIMARY KEY, status ENUM('active','suspended') NOT NULL DEFAULT 'active',
 marketing_consent TINYINT NOT NULL DEFAULT 0, consent_at DATETIME, consent_source VARCHAR(100)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_metadata (
 name VARCHAR(100) PRIMARY KEY, value VARCHAR(255) NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO vp_metadata (name,value) VALUES ('tracking_started',UTC_TIMESTAMP());
