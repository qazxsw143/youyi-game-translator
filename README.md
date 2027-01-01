# 游译 · 游戏翻译工作台

面向 **RPG 视觉小说（Ren'Py、RPG Maker MV / MZ）与 Unity 游戏** 的 Windows 桌面翻译软件：自动识别引擎与文本形态 → 提取游戏文本 → 多引擎批量翻译 → 逐条审校 → 校验并安全写回游戏文件；同时提供运行时「实时挂钩」，在游戏运行中核对译文并收集漏翻文本。

- 技术栈：Electron 33 + React 18 + TypeScript + Vite；无边框深色桌面界面；所有数据保存在本机。
- 源码仓库：<https://github.com/qazxsw143/youyi-game-translator>
- 打包产物：`release/Youyi-1.0.4-portable.exe`（Windows x64 便携版，约 242 MB，双击即用，无需安装）。
- 界面预览：`screenshots/` 目录（`npm run e2e` 自动生成的 25 张全流程截图）。
- 1.0.4 更新：新增 **百度翻译 API**、**离线神经翻译** 两个引擎，并在「大模型 API」预设中加入 **LM Studio 本地**。
  - 百度翻译：填写自己的 APP ID 与密钥（密钥按既有机制加密存储），本地计算 MD5 签名；多行合并请求并自动节流，遇到限流/超时自动退避重试。
  - 离线翻译：随应用附带 Helsinki-NLP OPUS-MT 量化 ONNX 模型（`resources/models`，约 230 MB：`opus-mt-en-zh` 英→中、`opus-mt-ja-en` 日→英），由 `@huggingface/transformers` 在本地 CPU 推理，**全程不联网**；支持英语/日语 → 简体中文，常见界面短语走内置精确词表，术语表与占位符保护照常生效。打包时裁剪了非 Windows 平台的 onnxruntime 二进制与浏览器版 WASM。
  - LM Studio：在「大模型 API → 快速预设」中新增「LM Studio 本地」，一键填入默认地址 `http://127.0.0.1:1234/v1` 与模型示例，API Key 可留空。
- 1.0.3 更新：修复中文译文在游戏内显示为 **方块（□□□）** 的问题。游戏自带的 TextMeshPro 字体多为仅含拉丁字形的静态图集，缺中文字形；现随应用附带 TMP 中文字体 AssetBundle（`resources/runtime/YuyiCjkFont`，约 29 MB，来自社区项目 XUnity-TMP 的 Unity 2020.3 / TMP 1.4.0 字体包），安装时复制到游戏根目录并以 `FallbackFontTextMeshPro=YuyiCjkFont` 作为 TMP 全局回退字体，同时为 UGUI Text 写入 `OverrideFont=Microsoft YaHei`（系统已安装微软雅黑时）；旧版安装升级后启动游译会自动补齐字体与配置，无需重装。
- 1.0.2 更新：修复 Unity IL2CPP 游戏内 **TextMeshPro 文本不被捕获** 的问题。MelonLoader 0.7 会把 TMP 代理类型放到 `Il2CppTMPro` 命名空间，官方 XUnity 5.6.4 只认 `TMPro.*`，导致只翻译了传统 UGUI Text、游戏对话仍是英文；现改用随应用附带的 XUnity 5.4.5（RTLC 重新打包的 MelonMod-IL2CPP 兼容版，同时支持 `Il2CppTMPro.*` 与 `TMPro.*`），并默认开启 TextMeshPro / 3D TextMesh 钩子；检测到旧版官方 XUnity 时会提示并支持一键更新。同时兼容读取带 BOM 的 XUnity 译文/捕获文件。
- 1.0.1 更新：实时挂钩页新增 **Unity 运行时组件一键安装**——自动下载并部署 MelonLoader（IL2CPP）/ BepInEx 5（Mono）与 XUnity.AutoTranslator，预置离线 IL2CPP 生成依赖，自动把 XUnity 对接到本机翻译桥；同时修复实时捕获条目未参与翻译的问题。

---

## 一、功能一览

### 1. 引擎自动识别与文本提取

选择游戏文件夹或 `.exe` 后自动识别引擎；若误选了 `game` / `data` 子目录会自动上移到项目根目录。提取全程只读，不改动原文件。

| 引擎 | 识别依据 | 提取范围 | 写回方式 |
| --- | --- | --- | --- |
| **Ren'Py** | `game/*.rpy` | 角色对话、旁白、`menu:` 选项、`define Character(...)` 角色名；跳过注释、`init python:` 代码块与 docstring | 原地替换 `.rpy` 中对应字符串（保留前缀、尾引号与转义；`"` → `\"`，换行 → `\n`） |
| **RPG Maker MV** | `www/data/System.json` 或 `www/js/rpg_core.js` | System、Actors、Classes、Skills、Items、Weapons、Armors、States、Enemies、Troops、CommonEvents、MapInfos、MapXXX 中的对话（101/401/405 指令）、选项（102）、说话人、名称与描述 | 按 JSON 指针原位写回 `www/data/*.json`（保持紧凑格式） |
| **RPG Maker MZ** | `data/System.json` 或 `js/rmmz_core.js` | 同上（MZ 数据结构） | 同上 |
| **Unity** | `StreamingAssets`、`UnityPlayer.dll`、`GameAssembly.dll`、`*_Data/globalgamemanagers` | `Localization/locales/...` 与 StreamingAssets 下的 CSV / JSON / TXT；CSV 自动识别语言列（已有 `zh-CN` 列写该列，单语言列则原地覆盖） | 只改目标列 / 目标单元格，保持 CSV 其它列与换行风格 |
| **旧版 RPG Maker** | XP / VX / VX Ace 特征文件 | 仅识别并提示不支持 `.rvdata` 离线解析 | — |

