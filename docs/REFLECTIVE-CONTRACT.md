# 反射 / 折反光学结果接入契约（schemaVersion 1，插件 v0.5.0）

本契约用于把**专用反射光学求解脚本**的真实结果接入 `dsh-optics-studio`。插件本身不计算反射系统：它负责严格校验、持久化、专用界面、报告编排和 ZMX 归档；不会把反射结构交给旧 Optiland 透射镜头引擎，也不会用语言模型补造光线、指标或公差。v0.5.0 增补了完整的圆锥/偶次非球面矢高、多格式采样线与方向、规格对照、轮次历史、点列散点及硬门控制的外部公差展示；`schemaVersion` 仍为 `1`，新增字段均为可选或增强字段，旧导入对象不被拒绝。

## 1. 两个独立的 profile

- 折射流程：`profile` 缺省或为 `refractive`，继续使用 `optics_theory / choose / build / evaluate / optimize / feasibility`，由 Optiland 0.7 计算。
- 反射流程：`profile = "reflective"`，由 `optics_import_reflective` 导入。项目处于反射 profile 时，上述旧接口会被桥接拒绝（HTTP 500；MCP 返回 `ERROR`），必须由专用反射脚本重算并再次导入。
- 不同 profile 不混用报告模板：反射项目调用 `optics_report` 时走反射专用报告，外部脚本原文只作为附录，不替换 HTML/代码或引入旧 Optiland 结论。

同步时已有非反射项目的 `slug` **不会被覆盖**；应换一个 ASCII slug。

## 2. `optics_import_reflective` 输入

工具参数为 `{ "project": { ... } }`；HTTP 可直接 `POST /action`，body 为 `{ "action":"import-reflective", "project": {...} }`。

| 字段 | 必填 | 说明 |
|---|---|---|
| `slug` | 是 | `^[a-z0-9][a-z0-9-]{1,47}$`，不含路径分隔符 |
| `title` | 是 | 报告与面板标题 |
| `profile` | 是 | `"reflective"` |
| `subtype` | 是 | `all-reflective` / `catadioptric` / `folded-refractive` |
| `reflective.schemaVersion` | 是 | 必须为 `1` |
| `reflective.layoutMode` | 建议 | `coaxial` / `off-axis` / `folded`，缺省 `coaxial` |
| `reflective.surfaces` | 是 | 至少两个面，见下表 |
| `reflective.elements` | 否 | 透镜、反射镜、挡光筒、装调净空等，见下 |
| `reflective.sampleRays` | 否 | 外部求解脚本给出的光线折线，用来画布局；不能用空对象代替真实光线 |
| `reflective.engine` 或 `measurements.engine` | 建议 | 计算来源、版本和 `isZemaxMeasured`；有数值时必须能说明来源 |
| `spec` | 否 | 需求/规格字典，前端按中文键展示 |
| `requirements` | 否 | 结构化“目标—实算—判定”需求数组或对象映射，见 2.5；不提供时只显示原始 `spec`，不推断达标 |
| `rounds` | 否 | 外部求解器的完整优化轮次记录，见 2.6；面板与报告全部展示，不只挑最好一轮 |
| `measurements` | 否 | 外部数值性能，见下 |
| `feasibility` | 否 | 外部专用求解器的制造可行性/公差结果，见下 |
| `zmxText` | 否 | 外部脚本生成的 ZMX 正文；也可导入后用 `optics_export_zmx` 的 `zmxText` 提交 |
| `reportMarkdown` | 否 | 外部报告补充正文；反射专用报告把它放附录，不替换模板 |

### 2.1 表面 `reflective.surfaces[]`

