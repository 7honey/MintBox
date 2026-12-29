<div align="center">

<img src="public/icons/logo-mintbox.png" width="104" alt="MintBox">

# MintBox 薄荷剧场

按日历追番，跨片源选集，换台设备接着看。

A cross-platform player for anime, series, films and short dramas.

[![Release](https://img.shields.io/github/v/release/7honey/MintBox?style=flat-square&color=208364&label=release)](https://github.com/7honey/MintBox/releases/latest)
[![Platforms](https://img.shields.io/badge/Android_%C2%B7_iOS_%C2%B7_Windows_%C2%B7_Linux_%C2%B7_Web-273d38?style=flat-square)](#下载与安装)
[![License](https://img.shields.io/badge/license-MIT-208364?style=flat-square)](LICENSE)

[**下载最新版**](https://github.com/7honey/MintBox/releases/latest)　·　[界面预览](#界面预览)　·　[功能](#功能)　·　[常见问题](#常见问题)　·　[反馈问题](https://github.com/7honey/MintBox/issues)

</div>

## 界面预览

<table>
  <tr>
    <td align="center" width="50%"><a href="docs/screenshots/home.jpg"><img src="docs/screenshots/home.jpg" alt="桌面首页按番剧、电影等类别展示海报和片名" width="100%"></a><br><b>首页推荐</b></td>
    <td align="center" width="50%"><a href="docs/screenshots/player.jpg"><img src="docs/screenshots/player.jpg" alt="播放器右侧可以切换播放源、选择集数并批量下载" width="100%"></a><br><b>播放与批量缓存</b></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="33%"><a href="docs/screenshots/calendar.jpg"><img src="docs/screenshots/calendar.jpg" alt="按周查看当天播出的番剧与集数" width="100%"></a><br><b>追番日历</b></td>
    <td align="center" width="33%"><a href="docs/screenshots/catalog.jpg"><img src="docs/screenshots/catalog.jpg" alt="按类型、地区和年份组合筛选片单" width="100%"></a><br><b>分类筛选</b></td>
    <td align="center" width="33%"><a href="docs/screenshots/search-dark.jpg"><img src="docs/screenshots/search-dark.jpg" alt="深色模式下按片名搜索并筛选结果" width="100%"></a><br><b>夜间搜索</b></td>
  </tr>
</table>

<sub>点击图片查看原图。截图来自桌面和手机尺寸下的实际应用界面，片名、海报及播放内容使用演示数据。</sub>

## 下载与安装

| 使用场景 | 下载 | 安装说明 |
| :-- | :-- | :-- |
| Android 7.0+ | [通用 APK](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-android-universal.apk) | 直接安装，旧版用户请先备份 |
| Windows 10 / 11 · x64 | [安装版](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-Setup-1.0.0-win-x64.exe) · [便携版](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-Portable-1.0.0-win-x64.exe) · [ZIP](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-win.zip) | 日常使用选安装版。EXE 未签名 |
| Linux · x64 | [AppImage](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-linux-x86_64.AppImage) · [DEB](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-linux-amd64.deb) | AppImage 需添加执行权限，Debian / Ubuntu 可选 DEB |
| iPhone / iPad · 15+ | [ARM64 IPA](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-ios-arm64.ipa) · [Xcode 工程](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-ios-xcode-project.zip) | IPA 需要自行签名。工程包供 Mac 构建 |
| Linux 服务器 · x64 | [独立服务端](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-Server-Portable-linux-x64.tar.gz) | 解压后运行 `./start.sh`，再用浏览器访问 |

[查看 v1.0.0 全部文件](https://github.com/7honey/MintBox/releases/tag/v1.0.0) · [SHA-256 校验清单](https://github.com/7honey/MintBox/releases/download/v1.0.0/SHA256SUMS.txt) · [iOS 安装与构建指南](ios/README-iOS.md)

> [!IMPORTANT]
> 从 KazeTV 迁移前，请在旧版「多端同步」里选择「导出快照文件」，保存好 JSON 后再安装新版。在 MintBox 中选择「导入合并快照」，核对收藏和进度。快照不包含已缓存的视频。

## 功能

### 从追番到续播

- **按天追番**　切换星期，查看日番和国创的播出时间、更新集数与评分。日历整合哔哩哔哩和 Bangumi 的条目信息。
- **按条件选片**　从番剧、电影、电视剧、短剧或综艺进入片库，组合题材、地区和年份，再调整排序。
- **一次搜索，多个片源**　并行查询已启用的来源，把同名结果放到一起。进入播放页后可以直接换源，不用重新搜索。
- **多端续播**　通过局域网、WebDAV 或手动导入快照同步收藏和观看进度。和朋友连接到同一服务时，还可以进入房间一起看、发弹幕。

### 播放和离线

打开一集时，MintBox 会在有多条可用直连线路时比较响应时间和首段传输速度。网络变慢时，点击「测速选最快」重新选择，也可以跳过测速、手动切换线路。

只想保存当前一集，点击「极速下载本集」。准备在路上看完几集，可以点「批量缓存」，勾选集数后点「开始下载」，在「离线下载」里查看进度。可缓存的内容取决于片源和流格式。

### 片源与规则

在「源与规则」中管理 CMS 接口，或打开「在线规则仓库」安装和更新站点规则。支持自定义 `index.json` 索引与 XPath 解析，兼容部分 [KazumiRules](https://github.com/Predidit/KazumiRules) 规则。请仅使用可信来源，并仅播放或缓存有权使用的内容。

## 常见问题

<details>
<summary><strong>为什么 Android 仍然显示版本 1.0.0？</strong></summary>

MintBox 的首个发行版本是 1.0.0。Android 沿用了 KazeTV 的包名 `app.kazetv.player` 和版本号 `1`，系统可能不会显示升级提示。请先导出快照，保留旧版数据，确认签名和系统允许覆盖安装后再更新。iOS 的应用标识已变更为 `app.mintbox.player`。

</details>

<details>
<summary><strong>手机能不能直接用浏览器看？</strong></summary>

可以。在电脑上启动服务，手机接入同一可信局域网，在浏览器中打开「多端同步」显示的局域网地址。使用期间请保持电脑和服务运行。只在本机使用时，可将服务端的 `HOST` 设为 `127.0.0.1`。

</details>

<details>
<summary><strong>搜得到片名，为什么某条线路无法播放？</strong></summary>

搜索结果和播放地址来自不同的请求。先确认该来源的集数，再换一条线路，或到「源与规则」更新对应规则。测速只反映当前网络下的短时表现，不能保证整集持续流畅。

</details>

<details>
<summary><strong>换设备后，为什么只看到了进度，没有离线视频？</strong></summary>

同步记录只保存片单和观看位置等数据。离线文件保存在执行下载的设备或服务端。请在原来的「离线下载」中打开，或在新设备重新缓存。浏览器端本地 MP4 的回放兼容性仍有限。

</details>

## 本地运行

准备 Node.js 24 和 npm，在仓库根目录执行以下命令。

```sh
npm ci
npm run build
npm start
```

打开 [http://127.0.0.1:3090](http://127.0.0.1:3090)。默认监听 `0.0.0.0:3090`，仅在可信网络中使用。可通过 `HOST` 和 `PORT` 调整监听地址和端口。

<details>
<summary><strong>开发、检查与打包</strong></summary>

- 开发时用两个终端分别运行 `npm run dev:server` 和 `npm run dev:client`。类型检查运行 `npx tsc --noEmit`。
- Web 界面使用 React、TypeScript 和 hls.js，服务端使用 Node.js、Express 和 WebSocket。分别见 [客户端](src/client)、[服务端](src/server) 和 [共享类型](src/shared)。
- 桌面端和独立服务端的构建命令见 [package.json](package.json) 与 [打包脚本](scripts)。不同目标需要各自的构建环境。
- 构建 Android 需要 JDK、Android SDK 34 和 Build Tools 34.0.0。通过本地环境变量 `KAZETV_KEYSTORE_PASSWORD` 设置签名密码，再运行 `npm run package:android`。请勿提交密钥库或密码。
- iOS 运行 `npm run package:ios` 准备工程资源，后续步骤见 [iOS 构建指南](ios/README-iOS.md)。

</details>

## 反馈与贡献

遇到问题时，欢迎在 [Issues](https://github.com/7honey/MintBox/issues) 写明设备、系统版本、安装包类型、复现步骤和预期结果。涉及片源时请注明规则版本，截图和日志中请隐去账号、私有地址与凭据。提交代码前请运行类型检查与构建，并写明验证过的平台。

## 致谢与许可

感谢 [Kazumi](https://github.com/Predidit/Kazumi) 和 [KazumiRules](https://github.com/Predidit/KazumiRules) 的开发者与规则维护者，也感谢 [Bangumi](https://bangumi.tv/) 和 [哔哩哔哩](https://www.bilibili.com/) 提供的番剧信息。

项目代码采用 [MIT 许可证](LICENSE)。第三方规则、元数据与媒体内容的权利归各自权利人所有。