> Unity 离线提取针对文本资源（CSV / JSON / TXT），不做图片 OCR；Unity 实时挂钩需配合 XUnity.AutoTranslator，游译可一键部署所需运行时组件（见下文 6.1）。

### 2. 多翻译引擎（可随时切换）

| 引擎 | 配置 | 说明 |
| --- | --- | --- |
| **大模型 API**（OpenAI 兼容） | Base URL、API Key、模型名、每批条数（1–30） | 内置预设：DeepSeek、OpenAI、硅基流动、通义千问、Ollama 本地、**LM Studio 本地**（`http://127.0.0.1:1234/v1`，Key 可留空）、自定义。要求模型输出严格 JSON，自动容错解析（代码块 / 对象 / 数组 / 映射）；整批失败自动逐条补译；把受保护片段的占位符替换为私有区字符后再发送、译回后还原，避免控制符被模型破坏 |
| **DeepL** | API Key | 按 Key 是否以 `:fx` 结尾自动选择 Free / Pro 接口 |
| **Google 免费翻译** | 无需 Key（可开关） | 使用 `translate.googleapis.com` 公共接口；受网络环境与限流影响 |
| **LibreTranslate** | 服务地址、可选 API Key | 支持公共实例与自托管（如 `http://127.0.0.1:5000`）；同样使用占位符保护 |
| **百度翻译** | APP ID、密钥（Secret Key） | 调用百度翻译开放平台通用文本翻译接口；签名 MD5(appid + q + salt + 密钥) 在本地计算，密钥加密保存；多行合并请求、标准版 QPS=1 自动节流、限流/超时退避重试，鉴权/余额错误直接中文提示 |
| **离线翻译** | 无需配置（随应用附带模型） | 本地 CPU 运行 OPUS-MT 量化 ONNX 模型，不访问网络；支持英语 / 日语 → 简体中文（日语经英文中转）；常见界面短语走内置精确词表，长句由模型翻译并做重复/标点清理；术语表与占位符保护同样生效 |
| **演示引擎** | 无需配置 | 内置三个示例工程全部文本的示例译文，不联网即可体验「翻译 → 审校 → 写回 → 还原」完整流程；词库之外的文本原样返回 |

- 请求带超时、取消（AbortSignal）与指数退避重试；401 / 403 鉴权失败不重试，429 重试后仍失败则提示限流。
- 术语库按「当前批次实际命中」筛选后注入大模型提示词，未命中的术语不占用上下文。
- 设置页可对当前引擎执行「测试连接」（用尚未保存的草稿参数实测一句示例文本）。

### 3. 文本库（逐条审校）

- 按状态（全部 / 未翻译 / 已翻译 / 已审校 / 已忽略 / 实时捕获 / 已写回）、类型、文件筛选，支持全文搜索与分页（每页 40 条）。
- 译文编辑：失焦自动保存，`Ctrl + Enter` 立即保存，`Esc` 撤销；实时按引擎规则校验受保护片段，缺失/多出时红色提示并阻止自动保存（可「仍然保存」，但补丁计划仍会报错阻止写回）。
- 快捷操作：标记已审校、忽略 / 取消忽略；批量：翻译所选、标记已审校、忽略、清空译文（二次确认）。
- 已写回的条目自动锁定（需先在补丁中心还原才能修改或设为未翻译）。
- 实时挂钩捕获的 `live` 条目也会出现在这里（带「实时捕获」标记，不参与文件写回），可修改其译文供后续实时命中。

### 4. 受保护片段校验

`src/shared/validate.ts` 统一识别必须保留的片段，翻译与写回两个环节都会校验：

- Ren'Py：`{w}`、`{color=#fff}` 等文本标签，`[player]` 等插值，`{{` / `}}`；
- RPG Maker：`\V[1]`、`\C[0]`、`\N[2]`、`\.`、`\|` 等控制符；
- Unity / 通用：`{0}`、`{name}`、`%s`、`%1$d`、`{{count}}`、`<tag>` 等富文本标签。

### 5. 补丁中心（安全写回 + 备份还原）

- 写回计划：按文件分组列出待写回原文/译文，统计待写回、已写回、校验错误、未翻译/已忽略。
- **默认阻止**存在校验错误的写回；可在确认弹窗中阅读风险后「忽略错误并强制写回」，或跳回文本库修正。
- 写回流程（事务式）：
  1. 校验所有待写回条目的受保护片段与译文非空；
  2. 校验每个文件当前的 SHA-256 与扫描基线一致（若期间被游戏更新或手动修改则整体拒绝）；
  3. 完整备份将被修改的文件到本地数据目录；
  4. 逐文件原子替换写入，任一步失败自动从备份回滚并清理本次备份；
  5. Ren'Py 项目若存在 `.rpyc` 并配置了 SDK 路径，自动调用 `renpy.exe <项目> compile` 重新编译。
