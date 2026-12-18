FROM node:24-bookworm-slim

# Prisma's schema engine needs OpenSSL on Debian slim images.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first (cached layer); prisma generate runs in postinstall
# and only needs the schema/config + workspace manifests.
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/prisma.config.ts ./apps/api/
COPY apps/api/prisma ./apps/api/prisma
RUN npm ci

COPY . .
# Generate the Prisma client again now that tsconfig/source are present, then build.
RUN npm run db:generate -w @starter/api && npm run build -w @starter/api

EXPOSE 3000

# Apply pending migrations before starting the API, then run the compiled server.
CMD ["sh", "-c", "npm run db:deploy -w @starter/api && node apps/api/dist/main.js"]
