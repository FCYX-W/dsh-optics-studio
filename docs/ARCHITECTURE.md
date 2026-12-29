# Architecture

## 组件

```text
DSH desktop / web client
  ├─ panel bundle  lib/client.js  (window.__ModuleLoader__, plain JS, no build step)
  └─ host plugin   lib/index.js   (config schema, optics_* tools, /api/dsh-optics-studio routes)
         │  HTTP loopback + tool registration
         ▼
   lib/bridge.mjs  ───────────────  durable state/projects (stateDir / workDir)
         ├─ profile=refractive ─▶ lib/optics-engine.mjs ──spawn──▶ engine/optics_server.py (Optiland 0.7)
         │                                                      ├─ theory / build / evaluate / optimize
         │                                                      ├─ solid-geometry gate, tolerance, auto-redesign
         │                                                      └─ native ZMX exporter
         └─ profile=reflective  ─▶ lib/reflective.mjs（导入校验、专用报告、受控 ZMX 归档）
                                    ▲
        外部专用反射求解脚本 ────────┘（真实反射面/光线/MTF/公差由外部算好后提交；旧透射引擎隔离）
```

- **DSH 插件入口** `lib/index.js` 只负责注册工具、注入持久化的 Skill 提示以及启动/连接桥接。配置包括 `workDir`、`stateDir`、`httpPort`、`toolCallTimeoutMs`。默认路径取 `homedir()`，不写死用户名。
- **桥接** `lib/bridge.mjs` 是唯一状态所有者。同样方法可走 DSH 工具、MCP stdio（`--mcp`）或 HTTP `/state`、`/action`；面板每秒 4 次读取状态。状态和每个工程以 JSON 落盘，重载插件或重开 DSH 后仍可恢复。
- **反射/折反 0.5.0 专用链路**：`profile="reflective"` 的项目由 `lib/reflective.mjs` 校验外部结果并持久化，不调用旧 Optiland；`optics_import_reflective` 接受 `requirements`、完整 `rounds`、`measurements.spot.scatter`、增强的 `feasibility` 与 `zmxText`。`schemaVersion=1` 保持兼容，新增字段可选。反射面的 `K=−1` 抛物面、`K<−1` 双曲面、有限定义域、有符号半径以及偶次非球面全部偶数阶项用于前端的真实矢高绘制；`segments` 光线同样绘制并带方向。专用报告由同一契约字段生成，外部原文只作附录。
- **数值引擎** `engine/optics_server.py` 是一个长驻 JSON-lines 进程。每条回复带相同 `id`；运行中另外发 `event=progress` 行，由桥接写入状态/日志，供面板显示建模步骤、优化轮次、蒙特卡洛进度。模型不会在自动返工后偷偷丢失：每次重试都另存 `versions/round-N.opt.json`，当前模型指向最新一轮。
- **0.7.0 波段路由**：`lib/theory.mjs::normalizeSpec` 把完整位于 0.38–0.78 µm 的波段设 `VIS`，选择真实 SCHOTT 玻璃与 `singlet-nbk7` / `doublet-nbk7-nsf11` / `triplet-cooke-nsk16-nf2`；`wavelengths` 在充足波段给 F/d/C `0.4861/0.5876/0.6563 µm`（1/2/1），窄带留在带内等分。可见光候选仅提供折射表面，材料由 Optiland 内置色散库求值；`generateSeed` 使用缩放后的公开 Cooke 50 mm 处方（中片中心厚 2.2 mm、光阑在表面 4），这个种子不是合格结论。已有 2.5–20 µm 红外候选/材料/默认值不改；UV、跨带、0.78–2.5 µm 明确拒绝。
- **可见光仿真与优化**：`evaluateOptics` 逐波长追迹并保留各波长 RMS/跨波长残差；局部优化和自动返工在已批准拓扑内共用真实 Optiland 光线追迹与 EFL、厚度、间隙约束，可见光增加跨波长残差惩罚，不引入非球面或自动换料。`generateReport` 根据 `band` 选择可见光或红外措辞，避免报告残留冷反射/8–12 µm 模板；它仍是 Optiland 数值计算，不是实测或严格复消色差验证。
- **数据契约**：`state.phase` 可为 `idle/draft/theory/chosen/building/built/evaluating/optimizing/evaluated/needs-redesign/error`；`state.project` 保存规格、候选、选择、模型、测量、轮次、可行性、自动返工记录与报告路径。

## 关键设计决定

### 1. 为什么用 Optiland 而不是假称 Zemax

