#!/bin/bash
# Films the given scenes, three at a time. Words: <work folder> <scene> [<scene> ...]
here="$(cd "$(dirname "$0")" && pwd)"; work="$1"; shift; mkdir -p "$work/final"
node "$here/world.js" "$work" > "$work/world.log" 2>&1 & world=$!; trap "kill $world 2>/dev/null" EXIT; sleep 1
for scene in "$@"; do node "$here/record.js" "$work" "$work/final" "$scene" & running+=($!); done; for one in "${running[@]}"; do wait $one; done
