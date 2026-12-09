#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
OUT="${1:-./dist}"
mkdir -p "$OUT"
./node_modules/.bin/esbuild src/main.js --bundle --external:obsidian --format=cjs --target=es2018 --minify=false --outfile="$OUT/main.js"
cp manifest.json styles.css "$OUT/"
echo "built → $OUT"
