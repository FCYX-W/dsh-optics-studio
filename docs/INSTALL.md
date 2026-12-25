# 安装与排错

## 前提

| 项 | 要求 |
|---|---|
| 系统 | Windows 10/11 用于 DSH 桌面版和 OpticStudio 核对；Optiland 核心计算不依赖 Windows |
| DSH | DeepSeek Harness 桌面版，插件 API 与此仓库 `0.3.0` 开发时版本兼容 |
| Python | 64 位 CPython 3.11 或更新（本次验证 3.11.9），独立 `.venv` 推荐 |
| Node | 由 DSH 桌面版提供（本次验证 v24.21.0）；自检脚本可直接用 `node` |
| 可选 | Ansys Zemax OpticStudio 2024 R1，只用于打开导出的 `.zmx` 人工/后续核对 |

不需要 Zemax 授权即可运行 Optiland 数值设计；不需要系统预装 NumPy/SciPy，虚拟环境安装 requirements 即可。

## 1. 放置插件包

```powershell
$dst = Join-Path $env:USERPROFILE '.dsh\plugin-sources'
New-Item -ItemType Directory -Force $dst | Out-Null
Set-Location $dst
git clone https://github.com/<your-account>/dsh-optics-studio.git
Set-Location dsh-optics-studio
```

