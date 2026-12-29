#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="$ROOT_DIR/crates/maimai-engine"
OUT_DIR="$ROOT_DIR/src/wasm"

echo "Building maimai-engine (wasm32-unknown-unknown)..."
cargo build \
  --manifest-path "$CRATE_DIR/Cargo.toml" \
  --target wasm32-unknown-unknown \
  --release

mkdir -p "$OUT_DIR"

echo "Running wasm-bindgen..."
wasm-bindgen \
  "$CRATE_DIR/target/wasm32-unknown-unknown/release/maimai_engine.wasm" \
  --out-dir "$OUT_DIR" \
  --target web \
  --typescript

echo "WASM build complete -> $OUT_DIR"
