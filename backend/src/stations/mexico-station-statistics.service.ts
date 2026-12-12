import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { MexicoStateBoundaries } from './mexico-state-boundaries.js';

type StationCount = {
  longitude: number;
  latitude: number;
  chargerCount: number;
};
const stateNames = new Intl.Collator('es-MX');

@Injectable()
export class MexicoStationStatistics {
  private locations = new Map<string, string | null>();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MexicoStateBoundaries)
    private readonly boundaries: MexicoStateBoundaries,
  ) {}

  async get() {
    const index = await this.boundaries.get();
    const { south, west, north, east } = index.bounds;
    const { rows } = await this.db.query<StationCount>(
      `SELECT s.longitude, s.latitude, count(c.id)::int AS "chargerCount"
       FROM charging_stations s LEFT JOIN station_chargers c ON c.station_id = s.id
       WHERE s.latitude BETWEEN $1 AND $3 AND s.longitude BETWEEN $2 AND $4
       GROUP BY s.id`,
      [south, west, north, east],
    );
    const states = index.states.map(({ code, name }) => ({
      code,
      name,
      chargerCount: 0,
      stationCount: 0,
    }));
    const totals = new Map(states.map((state) => [state.code, state]));
    let stationCount = 0,
      chargerCount = 0;
    // Refresh counts every time. Retain geographic lookups only for current coordinates.
    const locations = new Map<string, string | null>();
    for (const station of rows) {
      const key = station.longitude + ',' + station.latitude;
      let code = locations.get(key);
      if (code === undefined) code = this.locations.get(key);
      if (code === undefined)
        code = index.locate(station.longitude, station.latitude) ?? null;
      locations.set(key, code);
      if (code === null) continue;
      const state = totals.get(code)!;
      state.stationCount++;
      state.chargerCount += station.chargerCount;
      stationCount++;
      chargerCount += station.chargerCount;
    }
    this.locations = locations;
    states.sort(
      (a, b) =>
        b.chargerCount - a.chargerCount || stateNames.compare(a.name, b.name),
    );
    return { chargerCount, stationCount, states };
  }
}
