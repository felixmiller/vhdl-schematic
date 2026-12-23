# Surfer's web build (vhdl-schematic's waveform viewer), as in Surfer's CI
# job pages_build at v0.7.0: Rust with the wasm32 target and trunk 0.21.14
# (trunk fetches its wasm-bindgen and wasm-opt at build time).
FROM rust:1.95-bookworm
RUN rustup target add wasm32-unknown-unknown \
 && apt-get update -y && apt-get install -y --no-install-recommends python3-dev \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/trunk-rs/trunk/releases/download/v0.21.14/trunk-x86_64-unknown-linux-gnu.tar.gz \
    | tar -xz -C /usr/local/bin trunk
