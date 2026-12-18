FROM node:24-bookworm-slim AS build

WORKDIR /app

# Cached dependency layer (workspace manifests + Prisma schema/config for the API postinstall).
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/prisma.config.ts ./apps/api/
COPY apps/api/prisma ./apps/api/prisma
RUN npm ci

COPY . .
RUN npm run build -w @starter/web

FROM nginx:1.27-alpine

COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist/web/browser /usr/share/nginx/html

EXPOSE 80
