# dsh-optics-studio · DeepSeek Harness 光学设计台

把“提指标 → 查资料、算理论 → 给候选并等用户选 → 建模 → 仿真实测 → 分轮优化 → 可制造性/公差预筛 → 自动返工 → ZMX 核对 → 报告”串成一个可追溯工作流的 DeepSeek Harness（DSH）插件 + Skill。

> **English summary.** `dsh-optics-studio` is a DeepSeek Harness plugin and skill for coaxial optical-system design. For refractive systems it searches documented starting-point ideas, computes first-order feasibility, asks the user to choose a candidate, then builds and optimizes a real sequential ray-tracing model with [Optiland](https://github.com/HarrisonKramer/optiland), performs solid-geometry and tolerance checks, and stops after three failed automatic redesign passes. Version 0.4 added a **dedicated reflective / catadioptric workbench** that validates and displays real results produced by a specialist reflective solver through a strict import contract, with its own layout, feasibility, report and latest-version `.zmx` archive. It never sends a reflective prescription through the legacy refractive engine. Version 0.5 extends that workbench with full conic/even-asphere sag geometry, segment rays with propagation arrows, structured requirement/actual/verdict tables, full optimization-round history, spot scatter diagrams, and hard-gated tolerance summaries (linear worst/RSS, Monte Carlo, compensation declaration). Version 0.6 adds **in-panel project loading**: a native “选择工程文件夹…” button opens any valid DSH project from disk, saved/known projects appear as clickable chips, and a dedicated reflective button opens the reflective workbench straight on its optimization rounds. Version 0.7 adds **visible-light (0.38–0.78 μm) refractive design** beside the preserved thermal-infrared workflow: automatic SCHOTT-glass candidate sets (N-BK7 / N-SF11 / N-SK16 / N-F2), F/d/C sampling, real visible-ray tracing and chromatic optimization, band-aware prototype tolerance presets and MTF screens, visible reports and the same ZMX export/archive path. **All Optiland numerical results are Optiland results, not Zemax measurements; external-solver results retain the provenance declared in their import.** The UI is currently Chinese.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB)
![DSH](https://img.shields.io/badge/DeepSeek%20Harness-plugin-4B6BFB)
![Version](https://img.shields.io/badge/version-0.7.0-success)

## 它解决什么问题

不少“光学优化脚本”会直接拿一个种子镜头反复压评价函数，却忽略三件事：初始结构是否适合、用户是否同意结构变更、图纸上的好指标能否制造。本项目把这几件事放到同一个有状态的工作台里：

- **先讨论再建模**：工作波段、焦距、F 数、视场、探测器、长度/厚度边界、验收门限先整理成规格；缺项和假设明确列出。
- **先理论再优化**：先查成熟设计思路并记录来源，再用一阶公式自行分配光焦度、估算曲率/厚度并校核。理论不达标不进入正式建模。
- **用户选结构，插件管调参**：理论阶段给出多种拓扑的优缺点和明确推荐，由用户选定后才建模。增删镜片、拆合胶合、换材料体系、新增非球面必须额外征得用户同意。
- **真实数值引擎**：基线、点列、FFT MTF、优化和公差均调用 Optiland 实际追迹；不是让语言模型“编曲线”，也不是 Zemax ZOS-API。
- **可制造性是一票否决**：按全口径局部厚度和相邻曲面矢高检查真实间隙；只比较顶点间隔会把“两片玻璃穿模”误判为空气间隙 0.4 mm。
- **公差不是事后装饰**：27 项灵敏度、线性最坏/RSS 预测、蒙特卡洛统计、置信区间和工艺风险同屏显示。公差限的默认值是**工程预筛假设**，不是供应商承诺。
- **有限自动返工**：可行性不通过时，在同一已批准拓扑内重置参数、重新优化、重新评价，最多 3 次；仍不通过就明确提示“请更换设计”，不会悄悄加镜片或把诊断数值包装成交付。
- **可见、可停、可追溯**：浏览器面板、工具与 CLI/HTTP 共用同一个桥接与磁盘状态；刷新/重启后仍保留选择、轮次、可行性结果与报告。

## 工作流

```text
用户给指标
  └─▶ ① 需求与理论：资料检索 + 一阶计算 + 候选与推荐
            └─▶ 用户选择（optics_choose）
                     └─▶ ② 建模（optics_build）→ ③ 仿真（optics_evaluate）
                                  └─▶ 分轮优化（optics_optimize，另存版本）
                                           └─▶ ④ 可制造性与公差（optics_feasibility）
                                                   ├─ 通过 → ⑤ optics_report + 原生 ZMX 供 OpticStudio 核对
                                                   └─ 不通过 → 同一拓扑自动重设/重优化/重评，最多 3 次
                                                                   └─ 仍不通过 → 状态 needs-redesign：提醒更换设计
```

面板与工具都覆盖同一条链路。`optics_*` 工具既注册给 DSH Agent，也通过 stdio/HTTP 调用同一个 `lib/bridge.mjs`。

## 主要功能

| 模块 | 已实现内容 |
|---|---|
| 规格与理论 | 波长/波段、EFL、F/#、像高、Nyquist、艾里斑/截止频率换算；薄透镜/ABCD 近轴分配；**按波段自动路由**：红外 Ge/ZnSe/Si 或可见光 SCHOTT 玻璃（N-BK7/N-SF11/N-SK16/N-F2）；生成并评分候选结构 |
| 约束建模 | 共轴定焦序列光学；红外 Ge/ZnSe/Si 与可见光真实 SCHOTT 玻璃；空气间隔、中心/边缘厚度、总长、半口径与真实光线包络；可见光 3 片 Cooke 三分离式含两段空气间隔和 F/d/C 权重 |
| 真实仿真 | Optiland 顺序追迹、可见/红外逐波长色散、RMS 点列半径/像元倍数、FFT MTF、主波长子午/弧矢曲线、Nyquist 标记；可见光按各波长追迹并由跨波长残差抑制离焦/位置色差 |
| 优化 | 仅调已批准结构内半径、中心厚度、空气间隔；每轮另存版本；评价函数带厚度/间隙约束；退化可回退 |
| 几何硬门 | 全口径局部厚度、相邻镜片按真实矢高求实际最小间隙、过盈位置/半径、边沿斜率；穿模一票否决 |
| 公差预筛 | 逐项扰动灵敏度（可见光约束例 27 项，随口径/片数/表面数变化）：半径、中心厚、空气/后截距、等效折射率 Δn、元件 X/Y 偏心、绕轴倾斜；灵敏度、RSS、线性最坏、可覆盖次数的蒙特卡洛（标准评估默认 100 次）、均值/P05/P95、Wilson 95% CI、直方图；**公差限与 MTF 门限按波段取默认并允许覆盖** |
| 自动返工 | 最多 3 次同拓扑重设与重优化；每次动作、结果、失败原因写入项目与面板；耗尽后 `needs-redesign` |
| 结果交付 | `project.json`、`design.opt.json`、轮次版本、Markdown 报告、原生`.zmx`及 `【最新版】`醒目文件名与 `_obsolete` 归档 |
| 面板 | 需求与理论、候选与选择、建模与优化、可行性分析、报告与记录、Zemax 手工录入；实时进度、折叠日志、错误保护、复制/下载；**面板内“选择工程文件夹…”直接载入任意有效工程**、已知工程快捷入口、紫色“反射 / 折反工作台”一键入口直达优化轮次 |
| 反射/折反接入 | 独立 `profile:"reflective"`；外部真实求解结果校验/持久化；K 覆盖抛物面、双曲面与椭球面；偶次非球面全系数真实矢高；多格式采样光线与方向箭头；规格对照、轮次、散点、公差硬门、报告、受控 ZMX 归档 |

## 0.7.0 新增：可见光全流程（红外能力保留）

`optics_theory`/面板会把完整位于 **0.38–0.78 µm** 的波段识别为可见光 `band:"VIS"`；8–12 µm 等原有红外路径、材料、公差默认值和示例保持不变。可见光不是只换波长标签，而是走同一套真实追迹、优化、可行性硬门、自动返工、ZMX 与报告链路：

- **三种可见光候选与真实材料**：`singlet-nbk7`（N-BK7 单片弯月）、`doublet-nbk7-nsf11`（N-BK7/N-SF11 空气间隔消色差双片）、`triplet-cooke-nsk16-nf2`（N-SK16/N-F2/N-SK16 经典 Cooke 三片）。材料是 SCHOTT 真实玻璃型号，由 Optiland 内置色散库逐波长计算；推荐规则综合 F/# 与视场，F/4、半视场 5° 推荐 Cooke 三片并给出对应理由。
- **可见光采样与种子**：覆盖 F/d/C 时默认 `F=0.4861 µm`、`d=0.5876 µm`（权重 2）、`C=0.6563 µm`（权重 1），更窄波段在带内等分；经典 Cooke 以公开 50 mm 处方按焦距比例缩放并将中片中心厚设为 2.2 mm，光阑在表面 4。它只是起点，是否达标以真实追迹为准。
- **可见光默认公差预筛（可覆盖）**：半径 ±0.01 mm、中心厚 ±0.02 mm、空气间隔/后截距 ±0.01 mm、等效 Δn_d ±0.0002、偏心 ±0.01 mm、倾斜 ±0.01°；绝对预筛平均 RMS ≤ 像元尺寸（默认 5.5 µm）、Nyquist 最低 MTF ≥ 0.2（Nyquist 默认 90.91 cyc/mm）；相对稳健判据仍为 |ΔEFL| ≤ 1%、RMS 劣化 ≤ 20%、MTF 下降 ≤ 0.05，MC 稳健良率门槛 ≥ 95%。红外继续沿用 ±0.05 mm / ±0.0005 / ±0.05 mm / ±0.05°、MTF ≥ 0.3 的历史默认。
- **可见光报告**：使用“可见光 0.4861–0.6563 µm、SCHOTT 冕牌/火石玻璃、跨波长追迹、二级光谱需额外验证”等实际上下文，不再出现冷反射或 8–12 µm 的模板文字；仍未完成实际镀膜/鬼像/积分球杂光、热漂移、机械装配与样机实测，不能把标称达标等同量产。
- **边界**：只支持完整位于 0.38–0.78 µm 的可见光或 2.5–20 µm 红外；UV、跨可见/红外混合带和 0.78–2.5 µm 近红外/短波红外会明确拒绝，不静默外推玻璃折射率。可见光三条采样波长用于优化位置色差，不等同严格复消色差或完整二级光谱验收。

## 0.6.0 新增：面板内直接选择工程与反射工作台入口

- **手动选择文件夹**：面板顶部提供“选择工程文件夹…”按钮，调用 DSH 原生目录选择器；选中含有效 `project.json` 的任意目录后，桥接校验 profile、slug、标题和 JSON 大小，迁移其中记录的旧路径，直接载入该项目并把结果和操作写入历史。无需再让 Agent 先执行命令打开工程；取消选择不会改变当前项目，错误目录会被拒绝并显示原因。
- **项目入口与持久化**：面板合并显示 DSH 根目录内工程和手动加入的外部工程，以“折射 ◎ / 反射 ◇”快捷按钮一键切换；外部目录记录在 `state.externalProjects`，重启插件后仍保留，缺失目录自动清理，活动项目从磁盘重新载入。
- **反射 / 折反专用按钮**：面板提供醒目的紫色“反射 / 折反工作台 · 看优化过程”入口；点击后若存在反射工程，直接打开最新（或匹配的）反射项目并定位到“优化轮次”，看到每一轮的变量、RMS/MTF 变化、约束/验收结论。没有反射工程时明确提示，不会切走当前工程。
- **安全性边界**：反射入口只选择 `profile:"reflective"` 工程，仍走专用结果视图，不调用旧 Optiland 折射引擎；未知 profile、损坏 JSON、缺失工程或未知 slug 均拒绝。新增后端集成测试与前端状态化渲染测试。

## 0.4.0–0.5.0：反射 / 折反专用工作台

专项任务（例如折反式红外物镜）使用独立的 `profile: "reflective"` 流程，**不改用旧透射 Optiland 引擎硬算**：

```text
专用反射/折反求解脚本在本机计算（真实反射面、遮挡/中心孔、光线、MTF/点列、公差、ZMX）
  └─▶ optics_import_reflective({project}) 或 POST /action {"action":"import-reflective","project":{...}}
           └─▶ 插件校验 schema、逐面验证反射/折射/面型/口径/光线样本
                    └─▶ 保存到配置的 DSH 工程根 / <slug> / project.json
                             └─▶ DSH 专用面板：结果总览 · 布局与结构 · 可行性/公差 · ZMX与报告
```

- **严格接入而不是假计算**：`reflective.schemaVersion=1`；反射面/折射面/空气必须自洽；奇次非球面、Zernike、自由曲面等未支持面型明确拒绝，不降阶冒充。`sampleRays` 是外部脚本提供的二维采样折线，只用于画布局；插件不根据采样线声称完成追迹。
- **0.5.0 完整几何与光线表达**：圆锥面接受有限 `K`（含抛物面 `K=−1` 和双曲面 `K<−1`），按带符号半径计算标准二次曲面矢高；当 `1+K>0` 时有效口径不得超出实定义域，越界直接报错。`evenAsphere` 使用全部已提交偶次项 `A4…`（或无上限的 4 起偶数阶）参与反射面、折射面、镜体填充和面标签矢高，不再只画基础二次面。`points/path/segments` 均可绘制，采样折线带传播方向箭头，仍明确标为外部采样、非插件追迹。
- **0.5.0 课设结果视图**：反射专用面板只显示四页（结果总览、布局与结构、可行性/公差、ZMX与报告）；增加中文“目标—实算—偏差/余量—判定”规格对照、入瞳/半视场/半像高/遮挡比等完整卡、每轮变量/关键指标变化/结论的优化历史、逐视场/波长点列散点图；未提供散点时不补造点。公差仅在实体几何明确通过后展示结论，包含最坏/RSS线性预测、蒙特卡洛统计与失败数、补偿器/重调焦声明；灵敏度按 |ΔRMS| 排序，缺失数据不当成 0 或通过。
- **专用面板**：反射项目不会出现旧 Optiland 连接状态、折射需求表单或优化/公差按钮；同轴布局按真实矢高画反射面弧、中心孔、透镜体及采样光线；离轴/折叠布局明确不画伪同轴图。可行性 `invalid/fail` 或阻塞项显示红色警示；未同步的可行性/指标不显示为通过。
- **旧链路隔离**：反射项目下旧 `build/evaluate/optimize/feasibility` 被桥接拒绝；不同 profile 不会互相覆盖同名项目；`optics_report` 走反射专用报告模板，外部脚本报告仅作为补充附录。
- **受控 ZMX 命名归档**：只接受外部专用脚本提交的正文，至少校验 `VERS/SURF/TYPE`、镜面数量、非球面标记；文件名统一为 **`【最新版】<slug>_第N轮.zmx`**（无轮次 `_基线版`），轮次取 `rounds` 最大轮次、`reflective.round`、导出轮次与已有文件中的最大者。上一份同名导出自动移入 `_obsolete`，不删除旧字节；UTF-16LE BOM 原样写盘。它用于 OpticStudio 打开核对，不是 Zemax 实测或验收；格式检查不等于逐面结构与外部模型等价性验证。
- **完整契约**：[docs/REFLECTIVE-CONTRACT.md](docs/REFLECTIVE-CONTRACT.md)。合成样例：[examples/reflective-demo.json](examples/reflective-demo.json)（标注 DEMO，不是设计交付）。

反射求解需要由实际安装的专用求解器/脚本完成；插件提供接口、校验、持久化、面板、报告与文件归档，**不附带或伪装任何反射求解器，也不为未提交的外部数值背书**。

## 安装

详细步骤、profile 配置和排错见 [docs/INSTALL.md](docs/INSTALL.md)。已验证环境为 Windows + DeepSeek Harness 桌面版 + Python 3.11；核心 Optiland 计算本身不依赖 Windows，但面板以 DSH Web 客户端运行，`.zmx` 文件在 Windows 版 Zemax OpticStudio 中核对。

### 1. 准备 Python 环境

需要 64 位 Python 3.11 或更新版本。建议把虚拟环境建在插件包内，启动器会优先使用它：

```powershell
cd "$env:USERPROFILE\.dsh\plugin-sources\dsh-optics-studio"
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

也可以用环境变量 `DSH_OPTICS_PYTHON` 指向任意已装好 `requirements.txt` 的 Python 可执行文件。

### 2. 安装 Node 运行依赖

插件只有一个运行时 Node 依赖 `@deepseek-ai/schemastery`，由 DSH 的插件链路加载。使用你环境里的 npm/pnpm 安装生产依赖即可：

```powershell
npm install --omit=dev
# 或：pnpm install --prod
```

Node 由 DSH 桌面版随附；启动器会自动寻找 DSH 内置 Node 的运行时，也可用 `DSH_OPTICS_NODE` 指定。

### 3. 装到 DSH profile

把仓库放到 `~/.dsh/plugin-sources/dsh-optics-studio`（或自己的开发目录），在 DSH profile 中链接这个目录并加入 bundle 列表。下面是编写时的桌面 profile 方式；不同 DSH 版本若有自己的本地插件安装入口，以那个入口为准。

`~/.dsh/profiles/desktop/package.json` 的 `dependencies`：

```json
{
  "dsh-optics-studio": "link:C:/Users/<you>/.dsh/plugin-sources/dsh-optics-studio"
}
```

同一文件的 `dsh.profile.bundles` 数组加入 `"dsh-optics-studio"`。

随后在 `~/.dsh/profiles/desktop/cordis.patch.yml` 中覆盖你需要修改的配置（其余字段使用包内默认）：

```yaml
- id: optics-studio
  config:
    enabled: true
    workDir: 'C:/Users/<you>/Documents/Zemax/DSH'   # 可省略；默认即此目录
    opticsDir: ''                                 # OpticStudio 路径；仅界面显示/外部核对用，Optiland 计算不依赖它
    httpPort: 39031
    toolCallTimeoutMs: 600000
```

如果 DSH 没有自动加载包内 [cordis.patch.yml](cordis.patch.yml)，把该文件中的 `insert` 条目按本机实际路径加入 profile 配置即可。修改 profile 后重启 DSH，在左侧应出现 **“光学系统设计”**。新开一个会话时会加载 `optics-studio-design` skill。

> 不需要安装 Zemax 就能使用建模、仿真、优化和公差；打开导出的 `.zmx` 做核对需要本机 OpticStudio。项目不包含或分发任何 Ansys/Zemax 二进制或授权文件。

### 4. 自检

```powershell
node .\scripts\smoke-test.mjs
```

脚本会在临时目录和独立端口启动桥接，加载新的 Optiland 引擎并调用 `connect`，不会触碰已有项目。验证通过后启动 DSH，在面板点“连接计算引擎”。

## 使用示例

直接对 Agent 说：

> 新建项目，做一个非制冷长波红外共轴定焦镜头。工作波段 8–12 µm，EFL 50 mm，F/1，探测器 640×480、像元 17 µm，总长 ≤120 mm，镜片中心厚 ≥2 mm、边缘厚 ≥2.5 mm、空气间隔 ≥0.4 mm。请先整理规格、查成熟设计思路、手算一阶并给我候选和推荐；我选之前不要建模。

后续可以说：

- “采用你推荐的三片式，开始建模。”
- “只调现有半径和间隔，继续优化 5 cycles，不改镜片数、材料和圆锥系数。”
- “运行可行性分析；如果几何不可行，允许你在同一结构内自动重设和重优化，最多 3 次还不行就提醒我。”
- “导出原生 ZMX，我要在 OpticStudio 2024 R1 里核对。”
- “把当前真实结果、公差和未完成项写成报告。”

一个可复现的规格模板见 [examples/request-lwir-50mm-f1.md](examples/request-lwir-50mm-f1.md)。示例仅说明如何描述需求；不附带任何“已通过验收”的镜头处方或实测结果。

可见光可直接给：**“工作波段 0.4861–0.6563 µm（或 0.38–0.78 µm），EFL 50 mm，F/4，半视场 5°，探测器 1024×768、像元 5.5 µm，总长 ≤120 mm；先给候选并等我选择。”** F/4、半视场 5° 的例子推荐 Cooke 三片；也可按实际 F/#、视场比较单片或双片候选。报告里仍会明确“Optiland 数值结果，非 Zemax 实测”，并区分标称、相对稳健良率与绝对预筛结果。

## 在 DSH 面板里看什么

打开左侧 **光学系统设计**：

1. **需求与理论**：原始需求、整理后的规格、波长/视场/入瞳、一阶极限与假设。点“计算理论候选”会清空旧选择与旧测量，避免混用版本。
2. **候选与选择**：每种拓扑的元件数、光焦度分配、成本/能力/主要风险、推荐项；点击选择后才解锁建模。
3. **建模与优化**：每步建模型号与写入参数、结果总览、指标卡片、MTF 曲线、点列 RMS 矩阵、结构示意、与目标/可制造性的差距、可折叠“大白话解读”。
4. **可行性分析**：红/绿实体几何硬门、自动返工 R1–R3 记录、最终是否“需更换设计”、良率、公差直方图、最敏感项、全口径与真实间隙表、未覆盖范围。反射项目此页只整理外部专用脚本数据：硬门通过后才展示公差统计；含最坏/RSS、假设与补偿器声明，缺项明确标未同步。
5. **报告与记录**：最新报告、操作历史、版本与交付文件位置。
6. **Zemax 手工录入**：作为备用/教学页，按中文 OpticStudio 2024 R1 界面逐块照抄；主路径仍是直接打开导出的原生 ZMX。

完整截图式说明见 [docs/USER-GUIDE.zh-CN.md](docs/USER-GUIDE.zh-CN.md)。

## 结果怎样保存

默认工作根目录：`~/Documents/Zemax/DSH/`（Windows：`%USERPROFILE%\Documents\Zemax\DSH\`），可用配置 `workDir` 或 `DSH_OPTICS_WORKDIR` 覆盖。**一个项目直接一个同名子目录**，没有额外 `projects/` 层。

```text
<workDir>/
├─ README.md                         # 项目总索引（由 Agent 维护：名称、指标、状态）
└─ lwir-ir-50mm-f1/
   ├─ project.json                  # 需求、候选、选择、评估、优化、可行性、自动返工
   ├─ design.opt.json               # 当前 Optiland 数值模型（JSON，可继续计算）
   ├─ report.md                     # 带来源、理论、实测、公差、限制的报告
   ├─ versions/round-N.opt.json     # 每轮优化另存版本；自动返工也会新增版本
   ├─ 【最新版】lwir-ir-50mm-f1_第N轮.zmx   # 唯一醒目的最新 Zemax 交换文件
   └─ _obsolete/                    # 旧导出与归档，不覆盖用户手动保存版
```

插件控制状态默认在 `~/.dsh/optics-studio/state/state.json`，可用 `stateDir` 或 `DSH_OPTICS_STATE_DIR` 修改。工程和状态不会写入插件安装目录。`.gitignore` 默认忽略运行产物。

## 能力边界与安全声明

- **不是 Zemax 求解器**：本项目的数值结果是 **Optiland 数值结果**。导出的 `.zmx` 用于 OpticStudio 打开核对，不保证与 Optiland 折射率/材料库/求解设置逐位相同；只有 OpticStudio 自己追迹的数据才能称为 Zemax 结果。
- **反射 / 折反 profile 的边界**：0.5.0 的反射流程仅接入并校验**外部专用求解器**提交的真实结果；插件不把反射系统交给旧透射 Optiland 引擎，不补造 MTF、点列、公差或可行性。0.5.0 实现了同轴二维子午截面内的完整二次曲面/偶次非球面矢高、多格式采样线与方向箭头；离轴/折叠/倾斜偏心真实变换、自由曲面、原生反射 ZMX 生成与逐面结构回读仍不在本版范围。外部 ZMX 经格式与标记检查后归档，但面型等价性、坐标断点、优化变量及 OpticStudio 追迹需由专用脚本和用户核对。样例数据是合成契约样例，绝不能当设计交付。
- **不自动读取 Zemax 手动改动**：你在 OpticStudio 修改并保存 ZMX 后，需要人工/后续扩展把改动对齐回 Optiland。插件之后导出仍以自身数值模型为准。
- **几何硬门**：全口径局部厚度、相邻镜片按曲面矢高的实际最小间隙、过盈位置；存在穿模或厚度不成立时为“不可行，不能制造/装配/交付”，即使像质/良率数字好看也不改变结论。当前只做共轴旋转对称标准面几何检查。
- **公差是预筛不是量产承诺**：红外默认沿用半径/中心厚/空气间隔/后截距 ±0.05 mm、等效折射率 ±0.0005、元件偏心 ±0.05 mm、倾斜 ±0.05°，MTF ≥ 0.3；可见光样机默认更紧（半径 ±0.01 mm、中心厚 ±0.02 mm、间隔 ±0.01 mm、Δn_d ±0.0002、偏心/倾斜 ±0.01 mm），RMS ≤ 像元、MTF ≥ 0.2。对称截断正态、无调焦补偿、抽样 100 次；公差限和门限均为可覆盖的预筛假设，不是供应商能力。应在实际加工方能力、材料批次和验收条件下复核。
- **未包含**：热离焦/无热化、调焦环、冷光阑/冷反射、表面不规则度、局部光圈、粗糙度、批次梯度、镀膜均匀性、胶合/隔圈变形、杂散光、非球面/衍射面、自动机械封装设计。报告中必须标为未完成，不得声称已完成。
- **自动返工**只改变已批准拓扑内的参数并重新优化，最多 3 次；不会自动增删镜片、换材料、拆合胶合、改圆锥系数。未通过时必须提醒用户更换初始结构、材料体系或指标，由用户决定。
- **不内置光学处方库**：不包含专利文本、论文全文、第三方镜头图纸或 Zemax 安装文件；理论资料由会话中的检索记录引用，公开参考仅用于设计思路与来源可查的初始范围。
- **数据流**：计算在本机 Optiland 进程完成；网页搜索由 DSH Agent 的检索工具在用户会话中完成。不要把未公开的设计文件粘贴到公开 Issue。详见 [SECURITY.md](SECURITY.md)。

## 开发与测试

```text
lib/index.js          DSH 插件入口：配置、工具注册、HTTP 控制 API、skill 提示
lib/bridge.mjs        Node 无外部依赖的有状态桥接（stdio MCP + HTTP + 持久化 + 报告）
lib/optics-engine.mjs Python 子进程 JSON-lines 中继，自动找 .venv/DSH Node
lib/optics_server.py  Optiland 引擎：理论输入、建模、评估、优化、公差/自动返工、导出
lib/theory.mjs        规格规范化、近轴分配与候选、评价、报告模板
lib/client.js         DSH Web 面板（无构建步骤的浏览器模块）
lib/reflective.mjs    反射/折反结果校验、专用报告与外部 ZMX 校验/归档
skills/...            折射与折反各自边界的强制流程 skill
docs/REFLECTIVE-CONTRACT.md 反射接入 schema（含 0.5.0 矢高、光线、规格、轮次、点列、公差字段）与工具/面板/ZMX 契约
tests/reflective-*.test.mjs 反射后端与前端契约测试（抛物面/双曲面/非球面真实矢高、segments/箭头、规格/轮次/散点/受控公差、隔离与合成样例）
tests/visible-theory.test.mjs 可见光波段边界、F/d/C 权重、三种 SCHOTT 候选与推荐、Cooke 种子、报告模板和按波段公差默认值回归
scripts/smoke-test.mjs 隔离烟测（Python 引擎 + 桥接）
```

```powershell
node --check .\lib\index.js
node --check .\lib\bridge.mjs
node --check .\lib\reflective.mjs
.\.venv\Scripts\python.exe -m py_compile .\engine\optics_server.py
node --test .\tests\reflective-contract.test.mjs
node .\tests\reflective-ui.test.mjs
node --test .\tests\visible-theory.test.mjs
node .\scripts\smoke-test.mjs
```

提交前不要提交 `.venv`、`node_modules`、`vendor`、用户工程（`.zmx`/`.zos`/`project.json`）或任何授权文件。贡献约定见 [CONTRIBUTING.md](CONTRIBUTING.md)，版本变更见 [CHANGELOG.md](CHANGELOG.md)。

## 许可与致谢

本项目代码以 [MIT License](LICENSE) 发布。第三方工具不随仓库打包：Optiland 由其包管理器安装并遵循其自身许可；DeepSeek Harness 及其 `@deepseek-ai/*` 包遵循各自条款；Ansys Zemax OpticStudio 是 Ansys 的商业软件，用户需自行取得授权。仓库中的 `.zmx` 写出逻辑是本项目的纯文本导出器，不包含 Ansys 代码或二进制。

设计流程、术语和默认验收门限面向工程预研，不替代注册光学工程师/加工方的审查。
