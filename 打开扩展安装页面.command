#!/bin/bash
set -euo pipefail
package_dir="$(cd "$(dirname "$0")" && pwd)"
/usr/bin/open -a 'Google Chrome' 'chrome://extensions/'
/usr/bin/open "$package_dir/extension"
echo '开启“开发者模式”，点击“加载已解压的扩展程序”，选择刚打开的 extension 文件夹。'
