#!/bin/sh
# Linux source build. Includes SQLite via cgo.
set -eu
cd "$(dirname "$0")"
version=$(tr -d '\r\n' < VERSION)
(
    cd web
    bun install --frozen-lockfile --ignore-scripts
    bun run typecheck
    RAYON_NUM_THREADS=${RAYON_NUM_THREADS:-4} bun --bun ./node_modules/vite/bin/vite.js build
)
(
    cd backend
    CGO_ENABLED=1 go build -buildvcs=false -trimpath -tags 'netgo osusergo sqlite_omit_load_extension' \
        -ldflags "-s -w -linkmode external -extldflags -static -X mtdada/backend/internal/buildinfo.Version=$version" -o ../mtdada ./cmd/server
)
echo "构建完成。运行 ./start.sh 启动服务。"
