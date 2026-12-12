import type { DatabaseService } from '../database/database.service.js';
import type { MexicoStateBoundaries } from './mexico-state-boundaries.js';
import { MexicoStationStatistics } from './mexico-station-statistics.service.js';
import type { Stations } from './stations.service.js';

it('keeps geographic lookups across state requests and drops those of departed stations', async () => {
  // Two adjacent unit squares.
  const states = ['01', '02'].map((code, west) => ({
    code,
    name: code,
    bounds: { west, south: 0, east: west + 0.9, north: 1 },
  }));
  const locate = vi.fn((x: number) => (x < 1 ? '01' : '02'));
  const index = {
    states,
    bounds: { west: 0, south: 0, east: 2, north: 1 },
    locate,
  };
  let longitudes = [0.5, 1.5];
  const current = (west: number, east: number) =>
    longitudes
      .filter((x) => x >= west && x <= east)
      .map((longitude) => ({
        id: String(longitude),
        name: 'Fixture',
        longitude,
        latitude: 0.5,
        chargerCount: 1,
        counts: { available: 1 },
      }));
  const statistics = new MexicoStationStatistics(
    {
      query: () => Promise.resolve({ rows: current(0, 2) }),
    } as unknown as DatabaseService,
    { get: () => Promise.resolve(index) } as unknown as MexicoStateBoundaries,
    {
      list: ({ west, east }: { west: number; east: number }) =>
        Promise.resolve(current(west, east)),
    } as unknown as Stations,
  );

  await statistics.getState('01');
  await statistics.getState('02');
  expect(locate).toHaveBeenCalledTimes(2);
  await statistics.get();
  await statistics.getState('01');
  await statistics.getState('02');
  expect(locate).toHaveBeenCalledTimes(2);

  longitudes = [1.5];
  expect(await statistics.getState('01')).toMatchObject({ stationCount: 0 });
  longitudes = [0.5, 1.5];
  await statistics.get();
  expect(locate).toHaveBeenCalledTimes(3);
});
