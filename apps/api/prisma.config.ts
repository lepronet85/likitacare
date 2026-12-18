import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';

// The repository keeps a single .env at the workspace root. When the Prisma CLI
// runs from apps/api, load it before reading the connection settings.
for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

function buildDatabaseUrl(): string {
  const env = process.env;
  const user = encodeURIComponent(env['DB_USER'] ?? 'starter');
  const password = encodeURIComponent(env['DB_PASSWORD'] ?? 'starter');
  const host = env['DB_HOST'] ?? 'localhost';
  const port = env['DB_PORT'] ?? '5432';
  const database = env['DB_NAME'] ?? 'starter';
  return 'postgresql://' + user + ':' + password + '@' + host + ':' + port + '/' + database;
}

// DATABASE_URL stays optional: when omitted it is assembled from DB_* values.
const databaseUrl = process.env['DATABASE_URL'] ?? buildDatabaseUrl();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: databaseUrl,
  },
});
