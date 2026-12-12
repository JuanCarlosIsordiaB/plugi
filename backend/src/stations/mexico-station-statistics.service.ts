import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import {
  inBounds,
  MexicoStateBoundaries,
  type Bounds,
  type MexicoStateIndex,
} from './mexico-state-boundaries.js';
import { Stations } from './stations.service.js';

type Point = { longitude: number; latitude: number };
type Location = Point & { code: string | null };
type StationCount = Point & { chargerCount: number };
const spanish = new Intl.Collator('es-MX');

@Injectable()
export class MexicoStationStatistics {
  private locations = new Map<string, Location>();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MexicoStateBoundaries)
    private readonly boundaries: MexicoStateBoundaries,
    @Inject(Stations) private readonly stations: Stations,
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
    const codes = this.locate(index, index.bounds, rows);
    for (const [i, station] of rows.entries()) {
      const code = codes[i];
      if (code === null) continue;
      const state = totals.get(code)!;
      state.stationCount++;
      state.chargerCount += station.chargerCount;
      stationCount++;
      chargerCount += station.chargerCount;
    }
    states.sort(
      (a, b) =>
        b.chargerCount - a.chargerCount || spanish.compare(a.name, b.name),
    );
    return { chargerCount, stationCount, states };
  }

  async getState(code: string) {
    const index = await this.boundaries.get();
    const state = index.states.find((candidate) => candidate.code === code);
    if (!state) throw new NotFoundException('State not found.');
    const nearby = await this.stations.list({
      ...state.bounds,
      limit: null,
      includeChargers: false,
    });
    const codes = this.locate(index, state.bounds, nearby);
    const located = nearby
      .filter((_, i) => codes[i] === code)
      .map((station) => ({
        station,
        chargerCount: Object.values(station.counts).reduce((a, b) => a + b, 0),
      }))
      .sort(
        (a, b) =>
          b.chargerCount - a.chargerCount ||
          spanish.compare(a.station.name, b.station.name) ||
          (a.station.id < b.station.id ? -1 : 1),
      );
    return {
      code,
      name: state.name,
      chargerCount: located.reduce((sum, entry) => sum + entry.chargerCount, 0),
      stationCount: located.length,
      stations: located.map(({ station }) => station),
    };
  }

  /**
   * Returns the state code for each station. `stations` must be every current station
   * in `area`: cached lookups there are replaced, and those elsewhere are retained.
   */
  private locate(index: MexicoStateIndex, area: Bounds, stations: Point[]) {
    const locations = new Map<string, Location>();
    const codes = stations.map(({ longitude, latitude }) => {
      const key = longitude + ',' + latitude;
      const location = locations.get(key) ??
        this.locations.get(key) ?? {
          longitude,
          latitude,
          code: index.locate(longitude, latitude) ?? null,
        };
      locations.set(key, location);
      return location.code;
    });
    for (const [key, location] of this.locations) {
      if (!inBounds(area, location.longitude, location.latitude))
        locations.set(key, location);
    }
    this.locations = locations;
    return codes;
  }
}
