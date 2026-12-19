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
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/i2p-queue . \
    && install -d -m 0700 /out/data

FROM alpine:3.23
COPY --from=backend --chown=10001:10001 --chmod=0700 /out/data /data
COPY --from=backend /out/i2p-queue /usr/local/bin/i2p-queue
COPY --from=web /src/dist /app/web
COPY --from=web /src/node_modules/@fontsource-variable/vazirmatn/LICENSE /app/licenses/vazirmatn.txt
COPY --chmod=u=rwX,go=rX assets/branding/*.webp /app/branding/
COPY --chmod=0644 backend/fonts/OFL.txt /app/licenses/vazirmatn-pdf.txt
ENV WEB_DIR=/app/web DB_PATH=/data/queue.db BRANDING_DIR=/app/branding
USER 10001:10001
VOLUME ["/data"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --start-interval=2s CMD ["i2p-queue", "healthcheck"]
ENTRYPOINT ["i2p-queue"]
