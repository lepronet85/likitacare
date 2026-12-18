import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';

// The repository keeps a single .env at the workspace root. When the Prisma CLI
// runs from apps/api, load it before reading DATABASE_URL.
for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

// Fallback keeps `prisma generate` (postinstall, Docker build) working without
// a .env file; migrations/commands always receive the real DATABASE_URL.
const databaseUrl = process.env['DATABASE_URL'] ?? 'postgresql://starter:starter@localhost:5432/starter';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: databaseUrl,
  },
});
