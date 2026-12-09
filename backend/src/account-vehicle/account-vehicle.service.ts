import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AuthSecrets } from '../auth/credentials.js';
import { bodyFields, stringField } from '../auth/input.js';
import { Sessions } from '../auth/session.service.js';
import { plateNumber, vin } from '../vehicle-contact/input.js';

interface VehicleRow {
  make: string;
  model: string;
  plate_sealed: string | null;
  vin_sealed: string | null;
}

function vehicleName(value: unknown, field: string) {
  const text = stringField(value, field, 80);
  if (/[\p{Cc}\p{Cf}]/u.test(text))
    throw new BadRequestException('Invalid ' + field + '.');
  return text.trim();
}

@Injectable()
export class AccountVehicleService {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(AuthSecrets) private readonly secrets: AuthSecrets,
  ) {}

  get(header?: string) {
    return this.sessions.authenticated(header, async (client, user) => {
      const { rows } = await client.query<VehicleRow>(
        'SELECT make, model, plate_sealed, vin_sealed FROM account_vehicles WHERE user_id=$1',
        [user.id],
      );
      const row = rows[0];
      if (!row) return { vehicle: null };
      return {
        vehicle: {
          make: row.make,
          model: row.model,
          plate:
            row.plate_sealed === null
              ? null
              : this.secrets.open(row.plate_sealed),
          vin:
            row.vin_sealed === null ? null : this.secrets.open(row.vin_sealed),
        },
      };
    });
  }

  replace(header: string | undefined, input: unknown) {
    return this.sessions.authenticated(header, async (client, user) => {
      const data = bodyFields(input, ['make', 'model', 'plate', 'vin']);
      if (data.plate !== undefined && data.vin !== undefined)
        throw new BadRequestException('Use one vehicle identifier.');
      const vehicle = {
        make: vehicleName(data.make, 'make'),
        model: vehicleName(data.model, 'model'),
        plate: data.plate === undefined ? null : plateNumber(data.plate),
        vin: data.vin === undefined ? null : vin(data.vin),
      };
      await client.query(
        `INSERT INTO account_vehicles (user_id, make, model, plate_sealed, vin_sealed)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id) DO UPDATE SET
           make=EXCLUDED.make, model=EXCLUDED.model,
           plate_sealed=EXCLUDED.plate_sealed, vin_sealed=EXCLUDED.vin_sealed`,
        [
          user.id,
          vehicle.make,
          vehicle.model,
          vehicle.plate === null ? null : this.secrets.seal(vehicle.plate),
          vehicle.vin === null ? null : this.secrets.seal(vehicle.vin),
        ],
      );
      return { vehicle };
    });
  }

  remove(header?: string) {
    return this.sessions.authenticated(header, async (client, user) => {
      await client.query('DELETE FROM account_vehicles WHERE user_id=$1', [
        user.id,
      ]);
    });
  }
}
