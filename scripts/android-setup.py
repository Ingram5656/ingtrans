#!/usr/bin/env python3
"""安卓工程的补丁：在 `pnpm tauri android init` 之后运行一次（重复运行也没关系）。

做四件事：
1. AndroidManifest.xml 加上麦克风、震动、保持亮屏要用的权限
2. MainActivity.kt：手机只竖屏，平板（短边 ≥ 600dp）横竖都行
3. themes.xml：启动时的底色、状态栏和导航栏改成深紫色，状态栏文字用白色
4. 打印检查结果

用法：在项目根目录运行  python3 scripts/android-setup.py
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ANDROID = ROOT / "src-tauri" / "gen" / "android"
INK = "#1A1238"


def fail(msg: str) -> None:
    print("✕ " + msg)
    sys.exit(1)


if not ANDROID.exists():
    fail("还没有安卓工程，请先运行：pnpm tauri android init")

# 1. 权限 ---------------------------------------------------------------
manifest = ANDROID / "app" / "src" / "main" / "AndroidManifest.xml"
if not manifest.exists():
    fail(f"找不到 {manifest}")
text = manifest.read_text(encoding="utf-8")
perms = [
    "android.permission.INTERNET",
    "android.permission.RECORD_AUDIO",
    "android.permission.MODIFY_AUDIO_SETTINGS",
    "android.permission.VIBRATE",
    "android.permission.WAKE_LOCK",
]
added = []
for p in perms:
    if f'"{p}"' not in text:
        text = re.sub(r"(<manifest[^>]*>)", r'\1\n    <uses-permission android:name="' + p + '" />', text, count=1)
        added.append(p.split(".")[-1])
if '"android.hardware.microphone"' not in text:
    text = re.sub(
        r"(<manifest[^>]*>)",
        r'\1\n    <uses-feature android:name="android.hardware.microphone" android:required="false" />',
        text,
        count=1,
    )
manifest.write_text(text, encoding="utf-8")
print("✓ 权限：" + ("新加了 " + "、".join(added) if added else "已经齐了"))

# 2. 屏幕方向 -----------------------------------------------------------
acts = list((ANDROID / "app" / "src" / "main").rglob("MainActivity.kt"))
if not acts:
    fail("找不到 MainActivity.kt")
act = acts[0]
code = act.read_text(encoding="utf-8")
if "SCREEN_ORIENTATION_PORTRAIT" in code:
    print("✓ 屏幕方向：已经改过")
else:
    line = (
        "    // 手机只竖屏；平板（短边至少 600dp）横竖都可以\n"
        "    if (resources.configuration.smallestScreenWidthDp < 600) {\n"
        "      requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT\n"
        "    }\n"
    )
    m = re.search(r"override fun onCreate\(savedInstanceState: (android\.os\.)?Bundle\?\)\s*\{[^\n]*\n", code)
    if m:
        # 放在 onCreate 的开头
        code = code[: m.end()] + line + code[m.end():]
    else:
        m2 = re.search(r"class MainActivity\s*:\s*TauriActivity\(\)\s*(\{\s*\})?", code)
        if not m2:
            fail("MainActivity.kt 的格式和预想的不一样，请把这个文件发给 Claude")
        body = (
            "class MainActivity : TauriActivity() {\n"
            "  override fun onCreate(savedInstanceState: android.os.Bundle?) {\n"
            + line.replace("    ", "    ", 1)
            + "    super.onCreate(savedInstanceState)\n"
            "  }\n"
            "}"
        )
        code = code[: m2.start()] + body + code[m2.end():]
    act.write_text(code, encoding="utf-8")
    print("✓ 屏幕方向：手机只竖屏，平板不限")

# 3. 启动底色、状态栏 ------------------------------------------------------
themes = list((ANDROID / "app" / "src" / "main" / "res").glob("values*/themes.xml"))
if not themes:
    print("！没找到 themes.xml，启动时可能会闪一下白，不影响使用")
for t in themes:
    x = t.read_text(encoding="utf-8")
    if "ingtrans-colors" in x:
        continue
    items = (
        "        <!-- ingtrans-colors：启动底色、状态栏和导航栏 -->\n"
        f'        <item name="android:windowBackground">{INK}</item>\n'
        f'        <item name="android:statusBarColor">{INK}</item>\n'
        f'        <item name="android:navigationBarColor">{INK}</item>\n'
        '        <item name="android:windowLightStatusBar">false</item>\n'
    )
    x2, n = re.subn(r"(<style[^>]*>)", r"\1\n" + items.replace("\\", "\\\\"), x, count=1)
    if n:
        t.write_text(x2, encoding="utf-8")
        print(f"✓ 颜色：{t.parent.name}/themes.xml")

# 4. 发布版签名 ---------------------------------------------------------
# 有 src-tauri/gen/android/keystore.properties 时，用它给发布版签名；没有就照常打包（打出来的包装不上）
gradle = ANDROID / "app" / "build.gradle.kts"
if gradle.exists():
    g = gradle.read_text(encoding="utf-8")
    if "ingtrans-signing" in g:
        print("✓ 签名：已经接好")
    elif "buildTypes {" in g and 'getByName("release") {' in g:
        # 在 android { } 里写 java.util.xxx 会被当成 Gradle 的 java 扩展，所以在文件开头 import
        for imp in ("import java.util.Properties", "import java.io.FileInputStream"):
            if imp not in g:
                g = imp + "\n" + g
        block = (
            "    // ingtrans-signing：有 keystore.properties 就用它签发布版\n"
            '    val ingtransKeystore = rootProject.file("keystore.properties")\n'
            "    if (ingtransKeystore.exists()) {\n"
            "        val props = Properties().apply { load(FileInputStream(ingtransKeystore)) }\n"
            "        signingConfigs {\n"
            '            create("release") {\n'
            '                keyAlias = props["keyAlias"] as String\n'
            '                keyPassword = props["password"] as String\n'
            '                storeFile = file(props["storeFile"] as String)\n'
            '                storePassword = props["password"] as String\n'
            "            }\n"
            "        }\n"
            "    }\n"
        )
        g = g.replace("    buildTypes {", block + "    buildTypes {", 1)
        g = g.replace(
            'getByName("release") {',
            'getByName("release") {\n'
            '            if (rootProject.file("keystore.properties").exists()) {\n'
            '                signingConfig = signingConfigs.getByName("release")\n'
            "            }",
            1,
        )
        gradle.write_text(g, encoding="utf-8")
        print("✓ 签名：接好了（有 keystore.properties 时自动签名）")
    else:
        print("！build.gradle.kts 的格式和预想的不一样，签名要手动接，请把这个文件发给 Claude")

print("\n好了，接着运行：pnpm tauri android build --apk")
