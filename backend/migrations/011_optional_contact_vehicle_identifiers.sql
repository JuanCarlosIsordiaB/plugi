-- Allow driver-contact registrations with a VIN, a plate, or both.
-- Missing identifiers are stored as NULL (never ''); plate_region '' remains
-- valid for compact Mexican plates. Existing rows always carry both identifiers.
ALTER TABLE contact_vehicles
  ALTER COLUMN vin DROP NOT NULL,
  ALTER COLUMN plate DROP NOT NULL,
  ALTER COLUMN plate_country DROP NOT NULL,
  ALTER COLUMN plate_region DROP NOT NULL,
  ADD CONSTRAINT contact_vehicles_identifier_check
    CHECK (vin IS NOT NULL OR plate IS NOT NULL),
  ADD CONSTRAINT contact_vehicles_plate_complete_check
    CHECK (
      (plate IS NULL AND plate_country IS NULL AND plate_region IS NULL)
      OR (plate IS NOT NULL AND plate_country IS NOT NULL AND plate_region IS NOT NULL)
    ),
  ADD CONSTRAINT contact_vehicles_nonempty_identifier_check
    CHECK (vin <> '' AND plate <> '' AND plate_country <> '');
