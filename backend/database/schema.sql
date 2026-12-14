-- Chess Stats sync API database schema.
-- Import this once into an empty database (phpMyAdmin > your database > Import), see backend/SETUP.md.
-- Works on MySQL 5.7+ and MariaDB 10.3+. All times are stored in UTC.

SET NAMES utf8mb4;

-- One row per account. `seq` counts changes (each stored item gets the next number), `epoch` changes
-- when the cloud copy is wiped so every device knows to start over.
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email         VARCHAR(190) NOT NULL,
  created_at    DATETIME NOT NULL,
  last_seen_at  DATETIME NULL,
  seq           BIGINT UNSIGNED NOT NULL DEFAULT 0,
  epoch         INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Emailed sign-in codes, stored hashed. Deleted once used or expired.
CREATE TABLE IF NOT EXISTS login_codes (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email       VARCHAR(190) NOT NULL,
  code_hash   CHAR(64) NOT NULL,
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL,
  expires_at  DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_codes_email (email),
  KEY idx_codes_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Signed-in devices. Only a SHA-256 hash of each token is stored.
CREATE TABLE IF NOT EXISTS sessions (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id       INT UNSIGNED NOT NULL,
  token_hash    CHAR(64) NOT NULL,
  created_at    DATETIME NOT NULL,
  last_used_at  DATETIME NOT NULL,
  expires_at    DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Synced data: games, reviews, annotations, settings, puzzle attempts and runs.
-- `data` is gzip-compressed JSON made by the app; the server never reads it.
-- Deleted items stay as tombstones (deleted = 1, data NULL) so other devices learn about the delete.
CREATE TABLE IF NOT EXISTS items (
  user_id     INT UNSIGNED NOT NULL,
  kind        VARCHAR(16) CHARACTER SET ascii NOT NULL,
  item_key    VARCHAR(190) NOT NULL,
  stamp       VARCHAR(64) NOT NULL,
  deleted     TINYINT(1) NOT NULL DEFAULT 0,
  seq         BIGINT UNSIGNED NOT NULL,
  size        INT UNSIGNED NOT NULL DEFAULT 0,
  data        MEDIUMBLOB NULL,
  updated_at  DATETIME NOT NULL,
  PRIMARY KEY (user_id, kind, item_key),
  KEY idx_items_seq (user_id, seq),
  CONSTRAINT fk_items_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Counters for rate limiting (sign-in code requests and guesses).
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket        VARCHAR(190) CHARACTER SET ascii NOT NULL,
  window_start  INT UNSIGNED NOT NULL,
  hits          INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
