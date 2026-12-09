ALTER TABLE auth_users ALTER COLUMN password_hash DROP NOT NULL;

CREATE TABLE auth_provider_identities (
  provider text NOT NULL CHECK (provider IN ('apple', 'google')),
  subject text NOT NULL,
  user_id uuid NOT NULL UNIQUE REFERENCES auth_users ON DELETE CASCADE,
  apple_refresh_token_sealed text,
  PRIMARY KEY (provider, subject),
  CHECK (provider = 'apple' OR apple_refresh_token_sealed IS NULL)
);

CREATE TABLE auth_provider_token_uses (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_provider_token_expiry_idx ON auth_provider_token_uses(expires_at);
