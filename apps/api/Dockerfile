FROM node:24-bookworm-slim

# Prisma's schema engine needs OpenSSL on Debian slim images.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY . .
RUN npm ci \
  && npm run build -w @starter/api

EXPOSE 3000

# Apply pending migrations before starting the API, then run the compiled server.
CMD ["sh", "-c", "npm run db:deploy -w @starter/api && node apps/api/dist/main.js"]
