#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$script_dir/.." && pwd)"
data_dir="$root/src/mediaserver/data"
mkdir -p "$data_dir"

musicpath=${musicpath:-/media/audios}
photopath=${photopath:-/media/photos}
videopath=${videopath:-/media/videos}
media_paths=("$musicpath" "$photopath" "$videopath")
for media_path in "${media_paths[@]}"; do
    if [[ "$media_path" != /* || "$media_path" == / || "$media_path" == */ ||
          "$media_path" == *//* || "/$media_path/" == */./* || "/$media_path/" == */../* ||
          "$media_path/" == /app/* || "$media_path/" == /data/* ]]; then
        echo "Media paths must be canonical absolute container directories outside /app and /data." >&2
        exit 2
    fi
done
for ((i = 0; i < ${#media_paths[@]}; i++)); do
    for ((j = i + 1; j < ${#media_paths[@]}; j++)); do
        if [[ "${media_paths[i]}/" == "${media_paths[j]}/"* || "${media_paths[j]}/" == "${media_paths[i]}/"* ]]; then
            echo "Music, photo, and video container directories must not overlap." >&2
            exit 2
        fi
    done
done

mounts=(--mount "type=bind,src=$data_dir,dst=/data")
if [[ -n "${MUSIC_DIR:-}" ]]; then
    mounts+=(--mount "type=bind,src=$MUSIC_DIR,dst=$musicpath,readonly")
fi
if [[ -n "${PHOTO_DIR:-}" ]]; then
    mounts+=(--mount "type=bind,src=$PHOTO_DIR,dst=$photopath,readonly")
fi
if [[ -n "${VIDEO_DIR:-}" ]]; then
    mounts+=(--mount "type=bind,src=$VIDEO_DIR,dst=$videopath,readonly")
fi

exec docker run -d --name "${MEDIASERVER_NAME:-mediawebapp-mediaserver}" \
    -p "${MEDIASERVER_BIND:-127.0.0.1}:${MEDIASERVER_PORT:-8082}:8082" \
    -e "musicpath=$musicpath" -e "photopath=$photopath" -e "videopath=$videopath" \
    -e "MEDIASERVER_ALLOWED_ORIGINS=${MEDIASERVER_ALLOWED_ORIGINS:-http://localhost:8080,http://127.0.0.1:8080,http://localhost:8081,http://127.0.0.1:8081}" \
    "${mounts[@]}" mediawebapp-mediaserver:v1
