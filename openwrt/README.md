# OpenWrt / LuCI packages

This directory is the Thunder OpenWrt package feed. It contains a `thunder` package for
the Rust binary compiled from this repository and `luci-app-thunder` for
service management. The LuCI app uses JavaScript views and a small rpcd ucode
plugin (`luci.thunder`) for status, logs, configuration, and service actions.
The ucode plugin only adapts authenticated LuCI RPC calls to UCI and the
existing `/etc/init.d/thunder` / Rust CLI; download and core initialization
remain in Rust.

## Build

From an OpenWrt build tree, add this directory as a feed, then select the
packages in menuconfig:

```sh
echo 'src-link thunder /path/to/thunder/openwrt' >> feeds.conf
./scripts/feeds update thunder
./scripts/feeds install thunder luci-app-thunder
make menuconfig
```

Compile the Rust executable for the router first. Install Zig, Rust's
`aarch64-unknown-linux-musl` target, and `cargo-zigbuild`, then build and pass
the resulting binary into the OpenWrt SDK:

```sh
export CC_aarch64_unknown_linux_musl="zig cc -target aarch64-linux-musl"
export CXX_aarch64_unknown_linux_musl="zig c++ -target aarch64-linux-musl"
export AR_aarch64_unknown_linux_musl="zig ar"
cargo zigbuild --release --target aarch64-unknown-linux-musl
export THUNDER_BIN="$PWD/target/aarch64-unknown-linux-musl/release/thunder"
make package/feeds/thunder/thunder/compile
```

### Install packages over SSH on OpenWrt 25.12

If you built unsigned local APKs, copy both packages to the router and install
them with OpenWrt's APK package manager:

```sh
apk add --allow-untrusted /tmp/thunder-*.apk /tmp/luci-app-thunder-*.apk
```

Use this only for packages obtained from a source you trust. This option applies
to these local APK files; it does not configure the router to trust an
unsigned package feed. For a private feed, sign its packages with your own
APK key and install the corresponding public key on the router instead.

After installing the packages, open **Services → 迅雷** in LuCI. Use
**Download and initialize core** to fetch and extract the official Synology
SPK, then start the service. The download is initiated only by that explicit
button or `/etc/init.d/thunder install`; it requires router internet access.
The upstream CLI currently downloads the SPK over HTTP. Review the upstream
project's experimental-support notice before using it on a router.

The `thunder` CLI's uninstall command recursively removes its configured data
directory. For that reason the LuCI page does not provide a one-click core
uninstall action; remove the OpenWrt packages through the system package
manager, and back up data before manually removing core files.

For storage that must be mounted before Thunder writes to it, add a section to
`/etc/config/thunder`. The OpenWrt init script checks the mount during both
core initialization and service start when a configured directory uses it.

```uci
config storage 'external_disk'
	option path '/mnt/data'
	option device '/dev/mmcblk0p6'
```

Use the actual mount point for `path`. The optional `device` must match the
mount source shown in `/proc/mounts`. Add another section for each protected
mount point or bind mount alias. Paths outside these mount points retain
their usual behavior.
