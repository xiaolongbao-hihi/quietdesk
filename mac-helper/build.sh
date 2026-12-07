#!/bin/bash
set -euo pipefail
bridge_dir="$(cd "$(dirname "$0")" && pwd)"
app_path="$bridge_dir/Quiet Desk Calendar.app"
mkdir -p "$app_path/Contents/MacOS" "$app_path/Contents/Resources" "$bridge_dir/.build-cache"
cp "$bridge_dir/Info.plist" "$app_path/Contents/Info.plist"
cp "$bridge_dir/QuietDesk.icns" "$app_path/Contents/Resources/QuietDesk.icns"
swiftc -O -module-cache-path "$bridge_dir/.build-cache" -framework AppKit -framework EventKit "$bridge_dir/CalendarBridge.swift" -o "$app_path/Contents/MacOS/QuietDeskCalendar"
codesign --force --sign - --identifier com.quietdesk.calendar "$app_path"
echo "Built Quiet Desk Calendar"
