-- Charger photos, photo moderation, viewer blocks, photo terms, object deletion queue,
-- and Sign in with Apple grant storage for account deletion.

-- Object keys queued for deletion from photo storage; retried until storage confirms.
CREATE TABLE storage_deletions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  object_key text NOT NULL CHECK (length(object_key) BETWEEN 1 AND 1024),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX storage_deletions_due_idx ON storage_deletions(next_attempt_at, id);

CREATE TABLE charger_photos (
  id uuid PRIMARY KEY,
  charger_id uuid NOT NULL REFERENCES station_chargers ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'published', 'held', 'blocked', 'hidden')),
  content_type text NOT NULL
    CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  declared_bytes integer NOT NULL CHECK (declared_bytes BETWEEN 1 AND 10485760),
  width integer CHECK (width > 0),
  height integer CHECK (height > 0),
  upload_expires_at timestamptz NOT NULL,
  -- Set while a completion request is processing the upload; stale claims can be retried.
  completing_at timestamptz,
  completed_at timestamptz,
  moderated_at timestamptz,
  moderation_note text CHECK (length(moderation_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((status = 'processing') = (completed_at IS NULL)),
  CHECK ((status = 'processing') = (width IS NULL AND height IS NULL))
);
CREATE INDEX charger_photos_gallery_idx ON charger_photos(charger_id, created_at DESC, id DESC)
  WHERE status = 'published';
CREATE INDEX charger_photos_author_idx ON charger_photos(author_id, created_at DESC, id DESC);
CREATE INDEX charger_photos_review_idx ON charger_photos(status, created_at DESC, id DESC);

-- Every deletion path (author, moderation purge, account deletion, charger removal)
-- queues all object keys a photo can occupy.
CREATE FUNCTION queue_charger_photo_objects() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO storage_deletions(object_key)
  SELECT key || OLD.id::text || suffix
  FROM (VALUES ('uploads/', ''),
               ('photos/', '/1600.webp'), ('photos/', '/400.webp'),
               ('held/', '/1600.webp'), ('held/', '/400.webp')) AS k(key, suffix);
  RETURN OLD;
END $$;
CREATE TRIGGER charger_photos_queue_objects AFTER DELETE ON charger_photos
  FOR EACH ROW EXECUTE FUNCTION queue_charger_photo_objects();

CREATE TABLE photo_reports (
  id uuid PRIMARY KEY,
  photo_id uuid NOT NULL REFERENCES charger_photos ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('abuse', 'spam', 'inappropriate', 'privacy', 'other')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolution text CHECK (resolution IN ('dismiss', 'hide', 'suspend_author')),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth_users ON DELETE SET NULL,
  UNIQUE (photo_id, reporter_id),
  CHECK ((resolution IS NULL) = (resolved_at IS NULL))
);
CREATE INDEX photo_reports_open_idx ON photo_reports(created_at, id) WHERE resolution IS NULL;
CREATE INDEX photo_reports_reporter_idx ON photo_reports(reporter_id);

-- Viewer-level blocks of photo authors (separate from contact_blocks).
CREATE TABLE user_blocks (
  id uuid PRIMARY KEY,
  blocker_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX user_blocks_blocked_idx ON user_blocks(blocked_id);

-- Photo upload suspensions (separate from contact_suspensions).
CREATE TABLE photo_upload_suspensions (
  user_id uuid PRIMARY KEY REFERENCES auth_users ON DELETE CASCADE,
  suspended_by uuid REFERENCES auth_users ON DELETE SET NULL,
  note text CHECK (length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE terms_acceptances (
  user_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 64),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, version)
);

-- Optional photo evidence on a charger status report; one report per photo.
ALTER TABLE charger_reports
  ADD COLUMN photo_id uuid REFERENCES charger_photos ON DELETE SET NULL;
CREATE UNIQUE INDEX charger_reports_photo_idx ON charger_reports(photo_id) WHERE photo_id IS NOT NULL;

-- Sign in with Apple refresh tokens for the served provider route, sealed with AUTH_ENCRYPTION_KEY.
ALTER TABLE auth_social_identities ADD COLUMN apple_refresh_token_sealed text;
ALTER TABLE auth_social_identities ADD CONSTRAINT auth_social_identities_apple_token_check
  CHECK (provider = 'apple' OR apple_refresh_token_sealed IS NULL);

-- Apple grants of deleted accounts, revoked through Apple's REST API with retries.
-- client_kind selects the client ID the grant was issued to: 'native' (APPLE_BUNDLE_ID) or 'web' (APPLE_CLIENT_ID).
CREATE TABLE apple_token_revocations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_kind text NOT NULL CHECK (client_kind IN ('native', 'web')),
  refresh_token_sealed text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX apple_token_revocations_due_idx ON apple_token_revocations(next_attempt_at, id);