ZOS-API 是否可用受本机授权和交互扩展配置影响；一个没有 Zemax 授权的用户仍然应当能完成真实数值设计。Optiland 0.7 提供顺序追迹、材料色散、FFT MTF、优化与公差扰动所需的真实数值计算。两者不是同一个引擎，因此：

- 插件输出统一称为 **Optiland 数值结果**；
- `.zmx` 是由本项目纯文本导出、给 OpticStudio 打开核对的交换文件；
- 不把 Optiland 的结果称为 Zemax 实测；需要 Zemax 结果时由 OpticStudio 实际追迹；
- 不自动读取 OpticStudio 里后来手工保存的改动。

### 2. 用户选择与自动调参的边界

`theory` 输出多个结构候选，推荐但不选择；`choose` 才写入选择。`build` 按照所选候选建立基线。`optimize` 是局部有界优化：只改变已有面的半径、中心厚度、空气间隔/后截距等连续变量，片数、材料体系、圆锥系数固定。受约束的局部优化同时把全口径厚度/间隙纳入惩罚，并且在初始评估出穿模时拒绝运行并回退。

### 3. 实体几何硬门

相邻镜片在共同口径内逐半径采样，用实际曲面矢高计算最小光轴间隙：

`实际间隙(r) = 顶点空气间隔 + 后一片前表面矢高(r) − 前一片后表面矢高(r)`

若任一有效半径处实际间隙为负或局部厚度不成立，则判定**不可行**。面板在可行性结果顶部用红框和结论显示位置、最大过盈/半径/顶点间隔，并标出“制造可行性=0”。图表旁边仍可能保留假设公差下的数字用于诊断，但红色硬门优先于任何统计良率；报告开头同步给出不可行结论。仅通过几项标称性能不改变硬门。

### 4. 公差与自动返工

在几何硬门基础上，引擎对当前模型执行：

1. 对当前结构可用的扰动逐项求灵敏度（半径、中心厚度、空气间隔/后截距、等效 Δn、X/Y 偏心、绕轴倾斜；项数随口径/曲率/片数变化，可见光 Cooke 约束例为 27 项），记录双向追迹结果；失败数据不当作低灵敏度。
2. 线性 RSS 与最坏情况预测。
3. 蒙特卡洛抽样（默认 100、固定随机种子可见、±3σ 对称截断正态、无调焦补偿），统计稳健良率、绝对规格良率、RMS 点列与最低 Nyquist MTF 的分布/分位数、EFL 范围和 Wilson 95% 区间。
4. 几何制造风险表（全口径/中心厚比、边沿斜率、间隙/口径比、偏心和倾斜风险）。

`optics_feasibility` 默认 `autoRedesign=true, maxRetries=3`，顺序尝试 R1/R2/R3：同一批准拓扑内重设半径/厚度/间隔/后截距 → 重建种子 → 局部优化（另存版本）→ 重新评价 → 重跑硬门和公差。任一次满足当前判据即停止并记 `passed`；三次都不过则 `autoDesign.status='exhausted'`、阶段 `needs-redesign`，面板和报告都提醒用户重新选择初始结构、材料体系或放宽指标。该闭环不会自动增加镜片、换材料或新增非球面。

判据和公差默认值是**预筛假设**，定义在 `skills/optics-studio-design/SKILL.md`、`lib/theory.mjs::toleranceDefaults` 与引擎对应参数中；报告必须带样本量、假设、未覆盖项。稳健良率高不等于标称指标达标，标称达标也不等于可量产。

| 默认档 | RMS / Nyquist MTF 绝对预筛目标 | 半径 / 中心厚 / 间隔·后截距 | Δn_d / 偏心 / 倾斜 |
|---|---|---|---|
| 红外 `infrared-default` | 17 µm（若规格未给像元）/ 0.3 | ±0.05 / ±0.05 / ±0.05 mm | ±0.0005 / ±0.05 mm / ±0.05° |
| 可见光 `visible-prototype-tight` | 像元（默认 5.5 µm）/ 0.2 | ±0.01 / ±0.02 / ±0.01 mm | ±0.0002 / ±0.01 mm / ±0.01° |

两边的相对稳健判据仍是 |ΔEFL|≤1%、RMS 劣化≤20%、MTF 下降≤0.05、MC 稳健良率≥95%、±3σ 对称截断且无调焦。默认值可覆盖但必须随结果记录；可见光是样机预筛假设，不是供应商承诺。

### 5. 持久化和提交单位

