CREATE TABLE IF NOT EXISTS vp_survey_triggers (
 name VARCHAR(100) PRIMARY KEY, enabled TINYINT NOT NULL DEFAULT 0, threshold_value INT NOT NULL DEFAULT 1
) ENGINE=InnoDB;
INSERT IGNORE INTO vp_survey_triggers VALUES ('first_cover_letter',0,1),('several_documents',0,5),('inactive',0,30),('before_subscriptions',0,1);
CREATE TABLE IF NOT EXISTS vp_survey_outbox (
 event_id VARCHAR(100) PRIMARY KEY, user_id VARCHAR(50) NOT NULL, payload TEXT NOT NULL,
 status ENUM('pending','accepted','no_matching_rule','suppressed','failed') NOT NULL DEFAULT 'pending',
 attempts INT NOT NULL DEFAULT 0, next_attempt DATETIME NOT NULL, invite_id VARCHAR(100), created_at DATETIME NOT NULL,
 INDEX(status,next_attempt)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS vp_survey_completions (
 event_id VARCHAR(100) PRIMARY KEY, survey_id VARCHAR(100) NOT NULL, rating INT, payload_hash CHAR(64) NOT NULL,
 received_at DATETIME NOT NULL, INDEX(survey_id,received_at)
) ENGINE=InnoDB;
