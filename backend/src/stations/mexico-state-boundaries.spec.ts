import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  MexicoStateBoundaries,
  MexicoStateIndex,
} from './mexico-state-boundaries.js';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'plugi-mexico-states-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function writeAsset(name: string, contents: Buffer) {
  const file = pathToFileURL(join(dir, name));
  await writeFile(file, contents);
  return file;
}

function compress(features: unknown[]) {
  return gzipSync(
    features.map((feature) => JSON.stringify(feature)).join('\n'),
  );
}

function square(x: number, y: number, size: number) {
  return [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ];
}

function collection() {
  const features = Array.from({ length: 32 }, (_, i) => ({
    type: 'Feature',
    properties: {
      code: String(i + 1).padStart(2, '0'),
      name: 'State ' + (i + 1),
    },
    geometry:
      i === 0
        ? {
            type: 'MultiPolygon',
            coordinates: [
              [square(0, 0, 4), square(1, 1, 1)],
              [square(-2, 0, 1)],
            ],
          }
        : { type: 'Polygon', coordinates: [square(i * 4, 0, 4)] },
  }));
  return features.reverse();
}

it('includes islands and all polygon edges, excludes holes, and resolves shared borders by INEGI code', async () => {
  const index = await MexicoStateIndex.load(
    await writeAsset('valid.gz', compress(collection())),
  );
  expect(index.locate(-1.5, 0.5)).toBe('01');
  expect(index.locate(-0.5, 0.5)).toBeUndefined();
  expect(index.locate(1.5, 1.5)).toBeUndefined();
  expect(index.locate(1, 1.5)).toBe('01');
  expect(index.locate(4, 2)).toBe('01');
  expect(index.locate(4, 4)).toBe('01');
  expect(index.locate(4.01, 2)).toBe('02');
});

it('rejects missing and duplicate state codes and incomplete geometry', async () => {
  const missing = collection();
  missing.pop();
  const duplicate = collection();
  duplicate[0].properties.code = '01';
  const broken = collection();
  broken[0].geometry.coordinates = [];
  for (const features of [missing, duplicate, broken]) {
    const file = await writeAsset('invalid.gz', compress(features));
    await expect(MexicoStateIndex.load(file)).rejects.toThrow();
  }
});

it('loads on demand, shares concurrent requests, and retries after missing and truncated assets', async () => {
  const missing = pathToFileURL(join(dir, 'missing.gz'));
  const truncated = await writeAsset(
    'truncated.gz',
    compress(collection()).subarray(0, -4),
  );
  const load = MexicoStateIndex.load.bind(MexicoStateIndex);
  const loader = vi
    .spyOn(MexicoStateIndex, 'load')
    .mockImplementationOnce(() => load(missing))
    .mockImplementationOnce(() => load(truncated));
  const module = await Test.createTestingModule({
    providers: [MexicoStateBoundaries],
  }).compile();
  try {
    await module.init();
    expect(loader).not.toHaveBeenCalled();
    const catalog = module.get(MexicoStateBoundaries);
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(catalog.get()).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    }
    const first = catalog.get();
    expect(catalog.get()).toBe(first);
    const index = await first;
    expect(index.locate(-99.1332, 19.4326)).toBe('09');
    expect(index.locate(-100.3161, 25.6866)).toBe('19');
    expect(index.locate(-106.485, 31.7619)).toBeUndefined(); // El Paso
    expect(catalog.get()).toBe(first);
    expect(loader).toHaveBeenCalledTimes(3);
  } finally {
    loader.mockRestore();
    await module.close();
  }
});
