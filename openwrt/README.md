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

If you built unsigned local APKs, copy the packages to the router and install
them with OpenWrt's APK package manager. For Simplified Chinese, include
`luci-i18n-thunder-zh-cn` and select Simplified Chinese in LuCI:

```sh
apk add --allow-untrusted /tmp/thunder-*.apk /tmp/luci-app-thunder-*.apk
# Also install the Thunder language pack for Simplified Chinese:
apk add --allow-untrusted /tmp/luci-i18n-thunder-zh-cn-*.apk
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

### LuCI deployment and verification (OpenWrt 25.12)

In the SDK, select the target architecture, both Thunder packages, and
Simplified Chinese under LuCI languages. After building the target-specific
Rust binary as above, run these commands from the SDK directory:

```sh
make defconfig
make package/feeds/thunder/thunder/compile V=s
make package/feeds/thunder/luci-app-thunder/compile V=s
find bin/packages -name '*thunder*.apk'
```

Copy the matching thunder, luci-app-thunder and luci-i18n-thunder-zh-cn APKs
to /tmp on the router. Install the local packages together and reload rpcd:

```sh
apk add --allow-untrusted /tmp/thunder-*.apk /tmp/luci-app-thunder-*.apk /tmp/luci-i18n-thunder-zh-cn-*.apk
/etc/init.d/rpcd restart
ubus -v list luci.thunder
ubus call luci.thunder config
ubus call luci.thunder status
```

1. Sign in again. In Services → Thunder, open the Settings form and set a writable download
   directory, UID/GID and a password. Save. Change just the port and confirm
   that config still reports auth_password_set. With a panel username set, verify a fresh browser session requires both
   credentials. Leave the username blank to use password-only login. UID/GID control file ownership and installer arguments.
2. Initialize the core, then start Thunder. Check version, core readiness and
   active listener in Overview. Open the panel and sign in. Change the configured
   port while running: the link should switch only after restarting Thunder.
3. Stop and start the service and observe status within five seconds. Test
   the boot setting against /etc/init.d/thunder enabled.
4. Open the Logs tab next to Basic settings and switch between core and service logs. Test refresh, auto-scroll, copy and
   clear view. Clearing the viewer preserves router log files.
5. Repeat with narrow/mobile layout, light/dark themes and both languages.

### Build numbering

Release workflow runs use Shanghai calendar dates and a daily revision, such as
`20261203-r1`. Each new workflow run (including PR builds) counts once for both
architectures. Re-running a job within the same run keeps its run number.
Revisions continue through r10 and higher. Keep the day's workflow run history
when issuing numbered builds. Existing v-prefixed tags still trigger publication.

For SDK builds, export `THUNDER_BUILD_DATE=20261203` and
`THUNDER_BUILD_REVISION=2` before building both packages to produce
`20261203-r2`. Standalone SDK builds default to the current Shanghai date and r1.