- `index`：非负整数，唯一；建议按 0、1、2… 排列。
- `label` / `comment`：中文/英文标签，≤200 字。
- `kind`：`object / reflector / refractor / aperture / stop / coordinate-break / image`。
- `surfaceType`：`plane / sphere / conic / evenAsphere`。其它面型（奇次非球面、Zernike、自由曲面等）明确拒绝，不降阶冒充。
- `isReflective`：反射面必须 `true`；折射面必须 `false`；物/像面不能反射。
- `material`：折射面必须给出；反射面默认 `MIRROR`，不得把反射面写成 `AIR`；空气可由省略/空值表示。
- `zMm`：顶点轴向位置（mm），前端同轴布局图需要；缺 z 不画猜的图，但可显示表格。
- `radiusMm`：`plane` 必须 `/0/缺省`；`sphere/conic/evenAsphere` 必须非零有限。符号按求解器约定（本插件不根据 R 反算光路）。
- `conic`：任意有限圆锥系数；抛物面 `−1`、双曲面 `<−1`、椭球/球等 `>−1` 均允许。曲面矢高采用带符号半径约定：平面 `R/0`，曲率 `c=1/R`，`z(r)=c r²/[1+sqrt(1−(1+K)c²r²)]`。`1+K>0` 时最大有效径向半径 `|R|/sqrt(1+K)`，口径边缘不得越界；越界或根号内为负直接报错，不能静默跳点；`K≤−1` 无有限实定义域上限。不允许把负半径取绝对值来改凹凸。
- `asphere`：数组；`evenAsphere` 必须非空，其他面型不得携带高水平项（防止静默忽略）。元素可为 `{order, coefficient}`（`coefficient/coef/value`，`order` 为 ≥4 的偶数，无固定上限）或纯数字（按 Optiland 约定纯数字第 i 项对应 `A4,A6,A8,…` 即 `order=4+2i`）；重复阶次或非有限系数拒绝。插件用**全部**偶次项计算真实矢高：`z(r)=conicBase(r)+Σ A_order·r^order`；单位与输入一致（`r` 与系数按 mm 制约定，系数通常为 mm^(1−order)）。此矢高用于反射面、折射面轮廓、镜体填充、口径/中心孔、标签以及报告/处方显示。
- `thicknessMm`：非物面的顶点到下一面间隔必须有限；像/物面可省略或非负。
- `aperture`：非物/像面必须有真实 `outerDiameterMm` 或 `semiDiameterMm` > 0；`innerDiameterMm` 为中心孔内径（≥0 且小于外径）。也兼容表面级 `outerDiameterMm/semiDiameterMm/centralHoleMm`。无口径数据拒绝。
- `decenterMm` / `tiltDeg`：有限数字或二元有限数组，由外部脚本使用；旧透射引擎不解释这些字段。
- `role`：自由标签（如 `primary` / `secondary`）。

`reflective.elements[]`：`kind` 非空；`label/id`、`material`、`substrateThicknessMm`、`mountClearanceMm` 可带；`surfaces` 若给出必须是存在的表面 index 数组。`kind:"lens"` 且前两个 `surfaces` 指向一对折射面时，布局图会填充两者间的透镜截面。

### 2.2 光线采样 `reflective.sampleRays[]`

至少提供 `points`、`path` 或 `segments` 之一，不允许空对象：

- `points`: `[{zMm,yMm,surfaceIndex?}, ...]`，≥2 点；有限数字；`surfaceIndex` 必须存在。图按 `yMm` 画子午截面折线。
- `path`: `[[zMm,yMm], ...]`，≥2 点。
- `segments`: `[{z1Mm,y1Mm,z2Mm,y2Mm}, ...]`（每条至少 1 段，段端点均为有限数）。`segments` 与其他两种格式同样进入布局图，不再因格式不同而消失。
- 最多 500 条。v0.5.0 布局在同轴横截面内为每段加入传播方向箭头（同轴且可判定的前后关系），以可辨镜面→后组→像面的顺序；它们只是**外部脚本的采样/检视数据**，插件只绘制并在图例/报告注明“光线由外部脚本提供，插件未追迹”，不据此声称完成光线追迹、验证像质或给出优化依据。

### 2.3 数值结果 `measurements`

全部字段可省略；提供时建议带 `engine`，并且所有数字必须是有限 `number`（拒绝 `NaN/Infinity`）：

- `firstOrder`: `eflMm`, `realFNum` / `paraxialFNum`, `totalLengthMm`, `bflMm`。
- `firstOrder` 及 `measurements` 的兼容 0.5.0 扩展：`entrancePupilDiameterMm`（或 `measurements.entrancePupilDiameterMm` / `effectiveApertureMm`）、`halfFieldDeg`（`maxFieldDeg`）、`halfImageHeightMm`（`imageHeightMm`）、`obscurationRatio`（也可在 `measurements.obscurationRatio` 或 `topology.obscurationRatio`）。缺项显示未同步，不从前值继承。
- `rmsSpotUm` 或 `rmsSpotRadiusUm`：外部汇总。
- `mtf`: `{ series:[{label?, x:[], y:[], atNyquist?, ...}], nyquistCyclesMm? }`；每条至少 2 个等长有限数组。插件只画曲线，不重采样/补点。
- `spot.rows[]`：可带 `label`, `rmsSpotUm` 或 `rmsspot`, `field`, `wavelength`；显示 RMS 汇总表。
- `spot.scatter[]`（0.5.0 可选）：`[{label?, fieldDeg, wavelengthUm, rmsUm?, points:[{xUm,yUm}...]}]`。最多 200 幅；每幅 `fieldDeg` 与 `wavelengthUm` 必须是有限数；`points` 至少 1 点、最多 20000 点，每点必须有有限 `xUm`（或兼容 `x`）与 `yUm`（或 `y`）或二元素数组。前端只显示真实外部点，并用带 `µm` 单位的等比例坐标轴、视场/波长/RMS 和缩放说明；某幅没有散点时校验会明确报错，不生成假散点；只有 RMS 表时照常显示但不画散点。
- `notes`：来源说明。
- `engine.isZemaxMeasured`: 仅脚本明确声明为 `true` 时显示“脚本声明为 Zemax 实测”，插件不复核该声明；默认按外部脚本结果呈现。

