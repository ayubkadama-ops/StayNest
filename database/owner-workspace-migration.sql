ALTER TABLE businesses
  ADD COLUMN direct_publish_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE agent_subaccounts
  ADD COLUMN business_id BIGINT UNSIGNED NULL;

CREATE INDEX idx_agent_subaccounts_business
  ON agent_subaccounts (business_id, status);

CREATE TABLE IF NOT EXISTS business_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  business_id BIGINT UNSIGNED NOT NULL,
  document_type ENUM('registration_certificate','tax_certificate','business_license') NOT NULL,
  storage_key VARCHAR(512) NOT NULL,
  encryption_version TINYINT UNSIGNED NOT NULL DEFAULT 0,
  original_filename VARCHAR(255) NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_business_document_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  INDEX idx_business_documents_current (business_id, is_current, document_type, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS business_document_download_tokens (
  token_hash BINARY(32) PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  CONSTRAINT fk_business_document_token_document FOREIGN KEY (document_id) REFERENCES business_documents(id) ON DELETE CASCADE,
  INDEX idx_business_document_token_expiry (expires_at)
) ENGINE=InnoDB;
