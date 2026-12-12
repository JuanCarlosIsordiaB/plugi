-- SHA-256 of the one-time code that signs in without the authenticator and turns it off.
ALTER TABLE auth_users ADD COLUMN recovery_code_hash text;
