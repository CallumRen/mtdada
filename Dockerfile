FROM oven/bun:1.3.13 AS frontend
WORKDIR /src/web
COPY web/package.json web/bun.lock web/bunfig.toml ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY VERSION CHANGELOG.md /src/
COPY backend/internal/app/*.json /src/backend/internal/app/
COPY web ./
ENV RAYON_NUM_THREADS=4
RUN bun --bun ./node_modules/typescript/bin/tsc --noEmit && bun --bun ./node_modules/vite/bin/vite.js build

FROM golang:1.25-alpine AS backend
RUN apk add --no-cache build-base
WORKDIR /src/backend
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}
COPY backend/go.mod backend/go.sum ./
COPY backend/third_party ./third_party
RUN go mod download
COPY backend ./
COPY VERSION /src/VERSION
RUN version="$(tr -d '\r\n' < /src/VERSION)" && CGO_ENABLED=1 go build -buildvcs=false -trimpath \
    -tags 'netgo osusergo sqlite_omit_load_extension' \
    -ldflags "-s -w -X mtdada/backend/internal/buildinfo.Version=$version" -o /out/mtdada ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata ffmpeg postgresql17-client \
    && addgroup -S app && adduser -S -G app app && mkdir /data && chown app:app /data
WORKDIR /app
COPY --from=backend /out/mtdada ./mtdada
COPY --from=frontend /src/web/dist/ ./web/dist/
COPY plugin-packages/*.mtdada-plugin ./plugin-packages/
COPY LICENSE* NOTICE* VERSION start.sh ./
RUN chmod +x mtdada start.sh
ENV MTDADA_BACKEND_ADDR=:8080 MTDADA_BACKEND_DATA_DIR=/data
USER app
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD wget -qO- http://127.0.0.1:8080/api/health/ready >/dev/null || exit 1
ENTRYPOINT ["./start.sh"]
