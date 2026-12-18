FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY . .
RUN npm ci \
  && npm run build -w @starter/web

FROM nginx:1.27-alpine

COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist/web/browser /usr/share/nginx/html

EXPOSE 80
