ALTER TABLE vp_preparation_versions
  MODIFY COLUMN kind ENUM('resume','coverLetter','selectionCriteria','screeningAnswers') NOT NULL
