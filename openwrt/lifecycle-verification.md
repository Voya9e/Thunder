# RAX3000M 第一轮验收

安装含本补丁的 thunder 和 luci-app-thunder，重启 rpcd。以下命令在路由器 root SSH 的同一会话执行。测试会中断下载。先暂停任务，确认核心已初始化、下载盘已挂载，目标是默认的 /thunder。验收前先正常启动服务并确认 5055 可用。测试用的 httpd 为 BusyBox applet。

```sh
/etc/init.d/rpcd restart
ubus call luci.thunder status
uci get thunder.main.bind
uci get thunder.main.mount_bind_download_path
old_dir=$(uci get thunder.main.download_path)
launcher=/var/packages/pan-xunlei-com/target/xunlei-pan-cli-launcher.arm64
launcher_pids() {
    for proc in /proc/[0-9]*; do
        [ "$(readlink "$proc/exe")" = "$launcher" ] && echo "${proc##*/}"
    done
}
snap() {
    ubus call luci.thunder status
    printf 'launcher PID(s): '; launcher_pids
    awk '$5=="/thunder" {print}' /proc/self/mountinfo
}
```

## 1. 占用 5055

```sh
/etc/init.d/thunder stop
test "$(uci get thunder.main.bind)" = 0.0.0.0:5055 || exit 1
empty_root=$(mktemp -d)
busybox httpd -f -p 127.0.0.1:5055 -h "$empty_root" &
holder=$!
sleep 1
kill -0 "$holder" || exit 1
/etc/init.d/thunder start
sleep 3
snap
cat /var/run/thunder-last-failure
/etc/init.d/thunder stop
kill "$holder"
wait "$holder"
rmdir "$empty_root"
/etc/init.d/thunder start
```

预期原因含监听地址 5055 和 Address already in use。procd 可能在重试，单次 PID 快照允许落在启动窗口；停止重试后应无 launcher。如果服务原来自建挂载，停止后应无 /thunder 挂载；此前已有的正确外部绑定应保留。

## 2. 终止唯一的 launcher

先确认上个场景恢复且面板已能访问。

```sh
set -- $(launcher_pids)
[ "$#" -eq 1 ] || exit 1
old_launcher=$1
old_supervisor=$(cat /var/run/thunder-luci.pid)
kill -KILL "$old_launcher"
sleep 2
cat /var/run/thunder-last-failure
sleep 8
snap
printf 'previous supervisor=%s launcher=%s\n' "$old_supervisor" "$old_launcher"
```

预期最近原因含 launcher exited unexpectedly 和信号信息；达到重启策略上限前，procd 应拉起新 supervisor 和新 launcher。等待结束时若仍处于退避阶段，用 ubus call service list '{"name":"thunder"}' 和 logread -e thunder 查看，避免把一次快照当成最终结果。

## 3. 连续重启、切换目录和还原

以下假设 /thunder 原先由服务创建。对于预先存在的外部绑定，改目录时应报告冲突且保留外部挂载。

```sh
awk '$2=="/mnt/data" {found=1} END {exit !found}' /proc/mounts || exit 1
new_dir=$(mktemp -d /mnt/data/thunder-check.XXXXXX) || exit 1
old_launcher=$(launcher_pids)
```

在 LuCI 总览连续点击「重启」三次。服务恢复后，在设置里把下载目录改成上面 new_dir 的值，保存，再点「重启」。下面检查当前状态。

```sh
echo "$new_dir"
snap
set -- $(launcher_pids)
test "$#" -eq 1 && test "$1" != "$old_launcher"
test "$(stat -c '%d:%i' /thunder)" = "$(stat -c '%d:%i' "$new_dir")"
awk '$5=="/thunder" {n++} END {print "mount count =", n; exit n!=1}' /proc/self/mountinfo
/etc/init.d/thunder stop
snap
awk '$5=="/thunder" {n++} END {exit n!=0}' /proc/self/mountinfo
uci set thunder.main.download_path="$old_dir"
uci commit thunder
/etc/init.d/thunder start
```

预期运行时只有一个 launcher 和一个 /thunder 绑定，绑定目录和新下载目录的设备号与 inode 相同。停止后自建挂载消失。空测试目录可用 rmdir "$new_dir" 删除。
