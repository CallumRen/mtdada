#!/bin/sh
set -eu

root_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
package_plugin() {
  package_id=$1
  package_dir="$root_dir/$package_id"
  output_file="$root_dir/$package_id.mtdada-plugin"
  temporary_file="$root_dir/.$package_id.mtdada-plugin.tmp"
  rm -f "$temporary_file"
  (
    cd "$package_dir"
    if [ "$package_id" = kling-v4-official ] || [ "$package_id" = manchuang-seedance ] || [ "$package_id" = naonao ] || [ "$package_id" = video-order-v1 ]; then
      stage=$(mktemp -d)
      trap 'rm -rf "$stage"' EXIT
      cp -R manifest.json README.md docs "$stage/"
      if [ "$package_id" = kling-v4-official ]; then cp LICENSE "$stage/"; fi
      cd "$stage"
      export TZ=UTC
      find . -type f -exec chmod 644 {} + -exec touch -t 200001010000 {} +
    fi
    find manifest.json README.md docs assets web backend LICENSE -type f 2>/dev/null | LC_ALL=C sort | zip -X -q "$temporary_file" -@
  )
  mv "$temporary_file" "$output_file"
}

if [ "${1:-}" = "--protocol" ] && [ "$#" -eq 2 ]; then
  case "$2" in ''|*[!a-z0-9-]*|official-payment-*) exit 2 ;; esac
  [ -f "$root_dir/$2/manifest.json" ]
  node "$root_dir/embed-documentation.mjs" "$2"
  package_plugin "$2"
  exit 0
fi
echo "Usage: $0 --protocol <plugin-id>" >&2
exit 2
