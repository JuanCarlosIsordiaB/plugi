import {
  assertProductionEnv,
  readLocalWebCors,
  readTrustProxy,
} from './environment.js';

describe('local web CORS configuration', () => {
  it('disables CORS by default and in production', () => {
    expect(readLocalWebCors({})).toBe(false);
    expect(
      readLocalWebCors({
        WEB_ORIGIN: 'http://localhost:8081',
        NODE_ENV: 'production',
      }),
    ).toBe(false);
  });

  it.each([
    '*',
    'https://localhost:8081',
    'http://localhost.example:8081',
    'http://localhost:8081/path',
    'http://user@localhost:8081',
  ])('rejects invalid WEB_ORIGIN %s', (origin) => {
    expect(() => readLocalWebCors({ WEB_ORIGIN: origin })).toThrow(
      'WEB_ORIGIN',
    );
  });
});

describe('production environment', () => {
  it('refuses to skip email verification only in production', () => {
    const env = { SKIP_EMAIL_VERIFICATION: 'true' };
    expect(() => assertProductionEnv(env)).not.toThrow();
    expect(() =>
      assertProductionEnv({ ...env, NODE_ENV: 'production' }),
    ).toThrow('SKIP_EMAIL_VERIFICATION');
    expect(() => assertProductionEnv({ NODE_ENV: 'production' })).not.toThrow();
  });
});

describe('trusted proxy configuration', () => {
  it('requires an explicit choice in production', () => {
    const NODE_ENV = 'production';
    expect(() => readTrustProxy({ NODE_ENV })).toThrow('Set TRUST_PROXY');
    expect(readTrustProxy({ NODE_ENV, TRUST_PROXY: 'none' })).toBeUndefined();
    expect(readTrustProxy({ NODE_ENV, TRUST_PROXY: '1' })).toBe(1);
  });

  it('keeps the socket address when TRUST_PROXY is unset or empty', () => {
    expect(readTrustProxy({})).toBeUndefined();
    expect(readTrustProxy({ TRUST_PROXY: '  ' })).toBeUndefined();
  });

  it.each([
    ['loopback', 'loopback'],
    ['loopback, uniquelocal', 'loopback,uniquelocal'],
    ['linklocal', 'linklocal'],
    [
      '10.0.0.1, 172.16.0.0/12, ::1, fd00::/8',
      '10.0.0.1,172.16.0.0/12,::1,fd00::/8',
    ],
    ['1', 1],
    ['3', 3],
  ])('accepts TRUST_PROXY %s', (value, expected) => {
    expect(readTrustProxy({ TRUST_PROXY: value })).toBe(expected);
  });

  it.each([
    'true',
    'false',
    '*',
    '0',
    '11',
    '-1',
    '1.5',
    'loopback,',
    'localhost',
    '10.0.0.0/33',
    '::/129',
    '10.0.0.0/8/1',
    '10.0.0.0/abc',
    '300.0.0.1',
  ])('rejects TRUST_PROXY %s', (value) => {
    expect(() => readTrustProxy({ TRUST_PROXY: value })).toThrow('TRUST_PROXY');
  });
});
