<div align="center">

<img src="public/icons/logo-mintbox.png" width="104" alt="MintBox">

# MintBox 薄荷剧场

按日历追番，跨片源选集，换台设备接着看。

A cross-platform player for anime, series, films and short dramas.

[![Release](https://img.shields.io/github/v/release/7honey/MintBox?style=flat-square&color=208364&label=release)](https://github.com/7honey/MintBox/releases/latest)
[![Platforms](https://img.shields.io/badge/Android_%C2%B7_iOS_%C2%B7_Windows_%C2%B7_Linux_%C2%B7_Web-273d38?style=flat-square)](#下载与安装)
[![License](https://img.shields.io/badge/license-MIT-208364?style=flat-square)](LICENSE)

[**下载最新版**](https://github.com/7honey/MintBox/releases/latest)　·　[界面预览](#界面预览)　·　[功能](#功能)　·　[常见问题](#常见问题)　·　[免责声明](#免责声明)　·　[致谢](#致谢)　·　[反馈问题](https://github.com/7honey/MintBox/issues)

</div>

## 界面预览

<a href="docs/screenshots/discover.png"><img src="docs/screenshots/discover.png" alt="发现首页，查看人气番剧、评分与分类入口" width="100%"></a>

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/movies.png"><img src="docs/screenshots/movies.png" alt="全品片库的电影频道，按题材、地区和年份筛选，查看每部电影的片源数量" width="100%"></a><br><b>全品片库</b> · 多条件筛选电影</td>
    <td width="50%" align="center"><a href="docs/screenshots/schedule.png"><img src="docs/screenshots/schedule.png" alt="追番日历，按星期查看番剧与国创的播出时间和集数" width="100%"></a><br><b>追番日历</b> · 按星期查看更新</td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="docs/screenshots/offline.png"><img src="docs/screenshots/offline.png" alt="离线下载中心，可切换保存位置并查看下载任务状态" width="100%"></a><br><b>离线下载</b> · 管理任务和保存位置</td>
    <td width="50%" align="center"><a href="docs/screenshots/sync.png"><img src="docs/screenshots/sync.png" alt="多端同步中心，支持局域网互传与 WebDAV 同步" width="100%"></a><br><b>多端同步</b> · 局域网与 WebDAV</td>
  </tr>
</table>

<sub>MintBox v1.0.0 · Windows 客户端。点击截图可放大查看。</sub>

## 下载与安装

| 使用场景 | 下载 | 安装说明 |
| :-- | :-- | :-- |
| Android 7.0+ | [通用 APK](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-android-universal.apk) | 下载后在 Android 设备上打开 APK |
| Windows 10 / 11 · x64 | [安装版](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-Setup-1.0.0-win-x64.exe) · [便携版](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-Portable-1.0.0-win-x64.exe) · [ZIP](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-win.zip) | 日常使用选安装版。EXE 未签名 |
| Linux · x64 | [AppImage](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-linux-x86_64.AppImage) · [DEB](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-linux-amd64.deb) | AppImage 需添加执行权限，Debian / Ubuntu 可选 DEB |
| iPhone / iPad · 15+ | [ARM64 IPA](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-ios-arm64.ipa) · [Xcode 工程](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-1.0.0-ios-xcode-project.zip) | IPA 需要自行签名。工程包供 Mac 构建 |
| Linux 服务器 · x64 | [独立服务端](https://github.com/7honey/MintBox/releases/download/v1.0.0/MintBox-Server-Portable-linux-x64.tar.gz) | 解压后运行 `./start.sh`，再用浏览器访问 |

[查看 v1.0.0 全部文件](https://github.com/7honey/MintBox/releases/tag/v1.0.0) · [SHA-256 校验清单](https://github.com/7honey/MintBox/releases/download/v1.0.0/SHA256SUMS.txt) · [iOS 安装与构建指南](ios/README-iOS.md)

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
<summary><strong>第一次使用，怎样找到今天更新的番剧？</strong></summary>

打开「追番日历」，选择今天的日期。可以切换「全部新番」「日本番剧」和「国创动漫」，点开感兴趣的条目查看可用片源。想看其他作品时，直接在顶部搜索框输入片名。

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
- 构建 Android 需要 JDK、Android SDK 34、Build Tools 34.0.0 和 Python 3 的 Pillow 库。按 [Android 打包脚本](scripts/package-android.mjs#L43-L47) 的说明设置本地签名环境变量，再运行 `npm run package:android`。请勿提交密钥库或密码。
- iOS 运行 `npm run package:ios` 准备工程资源，后续步骤见 [iOS 构建指南](ios/README-iOS.md)。

</details>

## 反馈与贡献

遇到问题时，欢迎在 [Issues](https://github.com/7honey/MintBox/issues) 写明设备、系统版本、安装包类型、复现步骤和预期结果。涉及片源时请注明规则版本，截图和日志中请隐去账号、私有地址与凭据。提交代码前请运行类型检查与构建，并写明验证过的平台。

## 美术资源

MintBox 的应用图标取自动画[《脑洞学生会》（生徒会にも穴はある！）](https://nama-anaru.com/)中的角色 **照井有栖**。感谢原作者与动画制作团队。

<sub>© むちまろ／講談社・アニプレックス · [动画官网](https://nama-anaru.com/) · [作品与角色介绍](https://www.aniplex.co.jp/lineup/nama-anaru/)</sub>

MintBox 是独立开发的开源项目。以上署名仅说明图标出处，不代表动画官方对本项目的授权或认可。图标、角色形象及截图中的海报等素材归各自权利人所有。项目代码的 MIT 许可不授予这些素材的使用权。

## 免责声明

- **内容与规则**　MintBox 提供检索、播放和缓存工具，内置部分片源配置，也支持导入第三方规则。搜索结果和播放内容由所选来源提供。站点变更可能导致规则失效，项目无法保证内容的准确性或持续可用性。
- **使用范围**　请遵守所在地法律法规和来源站点的使用条款，只访问、缓存或分享你有权使用的内容。离线缓存不会扩大原有授权范围。
- **数据与隐私**　搜索时，应用会把关键词发送给已启用的来源。同步快照可能包含个人档案、收藏、观看记录和片源配置。请只连接可信设备和 WebDAV 服务，不要公开分享快照或访问凭据。
- **软件与反馈**　项目代码按 [MIT 许可证](LICENSE) 原样提供，不对特定用途的适用性作出保证。如发现素材署名有误或涉及权利问题，请通过 [Issues](https://github.com/7honey/MintBox/issues) 告知作品名称、涉及页面和具体位置，便于维护者核查处理。

## 致谢

感谢 [Kazumi](https://github.com/Predidit/Kazumi) 在番剧检索与自定义规则设计上提供的参考，也感谢 [KazumiRules](https://github.com/Predidit/KazumiRules) 社区的维护者。MintBox 通过 [jsDelivr](https://www.jsdelivr.com/) 读取社区规则索引，支持其中部分规则。

| 功能 | 项目与工具 |
| :-- | :-- |
| 片单与日历 | [豆瓣电影](https://movie.douban.com/) 提供发现页的部分榜单信息，[Bangumi](https://github.com/bangumi/api) 和 [哔哩哔哩](https://www.bilibili.com/) 提供番剧条目与播出信息 |
| 界面与排版 | [React](https://react.dev/)、[TypeScript](https://www.typescriptlang.org/)、[Tailwind CSS](https://tailwindcss.com/)、[Lucide](https://lucide.dev/) 和 [Nunito 字体](https://fontsource.org/fonts/nunito) |
| 播放与同步放映 | [hls.js](https://github.com/video-dev/hls.js) 负责 HLS 播放，[Node.js](https://github.com/nodejs/node)、[Express](https://expressjs.com/) 与 [ws](https://github.com/websockets/ws) 支持服务端和放映室 |
| 网页与规则解析 | [Cheerio](https://cheerio.js.org/)、[xmldom](https://github.com/xmldom/xmldom) 和 [xpath](https://github.com/goto100/xpath) |
| 构建与桌面打包 | [Vite](https://vite.dev/)、[esbuild](https://esbuild.github.io/)、[Electron](https://www.electronjs.org/)、[electron-builder](https://www.electron.build/) 和 [postject](https://github.com/nodejs/postject) |
| 移动端与自动构建 | [Android SDK](https://developer.android.com/tools)、[Pillow](https://python-pillow.org/)、[Xcode](https://developer.apple.com/xcode/)、[XcodeGen](https://github.com/yonaskolb/XcodeGen) 和 [GitHub Actions](https://github.com/features/actions) |

感谢每一位提交问题、维护规则和测试不同平台的朋友。JavaScript 依赖见 [package.json](package.json)，第三方项目遵循各自的许可证。
