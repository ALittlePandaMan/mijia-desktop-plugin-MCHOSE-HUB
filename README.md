# MCHOSE HUB for 米家 Desktop

在米家 Desktop 里查看和调节兼容的迈从鼠标与键盘。连接方式为 USB 有线或 2.4G USB 接收器。

## 安装

需要已包含插件商店、支持 320 KiB 插件清单与动态 HID 档位的米家 Desktop 0.1.4 构建。米家 Desktop 的公开稳定版 v0.1.2 尚未包含插件商店。 [米家 Desktop](https://github.com/ALittlePandaMan/mijia-desktop)

1. 打开 **设置 → 插件 → 商店**，搜索 **MCHOSE HUB** 或 **迈从**，点击 **安装**。也可以在搜索框粘贴本仓库的地址，再点 **查看插件**。
2. 在 **已安装** 中开启 MCHOSE HUB，插入 USB 线或 2.4G 接收器。
3. 在米家 Desktop 的 **设备** 页面打开对应的鼠标或键盘卡片。

使用本地 ZIP 安装时，从 Release 下载 `mijia-plugin.zip`，在商店点 **本地上传**。从本地开发预览版迁移时，先卸载同名预览插件，再安装并启用公开版。 [最新 Release](https://github.com/ALittlePandaMan/mijia-desktop-plugin-MCHOSE-HUB/releases/latest)

## 支持范围

- 鼠标按型号提供电量、DPI、挡位、回报率和传感器等调节。
- 键盘按型号提供灯效、亮度、回报率、休眠和键位模式等调节。
- 兼容表记录各型号的连接方式、控件及验证范围。新增型号主要经过离线验证。G7 MAX 当前支持连接状态和电量，GX87S 的独立设备指纹仍待确认。 [逐型号兼容表](mchose-hub/COMPATIBILITY.md)

## 从源码构建

使用 Rust、`wasm32-unknown-unknown` 编译目标和 Python 3.11 或更新版本。仓库内附构建所需的插件 SDK。

```sh
rustup target add wasm32-unknown-unknown
cargo test --locked --workspace
python package.py mchose-hub
```

输出文件为 `dist/mchose-hub/mijia-plugin.zip`。

## 自动发布

插件源码、设备清单、SDK 或打包输入推送到 `main` 后，GitHub Actions 会运行测试，将最近稳定版本的补丁号加一，并发布新的 GitHub Release 和 `mijia-plugin.zip`。文档更新不会产生新版本。同一份已发布的代码重复运行时也不会产生新版本。

要复建某个 Release，检出它的标签，再用 `python package.py mchose-hub --version 0.1.0` 构建，把参数换成标签对应的版本号。也可以在 Actions 中手动运行 **Release plugin**，默认只验证和打包。

米家 Desktop 主仓库约每小时检查公开 Release，验证下载内容后更新商店目录。已经安装的用户可在插件详情点 **检查更新**，确认后再安装。 [商店目录](https://github.com/ALittlePandaMan/mijia-desktop/blob/main/plugins/registry-v1.json)

## 许可

本项目使用 MIT 许可。MCHOSE HUB for 米家 Desktop 是独立维护的第三方插件。MCHOSE 与米家相关名称归各自权利人所有。 [MIT 许可](LICENSE)
