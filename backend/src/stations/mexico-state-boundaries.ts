import { createReadStream, existsSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export type Bounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};
type Ring = { points: Float64Array; bounds: Bounds; bands: number[][] };
type Polygon = Ring[];
type State = {
  code: string;
  name: string;
  polygons: Polygon[];
  bounds: Bounds;
};

function bounds(): Bounds {
  return { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity };
}

function include(box: Bounds, x: number, y: number) {
  box.west = Math.min(box.west, x);
  box.east = Math.max(box.east, x);
  box.south = Math.min(box.south, y);
  box.north = Math.max(box.north, y);
}

export function inBounds(box: Bounds, x: number, y: number) {
  return x >= box.west && x <= box.east && y >= box.south && y <= box.north;
}

function bandFor(ring: Ring, y: number) {
  return Math.min(
    ring.bands.length - 1,
    Math.floor(
      ((y - ring.bounds.south) / (ring.bounds.north - ring.bounds.south)) *
        ring.bands.length,
    ),
  );
}

function invalidGeometry(): never {
  throw new Error('Invalid Mexican state boundaries.');
}

function indexRing(input: unknown): Ring {
  if (!Array.isArray(input) || input.length < 4) return invalidGeometry();
  const points = new Float64Array(2 * input.length);
  const box = bounds();
  for (let i = 0; i < input.length; i++) {
    const point: unknown = input[i];
    if (!Array.isArray(point)) return invalidGeometry();
    const [x, y] = point as unknown[];
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      Math.abs(x) > 180 ||
      Math.abs(y) > 90
    )
      return invalidGeometry();
    points[2 * i] = x;
    points[2 * i + 1] = y;
    include(box, x, y);
  }
  if (
    box.south === box.north ||
    box.west === box.east ||
    points[0] !== points.at(-2) ||
    points[1] !== points.at(-1)
  )
    return invalidGeometry();

  // Each crossing test visits only edges which span the point's latitude band.
  const bandCount = Math.min(256, Math.ceil(input.length / 32));
  const ring: Ring = {
    points,
    bounds: box,
    bands: Array.from({ length: bandCount }, () => []),
  };
  for (let i = 0; i < points.length - 2; i += 2) {
    const first = bandFor(ring, Math.min(points[i + 1], points[i + 3]));
    const last = bandFor(ring, Math.max(points[i + 1], points[i + 3]));
    for (let band = first; band <= last; band++) ring.bands[band].push(i);
  }
  return ring;
}

function indexPolygon(input: unknown): Polygon {
  if (!Array.isArray(input) || !input.length) return invalidGeometry();
  return input.map(indexRing);
}

function ringLocation(ring: Ring, x: number, y: number) {
  if (!inBounds(ring.bounds, x, y)) return 'outside';
  const { points } = ring;
  let inside = false;
  for (const i of ring.bands[bandFor(ring, y)]) {
    const ax = points[i],
      ay = points[i + 1],
      bx = points[i + 2],
      by = points[i + 3];
    const dx = bx - ax,
      dy = by - ay;
    // Allow for floating-point error when testing a point along a sloping border.
    if (
      x >= Math.min(ax, bx) &&
      x <= Math.max(ax, bx) &&
      y >= Math.min(ay, by) &&
      y <= Math.max(ay, by) &&
      Math.abs((x - ax) * dy - (y - ay) * dx) <=
        1e-12 * (Math.abs(dx) + Math.abs(dy))
    )
      return 'border';
    if (ay > y !== by > y && x < (dx * (y - ay)) / dy + ax) inside = !inside;
  }
  return inside ? 'inside' : 'outside';
}

function covers(polygon: Polygon, x: number, y: number) {
  const exterior = ringLocation(polygon[0], x, y);
  if (exterior !== 'inside') return exterior === 'border';
  for (let i = 1; i < polygon.length; i++) {
    if (ringLocation(polygon[i], x, y) === 'inside') return false;
  }
  return true;
}

function indexState(input: unknown): State {
  if (!input || typeof input !== 'object') return invalidGeometry();
  const { type, properties, geometry } = input as {
    type?: unknown;
    properties?: { code?: unknown; name?: unknown };
    geometry?: { type?: unknown; coordinates?: unknown };
  };
  if (type !== 'Feature' || !properties || !geometry) return invalidGeometry();
  const { code, name } = properties;
  if (
    typeof code !== 'string' ||
    !/^(0[1-9]|[12][0-9]|3[0-2])$/.test(code) ||
    typeof name !== 'string' ||
    !name.trim()
  )
    return invalidGeometry();
  const raw =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  if (
    (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') ||
    !Array.isArray(raw) ||
    !raw.length
  )
    return invalidGeometry();
  const polygons = raw.map(indexPolygon);
  const box = bounds();
  for (const [outer] of polygons) {
    include(box, outer.bounds.west, outer.bounds.south);
    include(box, outer.bounds.east, outer.bounds.north);
  }
  return { code, name, polygons, bounds: box };
}

export class MexicoStateIndex {
  readonly bounds = bounds();

  private constructor(readonly states: State[]) {
    if (
      states.length !== 32 ||
      new Set(states.map((state) => state.code)).size !== 32
    )
      invalidGeometry();
    // The lower INEGI code owns a point on a shared border.
    states.sort((a, b) => Number(a.code) - Number(b.code));
    for (const state of states) {
      include(this.bounds, state.bounds.west, state.bounds.south);
      include(this.bounds, state.bounds.east, state.bounds.north);
    }
  }

  static async load(file: URL) {
    const states: State[] = [];
    function addFeature(line: string) {
      if (states.length >= 32) invalidGeometry();
      states.push(indexState(JSON.parse(line) as unknown));
    }
    await pipeline(
      createReadStream(file),
      createGunzip().setEncoding('utf8'),
      async (chunks: AsyncIterable<string>) => {
        let partial = '';
        for await (const chunk of chunks) {
          const lines = chunk.split('\n');
          const tail = lines.pop()!;
          for (const line of lines) {
            addFeature(partial + line);
            partial = '';
          }
          partial += tail;
        }
        if (partial) addFeature(partial);
      },
    );
    return new MexicoStateIndex(states);
  }

  locate(x: number, y: number) {
    return this.states.find(
      (state) =>
        inBounds(state.bounds, x, y) &&
        state.polygons.some((polygon) => covers(polygon, x, y)),
    )?.code;
  }
}

const bundled = new URL('../data/mexico-states.ndjson.gz', import.meta.url);
const source = new URL('../../data/mexico-states.ndjson.gz', import.meta.url);

@Injectable()
export class MexicoStateBoundaries {
  private loading?: Promise<MexicoStateIndex>;

  get() {
    return (this.loading ??= MexicoStateIndex.load(
      existsSync(bundled) ? bundled : source,
    ).catch(() => {
      this.loading = undefined;
      throw new ServiceUnavailableException(
        'Mexican state boundaries are unavailable.',
      );
    }));
  }
}
