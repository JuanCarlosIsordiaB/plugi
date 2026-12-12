import type { PoolConfig } from 'pg';

const requiredVariables = [
  'PGHOST',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
] as const;

export function readPostgresConfig(env: NodeJS.ProcessEnv): PoolConfig {
  const missing = requiredVariables.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing PostgreSQL configuration: ${missing.join(', ')}.`);
  }

  const port = Number(env.PGPORT);
  if (!/^\d+$/.test(env.PGPORT ?? '') || port < 1 || port > 65535) {
    throw new Error('PGPORT must be an integer from 1 to 65535.');
  }

  // node-postgres reads PGSSLMODE itself and connects in plain text when it is unset.
  const local = /^(localhost|127\.0\.0\.1|::1|\/.*)$/.test(env.PGHOST ?? '');
  if (
    env.NODE_ENV === 'production' &&
    !local &&
    !['verify-full', 'disable'].includes(env.PGSSLMODE ?? '')
  )
    throw new Error(
      'Set PGSSLMODE to verify-full in production, or to disable if PostgreSQL is only reachable over a private network. Trust a private CA with NODE_EXTRA_CA_CERTS.',
    );

  return {
    host: env.PGHOST,
    port,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    connectionTimeoutMillis: 5_000,
  };
}
