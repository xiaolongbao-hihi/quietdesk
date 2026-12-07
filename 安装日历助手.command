#!/bin/bash
set -euo pipefail
package_dir="$(cd "$(dirname "$0")" && pwd)"
app_source="$package_dir/mac-helper/Quiet Desk Calendar.app"
if [[ ! -d "$app_source" ]]; then
  echo '正在编译日历助手（需要 Apple Command Line Tools）…'
  /bin/bash "$package_dir/mac-helper/build.sh"
fi
app_target="$HOME/Applications/Quiet Desk Calendar.app"
mkdir -p "$HOME/Applications"
if [[ -d "$app_target" ]]; then
  echo '更新已有 Quiet Desk Calendar 助手…'
fi
/usr/bin/ditto "$app_source" "$app_target"
host_dir="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
mkdir -p "$host_dir"
# The compiled helper encodes JSON; no Python, Node or automation permission needed.
extension_id="$(cat "$package_dir/extension-id.txt")"
manifest_tmp="$(mktemp "$host_dir/.quietdesk.XXXXXX")"
trap 'rm -f "$manifest_tmp"' EXIT
"$app_target/Contents/MacOS/QuietDeskCalendar" --manifest "$extension_id" > "$manifest_tmp"
mv "$manifest_tmp" "$host_dir/com.quietdesk.calendar.json"
echo '助手安装完成。请在弹出的 macOS 提示中允许日历访问。'
/usr/bin/open "$app_target" --args --authorize
echo '随后回到工作台，点击“连接 Mac 日历”。'