- 还原：按时间从新到旧还原全部备份，逐个校验 `afterHash` 链；若发现文件被外部修改则整体中止，避免覆盖用户改动；还原后条目自动重置为「未写回」并保留译文。

### 6. 实时挂钩

只读旁路捕获，不改写游戏内存，也不修改可执行文件。

| 模式 | 适用引擎 | 工作方式 |
| --- | --- | --- |
| **rpgmaker** | RPG Maker MV / MZ | 以 `--remote-debugging-port=<端口> --remote-allow-origins=*` 启动游戏（或附加到已开启调试端口的实例），通过 Chromium DevTools 协议注入脚本拦截 `Window_Message.prototype.startMessage`：命中会话缓存译文时替换文本/选项/说话人直接显示；未命中先显示原文并交给翻译引擎，译文缓存供下次出现时使用 |
| **renpy** | Ren'Py | 在 `game/` 写入 `yuyi_live_bridge.rpy`（`config.say_menu_text_filter` 捕获并返回译文，保留原有 filter），捕获文本追加到 `game/yuyi_live/captured.jsonl`；应用每 0.5 秒增量读取、去重并翻译，译文写入 `game/yuyi_live/cache.json`，同一句下次出现时直接显示中文；支持一键卸载并清理缓存 |
| **unity** | Unity | 配合 XUnity.AutoTranslator：自动检测 `BepInEx/Translation|AutoTranslator/Translation|Translation/<语言>/Text` 或手动选择目录；只处理开始监听后新追加到 `_AutoGeneratedTranslations.txt` 的文本行（另有本地翻译桥同步接收 XUnity 的 `CustomTranslate` 请求），译文写入同目录 `yuyi_<目标语言>.txt`；在游戏中重载译文或重启后生效 |

- 实时翻译复用当前翻译引擎与术语表；`liveAutoTranslate` 可关闭（只收集不翻译）。
- 实时事件流（捕获、译文、系统、就绪、错误）实时显示在实时挂钩页，最多保留 300 条。

#### 6.1 Unity 运行时组件一键安装（MelonLoader / BepInEx + XUnity.AutoTranslator）

在「实时挂钩」页选中 Unity 项目，页面顶部「运行时组件」面板会显示识别到的脚本后端（`IL2CPP` / `Mono`）、架构（`x64` / `x86`）、加载器与 XUnity 的安装状态；点击 **一键安装运行时组件** 即可完成全部部署，无需手动下载或改配置。

| 项目 | IL2CPP 游戏（如 `Solas City Heroes`） | Mono 游戏 |
| --- | --- | --- |
| 加载器 | **MelonLoader 0.7.4**（`winhttp.dll` + `MelonLoader/`） | **BepInEx 5.4.23.6**（`winhttp.dll` + `BepInEx/`） |
| 文本插件 | `XUnity.AutoTranslator-MelonMod-IL2CPP 5.4.5`（RTLC 兼容版，支持 `Il2CppTMPro.*`）→ `Mods/`、`UserLibs/` | `XUnity.AutoTranslator-BepInEx 5.6.4` → `BepInEx/plugins/`、`BepInEx/core/` |
| TMP 中文字体 | `YuyiCjkFont`（29 MB AssetBundle，TMP 1.4.0 / Unity 2020.3，随应用附带）→ 游戏根目录，`FallbackFontTextMeshPro=YuyiCjkFont` | —（Mono 方案暂未附带） |
| 配置文件 | `AutoTranslator/Config.ini` | `BepInEx/config/AutoTranslatorConfig.ini` |
| 译文目录 | `AutoTranslator/Translation/<语言>/Text/`（游译写入 `yuyi_<语言>.txt`） | `BepInEx/Translation/<语言>/Text/` |

安装时游译会做的事：

1. 将运行时包下载并缓存到 `<数据目录>/runtimes/`（之后重装直接复用本地缓存，实测约 4 秒），再解压到游戏目录；其中 IL2CPP 使用的 XUnity 5.4.5 兼容版（约 720 KB）直接随应用附带在 `resources/runtime/`，其余官方发布包（MelonLoader / Cpp2IL / MelonLoader.UnityDependencies / .NET Runtime / BepInEx / XUnity BepInEx 版）从 GitHub Releases / builds.dotnet.microsoft.com 下载。
   - 为什么不用官方 XUnity 5.6.4 的 MelonMod-IL2CPP 包：MelonLoader 0.7 的 Il2CppInterop 生成的 `Unity.TextMeshPro.dll` 代理类型位于 `Il2CppTMPro` 命名空间，而官方版 `XUnity.Common` 固定按 `TMPro.*` 查找类型，导致 TextMeshPro 钩子（`TMP_Text.set_text` / `SetText` / `TextMeshProUGUI.OnEnable` 等）根本不会安装——只有传统 `UnityEngine.UI.Text` 会被翻译，游戏内对话/菜单仍是英文。RTLC 重新打包的 5.4.5 版本地修补了这些类型查找串，实测可安装全部 TMP 钩子。游译卸载时会完整移除这些文件，不会留下第三方残留。
