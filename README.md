# ingtrans

液态玻璃风格的手机听课翻译。上课时把老师讲的英文一句句听写下来、翻成中文，下课后整理成笔记。

ing 系列的一员，听课功能从 ingwork 里单独拿出来，做成 iPhone 和安卓上的应用。

- [功能](#功能)
- [第一次用](#第一次用)
- [从源码运行](#从源码运行)
- [常见问题](#常见问题)
- [项目结构](#项目结构)

## 功能

- **听课**：边听边出原文和译文。课件术语会标出来，没把握的地方标成“没听清”。课上每三分钟左右记一次要点。
- **下课**：先确认一次，再用整节的听写整理笔记：摘要、分节要点、术语、回去要复习的地方。
- **笔记**：按课程分组，可以搜索。能看双语原文、勾掉复习清单、回放原声、分享给别的应用。
- **课程**：每门课有自己的配色和课件术语表。进到这门课，界面就换成它的颜色。
- **导入**：选一个 25 MB 以内的录音或视频，直接整理成笔记。
- **花费**：下课时和设置里能看到听写花了多少钱，可以选人民币或美元。

数据都存在手机上，不建账号、不上传。联网只做两件事：把声音发给 Groq 听写，把文字发给 DeepSeek 翻译和整理。

## 第一次用

要两个密钥，在“设置 → 密钥”里填：

| 用来 | 服务 | 去哪申请 |
| --- | --- | --- |
| 听写 | Groq | console.groq.com/keys |
| 翻译、整理笔记 | DeepSeek | platform.deepseek.com |

填好后点“试一下”，看到“✓ 能用”就可以了。然后新建一门课，点“开始听课”。

## 从源码运行

**要先装好的**

- Node.js 20 以上和 pnpm
- Rust（`rustup`）
- iPhone：Xcode，以及 `rustup target add aarch64-apple-ios aarch64-apple-ios-sim`
- 安卓：Android Studio（含 NDK），设好 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`，以及
  `rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`

**第一次**

```bash
pnpm install            # 提示构建脚本被忽略时，运行 pnpm approve-builds，允许 esbuild
pnpm tauri icon app-icon.png
```

**在电脑浏览器里看界面**（假数据，不碰麦克风和网络）

```bash
pnpm dev
```

用 Chrome 打开 `http://localhost:1420`，按 F12，再按 ⇧⌘M（Windows 上 Ctrl+Shift+M）切到手机尺寸。

**iPhone**

```bash
pnpm tauri ios init     # 只要第一次
pnpm tauri ios dev      # 选一个模拟器，或者连着的 iPhone
```

装到真 iPhone 上：用 Xcode 打开 `src-tauri/gen/apple/ingtrans.xcodeproj`，在 Signing & Capabilities 里选你的 Apple ID 团队。免费 Apple ID 装上的应用大约 7 天后要重新装一次。

**安卓**

```bash
pnpm tauri android init          # 只要第一次
python3 scripts/android-setup.py # 只要第一次：加麦克风等权限、手机竖屏、深色启动底色
pnpm tauri android dev           # 连着的安卓手机或模拟器
pnpm tauri android build --apk   # 打出安装包
```

打出来的安装包在 `src-tauri/gen/android/app/build/outputs/apk/` 下面。发给别人装之前要先签名，见下面“安卓安装包签名”。

**安卓安装包签名**（只要做一次）

```bash
keytool -genkey -v -keystore ~/ingtrans-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias ingtrans
```

然后在 `src-tauri/gen/android/keystore.properties` 里写：

```
password=你设的密码
keyAlias=ingtrans
storeFile=/Users/你的用户名/ingtrans-release.jks
```

`scripts/android-setup.py` 已经让打包时自动读这个文件签名。这个 `.jks` 文件和密码要保管好：以后更新必须用同一个签名，不然朋友那边装不上新版。

## 常见问题

**锁屏以后还在录吗？** iPhone 上会继续录，回到 ingtrans 后锁屏期间的内容会一起补出来。安卓上锁屏后不保证，听课时屏幕会保持常亮，请不要手动锁屏。

**点“开始听课”说没有麦克风权限。** 到手机的“设置 → ingtrans”里打开麦克风。安卓上如果没有弹出询问，确认 `init` 之后运行过 `scripts/android-setup.py`。

**密钥存在哪？** 存在这台手机上 ingtrans 自己的存储里，别的应用读不到，也不会上传。

**听写花费怎么算的？** 按 Groq whisper-large-v3 每小时 0.111 美元估算（2026 年 11 月的价格），人民币按 1 美元约 7.2 元换算。Groq 有免费额度，额度内实际不花钱。DeepSeek 翻译和整理的花费没算在里面。

## 项目结构

```
src/
  App.tsx              舞台缩放、底部导航、页面切换
  styles.css           全部样式（玻璃、按钮、分段控件、开关……）
  views/               首页、听课、笔记、笔记列表、设置
  components/          面板、分段控件、开关、图标、课程编辑
  lib/
    lecture.ts         一节课的流程：录音 → 听写 → 翻译 → 记要点
    recorder.ts        麦克风、说话判断、切句、整节录音
    importer.ts        导入录音或视频
    api.ts / mock.ts   调后端；浏览器预览时换成假数据
    store.ts           IndexedDB：课程、每节课、录音
    settings.ts        设置
    palette.ts         课程配色
    i18n.ts / i18n-en.ts  中英文界面
src-tauri/
  src/lib.rs           命令登记
  src/groq.rs          听写
  src/deepseek.rs      翻译、整理笔记
  Info.ios.plist       iPhone 的麦克风说明
docs/                  设计风格、开发指南
```

## 致谢

听写用 [Groq](https://groq.com) 上的 Whisper，翻译和笔记用 [DeepSeek](https://www.deepseek.com)。

Made by Ingram & Claude
