CREATE TABLE user_favorites (
  user_id    uuid        NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  station_id uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, station_id)
);

CREATE INDEX user_favorites_station_idx ON user_favorites (station_id);
