#!/bin/sh
# Run from anywhere. Keep all persistent files in the selected data directory.
set -eu
umask 077
cd "$(dirname "$0")"
: "${MTDADA_HTTP_PORT:=3000}"
: "${MTDADA_BIND_IP:=127.0.0.1}"
: "${MTDADA_BACKEND_ADDR:=$MTDADA_BIND_IP:$MTDADA_HTTP_PORT}"
: "${MTDADA_BACKEND_DATA_DIR:=$PWD/data}"
: "${MTDADA_WEB_INDEX_PATH:=$PWD/web/dist/index.html}"
: "${MTDADA_OFFICIAL_PLUGIN_DIR:=$PWD/plugin-packages}"
: "${MTDADA_DATABASE_DRIVER:=sqlite}"
: "${MTDADA_PUBLIC_BASE_URL:=http://127.0.0.1:$MTDADA_HTTP_PORT}"
: "${MTDADA_CORS_ORIGINS:=$MTDADA_PUBLIC_BASE_URL,http://localhost:$MTDADA_HTTP_PORT,http://127.0.0.1:$MTDADA_HTTP_PORT}"
: "${MTDADA_WORKER_CONCURRENCY:=2}"
: "${MTDADA_CHANNEL_CONCURRENCY:=2}"
: "${MTDADA_REGISTRATION_ENABLED:=false}"
: "${MTDADA_ALLOW_PRIVATE_UPSTREAMS:=false}"
: "${GIN_MODE:=release}"
export MTDADA_HTTP_PORT MTDADA_BACKEND_ADDR MTDADA_BACKEND_DATA_DIR MTDADA_WEB_INDEX_PATH
export MTDADA_OFFICIAL_PLUGIN_DIR MTDADA_DATABASE_DRIVER MTDADA_PUBLIC_BASE_URL MTDADA_CORS_ORIGINS
export MTDADA_WORKER_CONCURRENCY MTDADA_CHANNEL_CONCURRENCY MTDADA_REGISTRATION_ENABLED MTDADA_ALLOW_PRIVATE_UPSTREAMS GIN_MODE
if [ ! -x ./mtdada ] || [ ! -r "$MTDADA_WEB_INDEX_PATH" ]; then
    echo "没有找到可执行程序或前端产物。使用源码时请先执行 sh build.sh。" >&2
    exit 1
fi
if [ ! -d "$MTDADA_OFFICIAL_PLUGIN_DIR" ]; then
    echo "缺少协议包目录 $MTDADA_OFFICIAL_PLUGIN_DIR" >&2
    exit 1
fi
mkdir -p "$MTDADA_BACKEND_DATA_DIR"
if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1 ; then
    echo "未检测到 ffmpeg 和 ffprobe 的完整安装。视频转码、抽帧或预览可能不可用。" >&2
fi
printf '马蹄哒哒 (mtdada) · %s\n监听 %s\n持久化目录 %s\n' "$(cat VERSION)" "$MTDADA_BACKEND_ADDR" "$MTDADA_BACKEND_DATA_DIR"
exec ./mtdada
