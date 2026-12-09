CREATE TABLE account_vehicles (
  user_id uuid PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  make text NOT NULL CHECK (length(make) BETWEEN 1 AND 80),
  model text NOT NULL CHECK (length(model) BETWEEN 1 AND 80),
  plate_sealed text,
  vin_sealed text,
  CHECK (plate_sealed IS NULL OR vin_sealed IS NULL)
);
