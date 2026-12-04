# Thunder
[![Release](https://github.com/Voya9e/Thunder/actions/workflows/Release.yml/badge.svg)](https://github.com/Voya9e/Thunder/actions/workflows/Release.yml)
<a href="/LICENSE">
    <img src="https://img.shields.io/github/license/Voya9e/Thunder?style=flat">
  </a>
  <a href="https://github.com/Voya9e/Thunder/releases">
    <img src="https://img.shields.io/github/release/Voya9e/Thunder.svg?style=flat">
  </a><a href="https://github.com/Voya9e/Thunder/releases">
    <img src="https://img.shields.io/github/downloads/Voya9e/Thunder/total?style=flat">
  </a>
  [![Docker Image](https://img.shields.io/docker/pulls/gngpp/xunlei.svg)](https://hub.docker.com/r/gngpp/xunlei/)

Thunder 从迅雷群晖套件中提取，用于发行版 Linux（支持 OpenWrt/Alpine/Docker）的迅雷远程下载服务。仅供测试，测试完请自觉删除。

- 支持X86_64/aarch64
- 支持glibc/musl
- 支持更改下载目录
- 支持面板认证
- 支持以特定用户安装(UID/GID)
- Docker镜像最小压缩（40MB左右）
- 支持插件：NAS小星（pcdn），测速插件
- 内侧邀请码（3H9F7Y6D/迅雷牛通），内侧码申请快速通道：https://t.cn/A6fhraWZ

> 默认Web访问端口5055

```shell
❯ ./thunder                   
Synology NAS Thunder run on Linux

Usage: thunder
       thunder <COMMAND>

Commands:
  install    Install thunder
  uninstall  Uninstall thunder
  run        Run thunder
  start      Start thunder daemon
  stop       Stop thunder daemon
  log        Show the Http server daemon log
  ps         Show the Http server daemon process
  help       Print this message or the help of the given subcommand(s)

Options:
  -h, --help     Print help
  -V, --version  Print version
```

### Arch Linux

Arch Linux 及其衍生版可以通过 [AUR](https://aur.archlinux.org/packages/thunder-nas-bin) 或[自建源](https://github.com/taotieren/aur-repo)安装 `thunder-nas`

```bash
yay -Syu thunder-nas
```

### Ubuntu(Other Linux)

从 [Releases](https://github.com/Voya9e/Thunder/releases) 中选择 `v` 开头的 Linux 版本，下载与 CPU 架构匹配的 `.deb`。在下载目录执行：

```shell
sudo dpkg -i "thunder-<版本号>-$(uname -m)-unknown-linux-musl.deb"

# 安装迅雷，默认在线下载安装，如果需要设置更多参数请带上`-h`，查看说明
thunder install

# 安装迅雷以指定spk包安装，如果需要设置更多参数请带上`-h`，查看说明
thunder install /root/nasxunlei-DSM7-x86_64.spk

# 卸载迅雷
thunder uninstall

# 前台运行迅雷，如果需要设置更多参数请带上`-h`，查看说明
thunder run 

# 后台运行迅雷，如果需要设置更多参数请带上`-h`，查看说明
thunder start

# 停止运行迅雷
thunder stop

# 查看运行状态
thunder ps

# 查看运行日志
thunder log
```

### 自行编译

```shell
git clone https://github.com/Voya9e/Thunder.git && cd Thunder

cargo build --release && mv target/release/thunder .
```

### OpenWrt / LuCI（实验性）

OpenWrt package feed and LuCI integration are in [`openwrt/`](openwrt/README.md).
The package compiles this repository's Rust source for the target router.
OpenWrt support remains experimental; review the feed README before installing
it.

### 发布 Linux 版本

更新 `Cargo.toml` 中的版本并提交后，为该提交打上对应的 `v<版本号>` 标签并推送。例如，发布 1.0.4 时执行：

```shell
git tag v1.0.4
git push origin v1.0.4
```

GitHub Actions 为 x86_64 和 aarch64 各生成一个 musl 二进制压缩包、一份压缩包 SHA-256 校验文件和一个 Debian 安装包。推送到 main、创建或更新 PR、手动运行工作流或推送 v 开头的标签时，工作流先运行 CI 格式检查，通过后才编译。分支和 PR 构建的产物可在 Actions 中下载。使用 v 开头的标签且两个架构都构建成功后，工作流会发布这六个附件并生成发布说明。标签含 `alpha` 或 `beta` 时会标记为预发布。在分支上手动运行 Release 工作流可以验证构建。

### FAQ
 - 当前大重构，`OpenWrt` / `Docker` 后续再完善支持
 - musl运行库的操作系统，若已存在glibc运行库，那么会优先兼容选择使用操作系统运行库环境（避免对系统其他软件依赖冲突，可能会缺依赖，自行补全）
 - 指定运行LD加载库或压缩目前无法做到（二进制带签名），需要逆向打patch
 - 插件依赖bash，系统需要安装bash