## 2. Python 虚拟环境

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -c "import optiland, numpy, scipy; print(optiland.__version__, numpy.__version__, scipy.__version__)"
```

启动器选用 Python 的顺序：`DSH_OPTICS_PYTHON` → 插件目录 `.venv` → 当前用户标准 Python 3.11（Windows）→ PATH 的 `python`/`python3`。如果使用 Conda/其他路径：

```powershell
$env:DSH_OPTICS_PYTHON = 'D:\envs\optics\python.exe'
```

长期配置可放在启动 DSH 的环境变量里，或在 profile patch 中配置同名字段（见第 4 节）。

## 3. Node 依赖

```powershell
npm install --omit=dev
# 或 pnpm install --prod
```

只需要 DSH 的 `@deepseek-ai/schemastery`。如果 DSH profile 已经提供可解析版本且不愿安装 node_modules，可确认 `node -e "import('@deepseek-ai/schemastery')"` 能成功加载；不要复制 DSH 安装目录下的整个 runtime 到仓库。

## 4. 在 DSH profile 中启用

下面的手工方式对应开发时桌面 profile；如果有新版 DSH 的本地插件安装入口，优先按该入口操作。

1. 在 `~/.dsh/profiles/desktop/package.json` 的 `dependencies` 中添加：

   ```json
   "dsh-optics-studio": "link:C:/Users/<you>/.dsh/plugin-sources/dsh-optics-studio"
   ```

2. 在同一个 `package.json` 的 `dsh.profile.bundles` 中添加 `"dsh-optics-studio"`。
3. 在 `~/.dsh/profiles/desktop/cordis.patch.yml` 中添加/更新：

   ```yaml
   - id: optics-studio
     config:
       enabled: true
       workDir: 'C:/Users/<you>/Documents/Zemax/DSH'
       stateDir: 'C:/Users/<you>/.dsh/optics-studio/state'
       opticsDir: '' # 或本机 OpticStudio 路径，仅作显示与说明
       httpPort: 39031
       toolCallTimeoutMs: 600000
   ```

   路径比较：`workDir` 和 `stateDir` 留空或省略时取用户主目录默认值；`opticsDir` 留空即可，Optiland 不使用 Zemax 安装目录。

4. 如果 DSH 没有自动读取本包的 [cordis.patch.yml](../cordis.patch.yml)，把该文件中的 `insert` 条目（按当前 DSH 格式）加入 profile patch。不同 DSH 版本可能要求 profiles 下特定目录，请以本机 profile 为准。
5. 完全退出后重新启动 DSH；新会话的规则中应出现 `optics-studio` skill，左侧出现“光学系统设计”。首次打开面板后点“连接计算引擎”；从这以后新会话加载插件时桥接会按需启动。

### 用环境变量直接启动桥接（高级）

```powershell
$env:DSH_OPTICS_WORKDIR = 'D:\Optics\DSH'
$env:DSH_OPTICS_STATE_DIR = 'D:\Optics\.dsh-state'
$env:DSH_OPTICS_HTTP_PORT = '39031'
node .\lib\bridge.mjs
```

这仅启动本地 HTTP 桥接；DSH 面板/工具仍需第 4 节的 bundle 链接。

## 5. 自检

```powershell
node .\scripts\smoke-test.mjs
```

脚本使用系统临时目录和一个空闲的本地端口，因此不会写入你的真实工程；成功时输出类似：

```json
{"ok":true,"engine":"Optiland 0.7","mode":"Optiland 0.7 (local numerical engine, not Zemax ZOS-API)","bridgeVersion":"0.3.0","connected":true,"isolated":true}
```

若失败，先看错误是 Python/Optiland 导入还是端口占用；不要把 `out/`、`.venv` 或用户数据目录提进仓库。

## 6. 更新、卸载与回滚

- 更新：`git pull` → 如 requirements 变更则 `.\.venv\Scripts\python.exe -m pip install -r requirements.txt` → 在 DSH 中禁用再启用插件/重启。原先已验证的 Windows 开发副本可能需要在 profile 插件管理里 disable→enable 以重新加载 client。
- 卸载：在 DSH profile 中禁用并移除 `dsh-optics-studio` 链接/bundle，再决定是否删除 `~/.dsh/plugin-sources/dsh-optics-studio`。不要删除 `workDir` 中自己的设计，除非你确认备份。
- 回滚：Git checkout 上一个 tag/commit，重装 requirements；项目 JSON 自带版本历史，报告可重新生成。

## 常见问题

| 现象 | 排查 |
|---|---|
| 面板显示“引擎未连接”但 DSH 顶部插件已加载 | 点“连接计算引擎”；查看 `~/.dsh/optics-studio/optics-boot.log`；确认端口未被占用；运行 `node scripts/smoke-test.mjs` |
| 报 `No module named optiland` | 虚拟环境未安装 requirements，或启动器选到了别的 Python；设置 `DSH_OPTICS_PYTHON` 指向已装的 Python |
| 报 `port in use` | 修改 profile 的 `httpPort`；不要同时运行两个相同端口 |
| 加载插件时报无法解析 `@deepseek-ai/schemastery` | 在插件目录执行 npm/pnpm 安装生产依赖，或确认 DSH 提供的模块解析路径 |
| 改了 `client.js` 刷新没反应 | client 被 DSH 缓存；在 DSH 中禁用再启用插件或重启；没有构建步骤，只有 DSH 热重载器同时运行才自动刷新 |
| `workDir` 写不进 | 检查沙箱/权限；`workDir` 应是可写的真实目录；路径建议使用正斜杠或双反斜杠 JSON 转义 |
| 面板是白屏 | 已带错误边界；如仍白屏，查看 DSH 开发者工具控制台/重启客户端；错误边界页面会显示异常文本而不是静默空白 |
| 导出的 ZMX 在 OpticStudio 里值不同 | Optiland 与 OpticStudio 的材料库、温度/折射率模型和求解口径可能不同；以 OpticStudio 实际追迹为准，不要把 Optiland 数值称为 Zemax 实测 |
| 如何仅做手工输入核对 | 面板第 6 页按中文界面指引；优先推荐直接打开 `【最新版】*.zmx`，避免整表粘贴行号错位 |

## 数据备份

所有关键结果在 `workDir/<slug>/project.json` 与 `versions/`、`report.md`、`.zmx`。提交 GitHub 前请确保 `.gitignore` 生效，不要把实际客户设计放到公开仓库。
