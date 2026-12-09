ALTER TABLE users ADD COLUMN full_name text;

UPDATE users
SET full_name = left(
  COALESCE(NULLIF(split_part(email, '@', 1), ''), 'Existing user'),
  120
)
WHERE full_name IS NULL;

ALTER TABLE users
  ALTER COLUMN full_name SET NOT NULL,
  ADD CONSTRAINT users_full_name_length_check
    CHECK (length(btrim(full_name)) BETWEEN 1 AND 120);

CREATE TABLE login_rate_limits (
  scope text NOT NULL CHECK (scope IN ('ip', 'account')),
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL,
  attempt_count integer NOT NULL CHECK (attempt_count > 0),
  PRIMARY KEY (scope, fingerprint)
);

CREATE INDEX login_rate_limits_window_idx
  ON login_rate_limits (window_started_at);
