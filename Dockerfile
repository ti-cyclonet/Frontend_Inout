# Frontend de InOut para instalaciones on-premise (servidor propio / VPN).
# La nube sigue en Amplify; esta imagen solo se usa con el paquete on-premise
# (Backend_Inout/onprem). Ver docker/README.md.

# Etapa 1: compilación
# Debian (glibc): lmdb, que usa el build de Angular, no trae binario para Alpine (musl)
FROM node:20-bookworm-slim AS builder
WORKDIR /app
COPY package*.json ./
COPY docker/binarios-linux.js docker/
RUN npm ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund \
 && node docker/binarios-linux.js \
 && npm rebuild
COPY . .
RUN npm run build:onprem

# Etapa 2: nginx con los archivos estáticos
FROM nginx:1.27-alpine
COPY --from=builder /app/dist/Frontend_Inout/browser /usr/share/nginx/html
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-inout-runtime-config.sh /docker-entrypoint.d/40-inout-runtime-config.sh
RUN chmod +x /docker-entrypoint.d/40-inout-runtime-config.sh
EXPOSE 80
