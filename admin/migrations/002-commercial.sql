CREATE TABLE IF NOT EXISTS vp_plans (
 id CHAR(36) PRIMARY KEY, name VARCHAR(100) NOT NULL UNIQUE, price_cents INT NOT NULL DEFAULT 0,
 billing_interval ENUM('month','year') NOT NULL DEFAULT 'month', entitlements TEXT NOT NULL,
 status ENUM('draft','archived') NOT NULL DEFAULT 'draft', created_at DATETIME NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO vp_plans VALUES ('free','Free',0,'month','{}','draft',UTC_TIMESTAMP()),('basic','Basic',0,'month','{}','draft',UTC_TIMESTAMP()),('pro','Pro',0,'month','{}','draft',UTC_TIMESTAMP());
CREATE TABLE IF NOT EXISTS vp_subscriptions (
 user_id VARCHAR(50) PRIMARY KEY, plan_id CHAR(36) NOT NULL, status ENUM('free','trial','active','cancelled') NOT NULL DEFAULT 'free',
 trial_ends DATETIME, renews_at DATETIME, external_provider VARCHAR(40), external_id VARCHAR(190), updated_at DATETIME NOT NULL,
 INDEX(plan_id,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_email_templates (
 id CHAR(36) PRIMARY KEY, name VARCHAR(100) NOT NULL, subject VARCHAR(200) NOT NULL, body TEXT NOT NULL, created_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_campaigns (
 id CHAR(36) PRIMARY KEY, actor CHAR(36) NOT NULL, subject VARCHAR(200) NOT NULL, body TEXT NOT NULL,
 kind ENUM('service','marketing') NOT NULL, audience TEXT NOT NULL, recipient_count INT NOT NULL,
 status ENUM('draft','queued','cancelled') NOT NULL DEFAULT 'draft', created_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_email_jobs (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, campaign_id CHAR(36) NOT NULL, user_id VARCHAR(50) NOT NULL,
 email VARCHAR(190) NOT NULL, unsubscribe_token CHAR(64) NOT NULL,
 status ENUM('draft','queued','sending','sent','failed','unknown','suppressed') NOT NULL DEFAULT 'draft',
 provider_id VARCHAR(255), error_code VARCHAR(100), attempted_at DATETIME, sent_at DATETIME,
 UNIQUE KEY dedup(campaign_id,user_id), UNIQUE KEY token(unsubscribe_token), INDEX(status,id), INDEX(user_id,id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_suppressions (
 email VARCHAR(190) PRIMARY KEY, reason VARCHAR(100) NOT NULL, created_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_attribution (
 user_id VARCHAR(50) PRIMARY KEY, source VARCHAR(100), medium VARCHAR(100), campaign VARCHAR(100),
 content VARCHAR(100), term VARCHAR(100), referrer VARCHAR(255), consent_at DATETIME NOT NULL
) ENGINE=InnoDB;
