#!/usr/bin/env bash
set -euo pipefail

target=$1
version=$2
package="thunder-$version-$target"
binary_dir="target/$target/release"
mkdir -p uploads

env "CC_${target//-/_}=musl-gcc" cargo build --release --target "$target"
upx --lzma "$binary_dir/thunder"
"$binary_dir/thunder" --version
cargo deb --deb-version "$version" --target "$target" --no-build --no-strip --output "uploads/$package.deb"
tar -czf "uploads/$package.tar.gz" -C "$binary_dir" thunder
(cd uploads && sha256sum "$package.tar.gz" > "$package.tar.gz.sha256")