2. **复制 TMP 中文字体回退资源**（仅 IL2CPP）：把随应用附带的 `YuyiCjkFont`（约 29 MB，来自社区项目 [XUnity-TMP](https://github.com/as176590811/XUnity-TMP) 的 Unity 2020.3 / 字体版本 1.4.0 字体包，内含覆盖中日韩字形的 `TMP_FontAsset`）复制到游戏根目录并记入安装清单。游戏自带 TMP 字体通常是仅含拉丁字形的静态图集，中文缺字会显示为方块；XUnity 会把该包注册到 `TMP_Settings.fallbackFontAssets` 作为全局回退字体，因此英文仍用游戏原字体，中文由回退字体渲染。
3. **离线预置 IL2CPP 依赖**（仅 IL2CPP）：预先放置 `MelonLoader/Dependencies/Il2CppAssemblyGenerator/Cpp2IL/Cpp2IL.exe`、`Plugins/Cpp2IL.Plugin.StrippedCodeRegSupport.dll`、`UnityDependencies/`（按游戏 Unity 版本匹配，如 `2020.3.35`）、`Dependencies/dotnet`（便携 .NET 6.0.36 运行时），并写入 `Il2CppAssemblyGenerator/Config.cfg` 与 `UserData/Loader.cfg`（开启 `force_offline_generation`）。这样首次启动游戏时生成器不再联网下载，十几秒即可完成互操作程序集生成。
4. 写入 XUnity 配置：`[Service] Endpoint=CustomTranslate`，`[Custom] Url=http://127.0.0.1:<端口>/translate`，`[General] Language/FromLanguage` 按项目语言设置，并开启 `EnableShortDelay`、`DisableSpamChecks`；`[TextFrameworks]` 下开启 `EnableTextMeshPro` 与 `EnableTextMesh`（3D 漂浮文字，默认关闭）；`[Behaviour]` 下写入 `FallbackFontTextMeshPro=YuyiCjkFont`（TMP 中文字体回退），系统已安装微软雅黑时同时写入 `OverrideFont=Microsoft YaHei`（UGUI Text 动态字体）；已有配置中的其它自定义项会保留（仅修改这些键）。
5. 在 `AutoTranslator/.yuyi-runtime.json`（或 `BepInEx/.yuyi-runtime.json`）记录安装清单，用于后续识别「由游译安装」并支持完整卸载。对于 MelonLoader 方案，检测磁盘上的 `UserLibs/XUnity.Common.dll` 是否包含 `Il2CppTMPro` 类型查找串：若是旧官方版则标记为“XUnity 需要更新为兼容版”，界面显示“需更新”，再次点击一键安装即可替换为兼容版（不需先卸载）。旧版安装（无 `YuyiCjkFont`）在升级后启动游译或同步配置时，会自动从 `resources/runtime/` 复制字体到游戏根目录、写入上述配置键并记入清单（无需手动重装）；卸载时一并移除。

工作流程：打开游译的实时挂钩页 → 点击「一键安装运行时组件」→ 点击「开始监听」→ 启动游戏。XUnity 捕获到的每条文本会以 `GET /translate?from=...&to=...&text=...` 发到游译本地翻译桥，游译用当前翻译引擎（或术语表/已审校译文）翻译后直接返回，同时写入 `yuyi_<语言>.txt` 并记入文本库的「实时捕获」条目（可事后审校修改，供后续命中）。首次启动 IL2CPP 游戏时 MelonLoader 需生成互操作程序集（通常 30–90 秒，视机器而定，期间游戏窗口可能短暂无响应），生成完成即可正常进入游戏。

卸载：「卸载组件」会移除加载器、插件与游译创建的配置文件并清理 `yuyi_*.txt` 译文，**保留游戏本体**；若游戏目录中原本已有非游译安装的 MelonLoader / BepInEx 或 XUnity，游译会保留原有文件（仅撤销自己新增/修改的内容，配置有备份可恢复），不会盲目覆盖。

### 7. 术语库

- 新增 / 行内编辑 / 删除 / 切换是否区分大小写；支持导入 CSV（前两列为原文与译文，可带表头，UTF-8 / TSV）。
- 同名原文再次添加会覆盖旧译文；界面提示重复。

### 8. 仪表盘、项目与设置

- 仪表盘：翻译覆盖率、文本条目、已写回、待翻译四项统计；进度图例；四步流水线（提取 → 翻译 → 校验写回 → 实时挂钩）；当前项目信息、当前翻译引擎与最近动态。
- 游戏项目：项目卡片（引擎、语言方向、路径、条目/文件/已写回/覆盖率）、设为当前、重新扫描（自动继承原文相同的已有译文；存在补丁时需先还原）、编辑、打开目录、移除（仅清理工作区与缓存，不动游戏目录，若仍有已写回补丁会提示先还原）。
- 新建项目：选择文件夹 / 选择 `.exe` / 粘贴路径识别，确认识别结果后创建并提取。
- 示例工程：星灯物语（Ren'Py，40 条）、雾港旅店（RPG Maker MV，94 条）、霓虹漂移（Unity，28 条），可单独或一键导入全部；示例会复制到本地数据目录中运行，不影响示例源文件。
- 设置：默认翻译引擎与各引擎参数、测试连接、默认语言、请求超时、实时自动翻译开关、Ren'Py SDK 路径、数据目录与版本信息；底部吸底保存栏提示未保存更改。

---

## 二、使用方式

### 直接运行（推荐给玩家 / 翻译者）

1. 双击 `release/Youyi-1.0.4-portable.exe`。
2. 首次打开可点击 **一键导入三个示例工程** 体验完整流程，或点击 **选择游戏并创建项目** 选择真实游戏目录。
3. 在「翻译工作台」选择翻译引擎（正式使用建议在「设置」里配置大模型 API / LM Studio、DeepL 或百度翻译并点击「测试连接」；无网络时可直接选「离线翻译」）→ 选择条目 → 开始翻译。
4. 在「文本库」审校、修改译文；在「术语库」锁定专名译法。
5. 在「补丁中心」刷新计划 → 写回游戏 → 启动游戏验证；如需回退，点击「还原全部」即可恢复原文件。
6. Unity 游戏实时翻译：在「实时挂钩」页点击 **一键安装运行时组件** → **开始监听** → 从游戏目录启动游戏；XUnity 捕获的文本会实时经本地翻译桥翻译并回传显示，漏翻文本会进入文本库的「实时捕获」分类。

> 便携版默认把项目索引、译文、备份与凭证保存在 `%APPDATA%\Youyi\data`（设置页「数据与关于」会显示实际路径，可一键打开）。
> 也可以设置环境变量 `YUYI_DATA_DIR` 指定数据目录、`YUYI_USER_DATA` 指定 Electron 用户数据目录。

### 从源码运行

要求：Node.js 18+（建议 20/22）、Windows 10/11 x64。

```bash
npm install
npm run build        # 编译主进程（tsc）与渲染端（vite build）
npm start            # 启动 Electron（加载 dist/）
npm run dev          # 开发模式：Vite 5173 + Electron 热更新
```

常用脚本：

| 命令 | 作用 |
| --- | --- |
| `npm run build:main` / `build:renderer` / `build` | 分别构建主进程、渲染端或全部 |
| `npm run typecheck` | 渲染端与主进程 TypeScript 严格检查 |
| `npm test` | 运行后端单元测试（`tsx --test tests/*.test.ts`，当前 48 项，含离线模型真实推理 1 项） |
| `npm run e2e` | 真实启动 Electron 走完 16 步全流程并输出截图到 `screenshots/`（需先 `npm run build`） |
| `npm run fetch:models` | 下载/补齐离线翻译模型到 `resources/models/`（已随仓库附带，一般无需执行；打包前可校验） |
| `npm run icon` | 由 SVG 生成 `build/icon.png`、`build/icon.ico`（多尺寸） |
| `npm run dist:portable` | 构建并打包 Windows x64 便携版到 `release/`（会一并打入 `resources/models` 离线模型） |

国内网络安装 Electron 时可使用镜像：

```bash
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" npm install
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" npm run dist:portable
```

---

## 三、安全与数据

- **渲染进程隔离**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；仅通过 `preload.ts` 暴露白名单 IPC API（`window.yuyi`）；CSP 限制脚本与连接来源；禁止窗口导航与新开窗口（外链仅允许 `http/https` 并用系统浏览器打开）。
- **凭证保护**：API Key 等字段保存前经 Electron `safeStorage` 加密（`enc:` 前缀）；系统安全存储不可用时退化为 `b64:` 本地编码（仅避免明文显示，不等同于加密），界面上以密码框展示。
- **本地数据目录**（默认 `%APPDATA%\Youyi\data`）：
  - `state.json`：项目索引、当前项目、术语表、设置（凭证为密文）；
  - `projects/<项目id>/entries.json`、`meta.json`（文件哈希基线）、`backups/<备份id>/files/...` 与 `backup.json`；
  - `demo-games/<示例>/`：导入的示例工程副本；
  - `runtimes/`：Unity 运行时组件下载缓存（MelonLoader / BepInEx / XUnity / Cpp2IL / UnityDependencies / .NET 运行时，可随时删除，重装时会重新下载）。
- 写入使用临时文件 + `rename` 原子替换；读写同一状态按 key 串行化，避免并发覆盖。
- 移除项目只删除上述数据目录下的项目缓存，不会删除或修改任何游戏目录中的文件。

---

## 四、工程结构

```
src/
  shared/            共享类型、IPC API 接口、受保护片段校验
  core/              与 Electron 无关的核心逻辑（可单测）
    detect.ts        引擎识别、扫描与写回分发
    renpy.ts          Ren'Py 解析 / 编码 / 写回
    rpgmaker.ts       RPG Maker MV / MZ JSON 指针提取与写回
    unity.ts          Unity CSV / JSON / TXT 提取与写回
    csv.ts            CSV 解析 / 序列化
    fsutil.ts         路径、哈希、JSON 指针、原子读写辅助
    demo.ts           示例工程元数据与离线演示词库
    translate/        翻译服务（prompt、engines、baidu、offline、parsers、glossary、service）
    live/             RPG Maker 注入脚本、Ren'Py 桥接脚本、XUnity 译文格式工具
    patcher.ts        补丁计划、事务写回、回滚、备份还原、Ren'Py 编译
  main/              主进程：main、preload、ipc、store（数据与业务）、live（实时挂钩会话）
    unityRuntime.ts   Unity 运行时组件检测 / 下载 / 安装 / 卸载 / 配置同步 / 翻译桥服务端
    unityTemplates.ts XUnity.Config.ini 与 MelonLoader Loader.cfg 默认模板
  renderer/          渲染端：App、context、lib、styles.css、components/、pages/（8 个页面）
examples/            三个示例工程（starlight / mist-harbor / neon-drift）
resources/           随包资源：runtime/（兼容版 XUnity、TMP 中文字体）、models/（离线 OPUS-MT 量化模型）
tests/               单元测试（validate / translate / enginesExtra / extract / liveHook / storePatch / unityRuntime）
scripts/             构建示例、生成图标、下载离线模型（fetch-offline-models.mjs）、E2E 验收脚本
build/               应用图标（icon.ico / icon.png）
screenshots/         E2E 截图与 e2e-report.json
```

主进程编译到 `dist-electron/`（CommonJS），渲染端打包到 `dist/`；`package.json#main` 指向 `dist-electron/main/main.js`。

---

## 五、测试与验收

- **单元测试 48 项全部通过**（`npm test`）：
  - `validate.test.ts`：三引擎受保护片段识别与校验、占位符保护 / 还原；
  - `translate.test.ts`：本地 mock HTTP 服务覆盖 OpenAI 兼容成功 / 401 不重试 / 非 JSON 逐条补译、DeepL、Google、LibreTranslate 占位符保护、演示引擎、提示词与术语筛选、URL 规范化、实时挂钩 `live` 条目的显式翻译；
  - `enginesExtra.test.ts`（6 项）：百度签名与官方文档示例一致、超长文本切分可还原、多行打包与签名校验、mock 服务下的批量翻译 / 占位符还原 / 逐行拼接 / `usage.requests`、鉴权错误（54001）不重试与缺少 APP ID/密钥提示；离线翻译语言路由、内置界面词表精确命中、句末标点补全与重复输出折叠 / 标点清理、目标语言与源语言及模型目录校验；**加载 `resources/models` 真实模型**完成英语、日语 → 中文推理，并经统一翻译服务写回译文；
  - `extract.test.ts`：三引擎示例提取条数（40 / 94 / 28）、Ren'Py / RPG Maker / Unity 回写（含无目标语言列 CSV、JSON 指针）、XUnity 格式解析；
  - `liveHook.test.ts`：在 `vm` 沙箱中执行 RPG Maker 注入脚本，验证拦截对话、命中缓存替换、超时放行与缓存写入；
  - `storePatch.test.ts`：导入 → 翻译 → 校验 → 写回 → 还原 → 重扫继承；校验阻止与强制写回、外部修改中止、术语与设置加密持久化（含百度密钥 `enc:` 加密、新增引擎白名单保存/重载）、手动编辑 / 审校 / 忽略 / 批量清空等；
  - `unityRuntime.test.ts`（9 项）：IL2CPP 游戏的 MelonLoader + XUnity 兼容版 + Cpp2IL/SCR/UnityDependencies/.NET 部署、配置写入、清单与幂等重装、卸载清理及游戏本体保留；已有安装（保留原文件并恢复配置备份）；Mono 游戏的 BepInEx 5 安装/卸载；配置键写入（含 `EnableTextMeshPro` / `EnableTextMesh` / `FallbackFontTextMeshPro` / `OverrideFont`）与未知后端拒绝；拒绝覆盖已有非游译 XUnity；兼容版 XUnity 与 TMP 中文字体 `YuyiCjkFont` 附带在 `resources/runtime/`；识别官方版 XUnity 缺少 `Il2CppTMPro` 兼容并提示更新；TMP 中文字体回退资源的新装复制、旧安装同步自动补齐（写入配置与清单）及卸载清理；本地翻译桥 HTTP 服务（200/health/空文本/并发去重/502/404/405/413）。
- **E2E 验收 16 步全部通过**（`npm run e2e`，Playwright 驱动真实 Electron）：启动空工作区 → 导入三个示例 → 项目页 → 文本库手动编辑并保存 → 搜索筛选 → 演示引擎翻译 23 条（23/23 完成）→ 回填文本库（剩余未翻译 0）→ 补丁计划与写回（40 条、1 个文件，自动备份）→ Ren'Py 实时桥安装与卸载 → 术语添加 → 设置页测试连接 → 仪表盘 → 还原备份（已写回归零）→ 切换到雾港旅店（RPG Maker MV）与霓虹漂移（Unity）验证仪表盘与实时挂钩界面。全程未捕获到渲染进程错误日志。
- **真实 Unity IL2CPP 游戏验收 14 项通过 + 1.0.2 实机复测**（真实游戏 `Solas City Heroes v1.0.1`，Unity 2020.3.35f1，IL2CPP x64）：在工作区创建项目 → 运行时组件面板识别为 IL2CPP 且显示 MelonLoader 方案 → 应用内一键安装（首次约 16 秒）→ 磁盘 13 项部署完整（winhttp、MelonLoader、XUnity 插件、配置、清单、Cpp2IL、SCR、UnityDependencies、生成器 Config.cfg、.NET 运行时、Loader.cfg、译文目录）→ XUnity 配置指向本机翻译桥 → 清单与版本匹配 → 启动监听 → 启动游戏 40 秒内捕获文本、经演示引擎翻译并写入 `yuyi_zh-CN.txt`（5 条）→ 事件流同时出现捕获与译文写入 → 文本库新增 5 条实时捕获条目并带译文 → 应用内卸载后无残留且游戏本体完整 → 再次安装走本地缓存约 4 秒且配置仍指向桥。
  1.0.2 实机复测（MelonLoader 0.7.x 下文本为 `Il2CppTMPro` 命名空间）：将官方 XUnity 5.6.4 换成随应用附带的 RTLC 5.4.5 兼容版后，日志出现 `Hooked Il2CppTMPro.TextMeshProUGUI.OnEnable`、`Hooked Il2CppTMPro.TextMeshPro.OnEnable`、`Hooked Il2CppTMPro.TMP_Text.set_text` / `SetText` / `SetCharArray`、`Hooked UnityEngine.UI.Text.set_text`、`Hooked UnityEngine.TextMesh.set_text`，说明 TextMeshPro 钩子已安装；游戏菜单文本被捕获并写入译文（`Save & Return=保存并返回`、`Default keys=默认按键`、`Commence adventure=开始冒险` 等 10 余条 TMP 文本），`_AutoGeneratedTranslations.txt` 与 `yuyi_zh-CN.txt`（含 BOM 首行）解析与去重正常。
  1.0.3 实机复测（中文方块修复，同一游戏）：将随包的 `YuyiCjkFont`（29,073,069 字节，AssetBundle 内 TMP 字体版本 1.4.0，与游戏 TMP 版本一致）放入游戏根目录，配置 `FallbackFontTextMeshPro=YuyiCjkFont` 与 `OverrideFont=Microsoft YaHei` 后，日志出现 `Attempting to load TextMesh Pro font from asset bundle.`、`Loaded TextMesh Pro font uses version: 1.4.0`、`Loaded fallback font for TextMesh Pro: YuyiCjkFont`，且无 `The specified override font is not available` 报错；主菜单按钮由 `□□□□` 方块正常显示为「新的冒险 / 继续冒险 / 设置 / 图鉴 / 制作人员名单」。
- **1.0.4 冒烟与实机验证**：
  - 开发态（Playwright 启动 Electron）：设置页显示 7 个引擎卡片（含「百度翻译」「离线翻译」）；离线翻译「测试连接」成功，耗时 1354 ms，示例译文「你好，冒险家欢迎来到银灯客栈」；「大模型 API」预设含「LM Studio 本地」，点击后 Base URL 为 `http://127.0.0.1:1234/v1`；百度表单含 APP ID 与密码框（密钥）；无渲染进程报错。
  - 打包态（Playwright 启动 `release-build4/win-unpacked/游译.exe`）：成功从 `resources/examples` 导入三个示例工程；离线翻译「测试连接」成功（耗时 1293 ms），验证打包后的 `resources/models` 与 `onnxruntime-node` 原生模块在 `app.asar.unpacked` 中可正常加载；无渲染进程报错。
  - 打包产物：`release/Youyi-1.0.4-portable.exe` 体积 241,999,084 字节（约 242 MB）；`resources/models` 230 MB（`opus-mt-en-zh` 与 `opus-mt-ja-en` 各含 encoder / decoder_merged 量化 ONNX 与分词文件）；打包时通过 `files` 排除 macOS / Linux / Windows arm64 的 onnxruntime 二进制与 `onnxruntime-web`，`app.asar` 约 44 MB、`app.asar.unpacked` 约 53 MB。
- **打包冒烟测试（1.0.3 历史）**：以 Playwright 启动打包后的 `游译.exe`（`win-unpacked`），确认打包后可从 `resources/examples` 读取示例并导入项目；`resources/runtime/` 内随包附带兼容版 XUnity 压缩包（720,474 字节）与 TMP 中文字体 `YuyiCjkFont`（29,073,069 字节）；便携版 `release/Youyi-1.0.3-portable.exe` 体积 105,734,723 字节。

> 说明：离线翻译引擎在测试中使用随包真实模型推理；百度翻译使用 mock 服务覆盖签名/批量/错误分支，未在 CI 中调用真实付费 API；请在设置页用「测试连接」验证你的 APP ID / 密钥与网络。离线模型来源：Helsinki-NLP OPUS-MT（CC-BY-4.0，ONNX 转换来自 Hugging Face `Xenova/opus-mt-en-zh` 与 `Xenova/opus-mt-ja-en`），推理运行时 `@huggingface/transformers` + `onnxruntime-node`（MIT）。

---

## 六、已知限制与注意事项

1. **Google 免费翻译**使用非官方公共接口，国内网络可能无法直连或触发限流；正式使用建议配置大模型 API（含 LM Studio 本地）、DeepL、百度翻译、自托管 LibreTranslate 或离线翻译。开发环境实测该接口经代理返回 502，翻译逻辑本身由格式兼容的 mock 与其它引擎路径覆盖。
2. **旧版 RPG Maker（XP / VX / VX Ace）**仅能识别，暂不支持 `.rvdata` 离线解析与实时挂钩。
3. **Ren'Py 实时桥**：首次捕获的句子当轮保持原文，译文在下次出现时生效（由 `say_menu_text_filter` 机制决定）；只覆盖对话 / 菜单文本；若游戏只加载 `.rpyc`，需配置 Ren'Py SDK 路径以便自动编译，或在启动游戏时让其自行重新编译。卸载会删除桥接脚本与 `game/yuyi_live` 缓存。
4. **RPG Maker 实时挂钩**依赖 Chromium 远程调试端口，仅适用于 MV / MZ（NW.js）且可能受个别自定义插件影响；需允许以调试端口启动游戏，或手动以 `--remote-debugging-port=9222 --remote-allow-origins=*` 启动后使用「仅附加」模式。
5. **Unity 实时挂钩**：
   - 运行时组件由游译一键安装（IL2CPP → MelonLoader + XUnity MelonMod；Mono → BepInEx 5 + XUnity BepInEx）。安装和首次启动生成互操作程序集时需要联网下载约 75 MB 依赖（IL2CPP 首次）或约 2 MB（Mono）；安装后依赖缓存在 `<数据目录>/runtimes/`，离线环境下只要缓存存在也可重装。个别定制加载器或经加壳/修改的 `winhttp.dll` 游戏可能不兼容，可在游戏目录确认是否已有加载器。
   - IL2CPP 游戏首次启动需由 Cpp2IL 生成互操作程序集（通常 30–90 秒，本机实测约 16–17 秒），期间游戏窗口可能短暂无响应；生成结果保存在游戏目录 `MelonLoader/Interop/` 与 `MelonLoader/Dependencies/Il2CppAssemblyGenerator/`，之后启动恢复正常速度。
   - 翻译桥采用同步回传：XUnity 请求到达后游译先完成翻译再返回，因此单条文本的显示会等待当前引擎的响应时间；若请求引擎失败会回退为原文并记入失败数。XUnity 的 `FromLanguage` 可为 `auto`，桥端按项目配置处理。
   - 只处理开始监听后新追加到 `_AutoGeneratedTranslations.txt` 的文本，以及通过本地翻译桥（`CustomTranslate`）进来的请求；译文写入 `yuyi_<语言>.txt` 并同步为文本库「实时捕获」条目。若游戏改用手动安装的 XUnity，可在实时挂钩页手动选择译文目录。
   - 中文显示：IL2CPP 方案会附带 `YuyiCjkFont`（TMP 1.4.0 / Unity 2020.3 字体包，约 29 MB）作为 TMP 全局回退字体，解决对话/菜单中文显示为方块的问题；字体包版本与游戏差异较大时 XUnity 会在日志中提示 `TextMesh Pro version mismatch`（仅警告），若个别文字仍缺字可更换其它 TMP 中文字体包并更新 `FallbackFontTextMeshPro`。传统 UGUI Text 依赖系统微软雅黑（`OverrideFont`）；图片/图集内的文字不在字体修复范围内。Mono 方案暂未附带 TMP 中文字体。
   - 卸载时若游戏目录原本已有非游译安装的运行时，不会删除原有加载器与插件，只撤销游译新增或改动的部分并恢复配置备份。
6. **Unity 离线提取**仅读取文本资源（CSV / JSON / TXT），不处理图片、字体或图集内文字。
7. **翻译质量**取决于所选模型与提示词；大模型输出不符合 JSON 时自动逐条补译，仍失败的条目保持原状态并计入失败数，可在文本库手动翻译或重试。
8. **写的安全边界**：写回基于「扫描时的文件哈希基线」；若扫描后游戏更新或你手动改过被写文件，写回会被拒绝并要求重新扫描。重新扫描会继承原文相同的已有译文，但不会保留已写回状态（需先还原）。
9. **凭证回退**：系统安全存储不可用时使用 `b64:` 本地编码，不能抵御能读取你 Windows 账户文件的攻击者，请勿把数据目录分享给不可信的人。
10. **示例工程**中的译文为演示用示例译文，不代表官方或正式本地化文本；演示引擎仅用于体验流程。
11. **百度翻译**需要你在百度翻译开放平台自行注册并开通通用文本翻译，填写 APP ID 与密钥；免费标准版有字符额度与 QPS=1 限制，游译已按请求合并与 1.1 秒间隔节流并对 54003/54005 等限流错误退避重试，大批量翻译建议申请高级版。APP ID 以明文保存在本机配置，密钥加密保存；若平台开启了 IP 白名单，请把本机出口 IP 加入白名单（否则会提示错误 58000）。
12. **离线翻译**的模型为 OPUS-MT 小模型（量化后约 230 MB），仅支持源语言为英语 / 日语（自动识别时按假名 / 拉丁字母判断）且目标语言为简体中文；日语经英语中转，质量低于大模型或 DeepL，长句可能存在漏译、直译或把多义词译偏的情况，适合无网络时兜底或辅助理解，正式发布前请审校。常见界面短语（约百余条）按精确匹配优先走内置词表，其余文本才交给模型；不支持图片/字体文字，也不改变原文中的受保护占位符。
13. **LM Studio 本地**：需先在 LM Studio 中加载模型并启动本地服务（默认 `http://127.0.0.1:1234`，OpenAI 兼容地址结尾为 `/v1`）；若修改了端口或模型名，请在「大模型 API」里相应修改 Base URL 与模型名称。本地地址允许不填 API Key；调用量受本机 CPU / 显存与模型大小限制，45 秒超时对慢速模型可能偏短，可在设置页调大「单次请求超时」。
