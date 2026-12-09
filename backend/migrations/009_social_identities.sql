CREATE TABLE auth_social_identities (
  user_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('apple', 'google')),
  subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX auth_social_identities_user_idx ON auth_social_identities(user_id);