### 2.4 可行性 / 公差 `feasibility`

这是**外部专用反射求解器**的可制造性与公差结果，不是旧 Optiland 镜片引擎补算的。插件不自动计算反射镜的局部厚度、遮拦/装调/热变形或公差良率；未同步就显示未同步。

建议字段：`status`, `verdict`, `demoOnly?`, `physicalValidity:{status, blockingIssues[], checks[], checks[].actualMm?, measuredMm?, valueMm?, actual?, value?, limitMm?, thresholdMm?, limit?, threshold?, label?, name?, id?, location?, region?, face?, detail?, note?}`, `assumptions[]`, `limitations[]`（也兼容 `notCovered/notIncluded`）, `compensation`（或 `refocus/compensators/compensator`；字符串或对象，未声明时显示“未声明（不假设已计入）”），`linear:{rmsPredictedWorstUm?, rmsPredictedRssUm?, mtfPredictedWorst?, mtfPredictedRss?, rmsDegradeWorstUm?, rmsDegradeRssUm?, rmsPredictedWorstUm, rmsPredictedRssUm, ...}`, `monteCarlo.summary{trials, completed, robustYieldPct, specYieldPct, traceFailures}`, `sensitivity[]`。

`sensitivity[]` 每项可由外部提供 `label|name|item`, `assumedLimit` 或 `limit/unit`, `maxAbsRmsDeltaUm|maxAbsRmsUm|deltaRmsUm|rmsDeltaUm|maxAbsRmsDelta`, `deltaMtfNyquist|mtfDropNyquist|mtfDeltaNyquist`, `deltaEflPct|eflDeltaPct|deltaEfl`, `traceFailed?` 等；前端与报告按 |ΔRMS| 降序显示前 10 项并保留总计，不把追迹失败当低灵敏度。

**硬门展示顺序（0.5.0）**：`physicalValidity.status` 必须明确为通过（`pass/ok/valid`，且无 `blockingIssues`、`status` 不为 invalid/fail/needs-redesign/demo-only）才进入公差统计结论；只有几何门通过且非示意样例时，才展示最坏/RSS、MC 良率、敏感项、补偿器与假设。未通过/未声明/缺失时红色警示并隐藏或明确隔离公差结论，绝不显示成通过；前端只整理外部结果，不重算。无论其他项是否绿色，“热分析/无热化/镀膜/冷反射/装配公差/样机试制”未同步时仍必须明确标未完成或未覆盖。

### 2.5 规格、目标与判定 `requirements`

- 数组形式：每项 `{id?, key?, name?, label?, target?, actual?, unit?, operator?, tolerancePct?, toleranceAbs?, note?}`，`id` 不能重复（缺少 id 可用 key/name）；也兼容以 id 为键的对象映射。
- 报告/面板优先展示有 `key`/`target`/`operator` 的结构化行；`operator` 兼容 `<=`, `<`, `>=`, `>`, `==`, `withinPct`, `withinAbs`, `match` 等（由前端/报告实现支持集合）。实际值从当前 `measurements` 映射；`target` 为数值且提供 `key` 时用于实算对照；字符串目标无结构化实算时显示未判定。未提供目标规则、未提供实算指标、缺字段时一律“未判定/未提供”，不能沿用上一次结果或判通过。
- 推荐直接喂给前端的中文行：EFL/F#/入瞳/视场/像高/总长/遮挡比/RMS/MTF@Nyquist（轴上/全视场等），也兼容用户自带中文名称。仅提供 `spec` 时仍显示原始规格键值并声明不推断达标。

### 2.6 优化轮次 `rounds[]`

