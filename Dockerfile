# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS web
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json ./
COPY frontend/src ./src
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.26.4-bookworm AS backend
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/i2p-queue .

FROM alpine:3.23
RUN addgroup -S -g 10001 queue && adduser -S -D -H -u 10001 -G queue queue \
    && install -d -m 0700 -o queue -g queue /data
COPY --from=backend /out/i2p-queue /usr/local/bin/i2p-queue
COPY --from=web /src/dist /app/web
COPY --from=web /src/node_modules/@fontsource-variable/vazirmatn/LICENSE /app/licenses/vazirmatn.txt
ENV WEB_DIR=/app/web DB_PATH=/data/queue.db BRANDING_DIR=/branding
USER 10001:10001
VOLUME ["/data"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --start-interval=2s CMD ["i2p-queue", "healthcheck"]
ENTRYPOINT ["i2p-queue"]
