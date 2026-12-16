-- Fluye. Estructura para MySQL 8.0.
-- Abre este archivo en MySQL Workbench y ejecútalo en la conexión de Fluye.
-- Las tablas existentes y sus registros se conservan.
-- Para preparar el usuario de conexión en un servidor nuevo, usa preparar-mysql.sql.

CREATE DATABASE IF NOT EXISTS fluye CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE fluye;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY, name VARCHAR(80) NOT NULL,
  email VARCHAR(254) COLLATE utf8mb4_bin NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user','admin') NOT NULL DEFAULT 'user',
  status ENUM('active','suspended') NOT NULL DEFAULT 'active',
  created_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY, user_id CHAR(36) NOT NULL,
  expires_at BIGINT NOT NULL, INDEX sessions_expiry (expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key CHAR(64) PRIMARY KEY, failures INT NOT NULL,
  window_started BIGINT NOT NULL, blocked_until BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS movements (
  version INT UNSIGNED NOT NULL DEFAULT 1,
  last_mutation CHAR(36) NULL,
  capture_source ENUM('unknown','manual','voice','ocr') NOT NULL DEFAULT 'unknown',
  id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
  account ENUM('personal','profesional') NOT NULL,
  kind ENUM('gasto','ingreso') NOT NULL,
  amount INT NOT NULL CHECK (amount BETWEEN 1 AND 999999999),
  concept VARCHAR(80) NOT NULL, category VARCHAR(80) NOT NULL, date DATE NOT NULL,
  note VARCHAR(400) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, deleted_at BIGINT,
  INDEX movements_user_account_date (user_id, account, date DESC, created_at DESC),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS daily_limits (
  user_id CHAR(36) NOT NULL, account ENUM('personal','profesional') NOT NULL,
  amount INT NOT NULL CHECK (amount BETWEEN 1 AND 999999999),
  PRIMARY KEY (user_id, account),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  user_id CHAR(36) PRIMARY KEY, token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL, INDEX password_resets_expiry (expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS request_limits (
  request_key CHAR(64) PRIMARY KEY, attempts INT NOT NULL, expires_at BIGINT NOT NULL,
  INDEX request_limits_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SELECT DATABASE() AS esquema, VERSION() AS version_mysql;
SHOW TABLES;


CREATE TABLE IF NOT EXISTS category_budgets (
  user_id CHAR(36) NOT NULL,
  account ENUM('personal','profesional') NOT NULL,
  period CHAR(7) NOT NULL,
  category VARCHAR(80) NOT NULL,
  amount INT NOT NULL CHECK (amount BETWEEN 1 AND 999999999),
  PRIMARY KEY (user_id, account, period, category),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS user_profiles (
 user_id CHAR(36) PRIMARY KEY,
 first_name VARCHAR(80) NOT NULL,
 last_name VARCHAR(80) NOT NULL DEFAULT '',
 phone VARCHAR(30) NOT NULL DEFAULT '',
 photo MEDIUMTEXT NULL,
 theme ENUM('light','dark') NOT NULL DEFAULT 'light',
 locale ENUM('es','qu') NOT NULL DEFAULT 'es',
 budget_alerts BOOLEAN NOT NULL DEFAULT TRUE,
 updated_at BIGINT NOT NULL,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id CHAR(36) PRIMARY KEY,
  admin_id CHAR(36) NOT NULL,
  admin_email VARCHAR(254) NOT NULL,
  action VARCHAR(60) NOT NULL,
  target_email VARCHAR(254) NOT NULL DEFAULT '',
  detail VARCHAR(255) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  INDEX audit_created (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS admin_service_checks (
 service VARCHAR(30) PRIMARY KEY,
 config_hash CHAR(64) NOT NULL,
 state ENUM('ok','error') NOT NULL,
 checked_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS password_recovery_codes (
 user_id CHAR(36) PRIMARY KEY,
 challenge_hash CHAR(64) NOT NULL UNIQUE,
 code_hash CHAR(64) NOT NULL,
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 expires_at BIGINT NOT NULL,
 INDEX recovery_code_expiry (expires_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;


CREATE TABLE IF NOT EXISTS email_verifications (
 user_id CHAR(36) PRIMARY KEY, challenge_hash CHAR(64) NOT NULL,
 code_hash CHAR(64) NOT NULL, attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 expires_at BIGINT NOT NULL, INDEX verification_expiry (expires_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS google_identities (
 subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 user_id CHAR(36) NOT NULL UNIQUE, linked_at BIGINT NOT NULL,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS mail_delivery_jobs (
 id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
 kind ENUM('recovery','verification') NOT NULL,
 payload_cipher TEXT NOT NULL, state ENUM('pending','processing','accepted','failed','canceled') NOT NULL DEFAULT 'pending',
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0, available_at BIGINT NOT NULL,
 locked_until BIGINT NOT NULL DEFAULT 0, error_code VARCHAR(80) NOT NULL DEFAULT '',
 created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 INDEX mail_jobs_due (state,available_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
