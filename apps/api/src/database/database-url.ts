/**
 * Builds the PostgreSQL connection URL from the DB_* variables.
 * Keeping the credentials out of a literal `postgresql://user:password@host`
 * URL avoids secret-scanner false positives; real credentials come from the
 * environment (.env locally, Compose environment in containers).
 */
export function buildDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const user = encodeURIComponent(env['DB_USER'] ?? 'starter');
  const password = encodeURIComponent(env['DB_PASSWORD'] ?? 'starter');
  const host = env['DB_HOST'] ?? 'localhost';
  const port = env['DB_PORT'] ?? '5432';
  const database = env['DB_NAME'] ?? 'starter';
  return 'postgresql://' + user + ':' + password + '@' + host + ':' + port + '/' + database;
}

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv): string {
  return env['DATABASE_URL'] ?? buildDatabaseUrl(env);
}
