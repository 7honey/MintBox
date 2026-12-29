# 在 iPhone 与 iPad 上使用 MintBox

## 通过 Safari 观看

1. 在电脑启动 MintBox 桌面端或独立服务端，打开「多端同步」查看局域网地址。
2. 将手机或平板接入同一可信网络，在 Safari 中输入该地址。
3. 通过 Safari 的「分享 → 添加到主屏幕」保留入口。使用这一方式时，电脑上的服务需要保持运行。

## 使用原生应用

原生客户端面向 iOS / iPadOS 15 及以上版本。可从 [发行页](https://github.com/7honey/MintBox/releases/latest) 选择以下文件。

- **ARM64 IPA** 为未签名构建，安装到普通设备前需要自行签名。
- **Xcode 工程 ZIP** 包含 Swift 源码、网页资源和应用图标。解压后在 Mac 上构建，不能直接安装到手机。

### 从 GitHub Actions 构建

在自己的仓库里打开 **Actions → Build iOS Native IPA → Run workflow**。任务结束后，从 **Artifacts** 下载并解压 `MintBox-iOS-IPA`，即可得到未签名的 IPA。

### 在 Mac 上构建

安装 Xcode 和 [XcodeGen](https://github.com/yonaskolb/XcodeGen)。从仓库源码构建时，先在项目根目录准备资源。使用发行页的工程 ZIP 时可跳过这一步。

```sh
npm ci
npm run build:client
npm run package:ios
```

在仓库根目录或工程 ZIP 的解压目录中运行以下命令。

```sh
cd ios
./build-ipa.sh
```

脚本在 `ios/` 目录生成 `MintBox-1.0.0-ios-arm64.ipa`。如需在真机调试，在 `ios/` 中运行 `xcodegen generate && open MintBox.xcodeproj`，再为目标选择自己的开发团队并配置签名。

## 同步收藏和进度

在「多端同步」中选择局域网或 WebDAV。也可以在一台设备上导出 JSON 快照，在另一台设备上选择「导入合并快照」。快照包含个人档案、收藏和观看记录等信息，请妥善保管。离线视频仍保存在下载端。
