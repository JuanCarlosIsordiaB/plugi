-- User complaints handled by administrators. They are deleted with their author's
-- account and survive the removal of the station or of the resolving administrator.
CREATE TABLE complaints (
  id uuid PRIMARY KEY,
  author_id uuid NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('station', 'account', 'app', 'other')),
  station_id uuid REFERENCES charging_stations ON DELETE SET NULL,
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth_users ON DELETE SET NULL,
  resolution_note text CHECK (length(resolution_note) <= 500),
  CHECK (resolved_at IS NOT NULL OR (resolved_by IS NULL AND resolution_note IS NULL))
);
CREATE INDEX complaints_open_idx ON complaints(created_at, id) WHERE resolved_at IS NULL;
CREATE INDEX complaints_resolved_idx ON complaints(resolved_at DESC, id DESC)
  WHERE resolved_at IS NOT NULL;
CREATE INDEX complaints_author_idx ON complaints(author_id, created_at DESC);
CREATE INDEX complaints_station_idx ON complaints(station_id);
