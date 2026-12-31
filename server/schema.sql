-- OSKA Wiki Neon Postgres Schema (Serverless RBAC + Per-User Encrypted PAT Vault + Shared Documents)

CREATE TABLE IF NOT EXISTS users (
  id                  TEXT PRIMARY KEY,
  role                TEXT NOT NULL CHECK (role IN ('superadmin', 'team')),
  display_label       TEXT NOT NULL,
  github_handle       TEXT NOT NULL DEFAULT '',
  alias_of            TEXT,
  permissions         TEXT[] NOT NULL DEFAULT '{}',
  password_hash       TEXT NOT NULL,
  must_reset_pw       BOOLEAN NOT NULL DEFAULT TRUE,
  disabled            BOOLEAN NOT NULL DEFAULT FALSE,
  session_version     INTEGER NOT NULL DEFAULT 1,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  password_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash      TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_version INTEGER NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS user_github_credentials (
  user_id              TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  encrypted_token      TEXT NOT NULL,
  github_login         TEXT NOT NULL,
  token_type           TEXT NOT NULL DEFAULT 'unknown',
  masked_hint          TEXT NOT NULL,
  scopes               TEXT[] NOT NULL DEFAULT '{}',
  expires_at           TIMESTAMPTZ,
  rate_limit_remaining INTEGER,
  rate_limit_limit     INTEGER,
  verified_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id           BIGSERIAL PRIMARY KEY,
  timestamp    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor        TEXT NOT NULL,
  action       TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp ON audit_log(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log(actor);

CREATE TABLE IF NOT EXISTS wiki_documents (
  doc_key    TEXT PRIMARY KEY,
  payload    JSONB NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