- 每轮优化保存 `design.opt.json` 与 `versions/round-N.opt.json`；项目索引 `project.json` 保存历史。
- 可行性结果绑定当前模型版本，重建/重新仿真会清除旧的可行性结果和自动返工记录，避免把旧结果贴到新模型。
- 导出的 ZMX 使用唯一醒目文件名 `【最新版】<slug>_第N轮.zmx`；旧规则文件与旧 `design.zmx` 移入 `_obsolete`。不覆盖用户手动保存版，不移动 `.zos/.ZDA`。
- 面板错误边界只阻止整页白屏，不隐藏模型数据；界面会显示“面板显示遇到问题，数据和模型没有被改动”及异常文本。

## 目录和配置

| 路径 | 内容 |
|---|---|
| `lib/index.js` | DSH 工具注册、配置、skill/system prompt 注入 |
| `lib/bridge.mjs` | 状态机、操作、MCP/HTTP、持久化、报告框架 |
| `lib/optics-engine.mjs` | Python 解析、启动、JSON-lines 中继 |
| `engine/optics_server.py` | 规格/理论、Optiland 逐波长追迹、硬门、公差、自动返工、ZMX 写出（由 `lib/optics-engine.mjs` 启动） |
| `lib/theory.mjs` | 规格标准化、一阶分配/候选、评价与报告章节 |
| `lib/client.js` | 白底 Web 面板、SVG 图表、过程折叠、复制/下载 |
| `lib/reflective.mjs` | 反射/折反导入契约、真实矢高校验、专用报告、受控 ZMX 校验归档 |
| `docs/REFLECTIVE-CONTRACT.md` | 反射/折反 schema、工具、面板与 ZMX 边界 |
| `skills/optics-studio-design/SKILL.md` | Agent 必须遵循的流程和验收口径 |
| `scripts/smoke-test.mjs` | 隔离临时目录 + 端口测试引擎与桥接 |

默认 `workDir = ~/Documents/Zemax/DSH`、`stateDir = ~/.dsh/optics-studio/state`。`ui` 的“连接计算引擎”仅表示 Optiland；顶部标签明确写“Optiland 引擎已连接 / 未连接 Zemax ZOS-API”。

## 兼容性与已知限制

- DSH 的浏览器模块接口、宿主工具注入、profile 配置格式可能随 DSH 版本演进；安装前请以当前 DSH 版本为准。`client.js` 面向已测试的 Web 插件 API，不保证所有 DSH 版本或非桌面环境可用。
- ZMX 写出器面向共轴标准面顺序系统；不包含自由曲面/非球面 Zemax 扩展、非序列、CAD 光机或玻璃替换优化。
- 公差分析只支持已实现的标准面连续参数与偏心/倾斜，不包含温度、调焦、表面不规则度、镀膜、胶合层等。
- 自动返工是数值尝试，不是对实际样机可制造性的保证。
- 反射/折反 profile 只接入外部专用求解结果，不提供反射求解器；同轴二维 UI 对 `off-axis/folded` 明确不绘制伪同轴图。离轴/折叠/倾斜偏心真实变换、自由曲面、ZMX 原生生成与结构回读仍为 P2。

## 验证策略

1. `scripts/smoke-test.mjs`：验证新包状态目录隔离、Python/Optiland 可导入、桥接健康版本、引擎 `ping/connect`。
2. 语法检查：Node `--check` 与 `py_compile`。
3. 真实模型回放（不提交用户数据）：对一个合成 50 mm F/1 LWIR 三片式模型执行 build/evaluate/feasibility，观察穿模模型被硬门拦截、同拓扑三次自动返工、`needs-redesign` 与报告红框。
4. 面板实窗：滚动、空 MTF 占位、错误边界、指标图表、可行性记录、复制确认。
5. 反射 0.5.0：`node --test tests/reflective-contract.test.mjs` 与 `tests/reflective-ui.test.mjs` 覆盖 K=0/−1/−7.111、超域拒绝、反射/折射非球面 A4/A6 真实矢高、segments 与箭头、规格/轮次/散点、hardPass 门控与合成样例标注。
6. 可见光 0.7.0：`node --test tests/visible-theory.test.mjs` 覆盖波段边界、F/d/C 权重、SCHOTT 候选与推荐一致、Cooke 种子、报告去红外模板与几何状态/历史作用域、两档默认公差（7/7）；另有隔离 Optiland 真实工程检视优化/可行性/ZMX/报告（非 Zemax 实测）。安装源完整套件 18/18 通过。
