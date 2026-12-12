-- Photos of a whole station share the charger photo table, filter, moderation, and
-- deletion queue. Each photo belongs to exactly one charger or one station.
ALTER TABLE charger_photos
  ADD COLUMN station_id uuid REFERENCES charging_stations ON DELETE CASCADE,
  ALTER COLUMN charger_id DROP NOT NULL,
  ADD CONSTRAINT charger_photos_subject_check CHECK (num_nonnulls(charger_id, station_id) = 1);
CREATE INDEX charger_photos_station_gallery_idx ON charger_photos(station_id, created_at DESC, id DESC)
  WHERE status = 'published';
