# Quiet Desk

Chrome 新标签页工作台：四象限书签、搜索、草稿簿与本机 Mac 日历。

**版本 1.1.3** · [在线演示 ↗](https://xiaolongbao-hihi.github.io/quietdesk/) · [下载完整原始版本](QuietDesk_v1.1.3.zip) · [详细使用说明](使用说明.md)

## 预览说明

网页演示复用扩展原有预览模式，使用示例书签；草稿保存在当前浏览器。真实 Chrome 书签和 Mac 日历需安装扩展与日历助手。

## 项目结构

`extension/` 扩展源码；`mac-helper/` Swift 日历助手；`tests.mjs` 数据逻辑测试。

`docs/` 为 GitHub Pages 演示；`tools/` 为从原始压缩包展开源码及准备演示的脚本。原始源码和使用说明保留在仓库中。

## 运行

1. 下载完整版本并解压。
2. 在 `chrome://extensions/` 开启开发者模式，加载 `extension/`。
3. 如需 Mac 日历，按使用说明安装本机日历助手。

开发检查：`node tests.mjs`。