数组（旧项目缺失则报告“未同步”，不等于通过）。每项首选字段：`n` 或 `round`（正整数编号）；`status/verdict` 或 `passed/failed` 布尔；`converged?:false`（未收敛）；`constraintRejected?:true`（被几何/制造约束否决，显示为“被几何约束否决”）；`variableSummary`（字符串或对象）或 `variables/adjustments/changes/summary`；`before/after` 或 `rmsBeforeUm/rmsAfterUm`、`mtfBefore/mtfAfter`、`before/after.rmsSpotUm`、`before/after.mtfOnAxisNyquist` 等；`conclusion/decision/note`。`rounds` 中每轮均显示，包括未收敛、未达标、被约束否决的轮次，不能只保留最佳轮。最大轮次用于 `【最新版】…第N轮.zmx` 命名（结合 `reflective.round` 与导出轮次）。

## 3. ZMX 交付

`optics_export_zmx` / `POST /action {"action":"export-zmx", "zmxText":"..."}` 对反射项目只接受专用脚本正文：

1. 文本非空、含 `VERS/SURF/TYPE`；长度 ≤1.5 MB。
2. `GLAS MIRROR` 数量不得少于结构中 `isReflective/reflector` 面数，否则拒绝（防止退化成透射结构）。
3. 含 `evenAsphere` 时正文必须出现 `EVENASPH`，否则拒绝。
4. 校验成功后才创建目录/写盘；正文以 **UTF-16LE + BOM** 原样保存，保留 CRLF/LF，不重新排版。
5. 项目根目录仅保留一份 `【最新版】<slug>_第<round>轮.zmx`（无轮次为 `_基线版`）；上一份同名规则的文件移入 `_obsolete`，不删除。
6. 同时把正文保存为项目内 `.reflective-zmx-source.txt`，重启后无需重新提交即可导出。
7. 路径固定使用当前项目的直接子目录；不把 slug 当路径片段，不写任意位置。

**边界：** 这个文件是反射脚本的产物，插件仅做上述一致性和归档检查；不是 OpticStudio 实测/验收，不代表所有面型、坐标断点和优化变量已等价。OpticStudio 中的真实追迹能力以对应版本为准。

## 4. 界面

反射项目打开后是**专用视图**，不出现旧折射流程的需求表单、Optiland 建模/优化/公差按钮或“Optiland 引擎已连接”状态。标签：

- **结果总览**：类型/布局/来源、数值卡（EFL、F/#、总长、BFL、RMS、MTF@Nyquist 最低值）、**规格对照表**（目标/当前外部实算/偏差或余量/判定；未知显示未判定）、完整一阶关键结果卡（入瞳/有效口径、半视场、半像高、遮挡比定义）、外部 MTF 曲线与图例、优化轮次与变量历史、点列 RMS 表、可选逐视场/波长散点图。`measurements` 缺失时显示未包含。
- **布局与结构**：同轴 2D 子午截面：按**有符号 R、K、全部偶次非球面项**的真实矢高画反射面弧、中心孔/内径断弧、透镜体前后表面与填充、非球面面标签；`points/path/segments` 外部采样折线与方向箭头；图例/说明标明示意、非插件追迹/非 CAD。表面处方表含全部非球面系数、面型、圆锥、口径/中心孔、材料、坐标；`off-axis/folded` 明确不画伪同轴图，后续真实变换为 P2。
- **可行性 / 公差**：外部已同步硬门结论（通过/不通过/未同步/合成示例）、阻塞项、逐项实测/限值/位置；只有硬门明确通过才展示最坏/RSS、MC 统计/失败数、补偿声明、敏感项与假设；不通过或未同步时明确警示，不能把示例当结论，不隐藏未覆盖项。
- **ZMX 与报告**：导出/刷新最新版 ZMX、反射专用报告预览与下载。

## 5. 测试

```powershell
node --test tests/reflective-contract.test.mjs   # 在支持子进程的终端；临时 work/state，不碰真实工程；覆盖 K=0/−1/−7.111、双曲面超域、完整非球面、rounds/requirements 等
node --test tests/reflective-ui.test.mjs         # 单进程 VM 假 React，渲染反射专用前端契约（真实矢高、segments方向、规格/轮次/散点/受控公差）
```

测试样例在 `examples/reflective-demo.json` 与 `tests/reflective-test-fixture.mjs`，已升级为 v0.5.0 完整字段，明确标注 **SYNTHETIC CONTRACT FIXTURE / 非真实设计数据**，不能当光学交付。
