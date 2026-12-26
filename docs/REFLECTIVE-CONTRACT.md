# 反射 / 折反光学结果接入契约（schemaVersion 1）

本契约用于把**专用反射光学求解脚本**的真实结果接入 `dsh-optics-studio`。插件本身不计算反射系统：它负责严格校验、持久化、专用界面、报告编排和 ZMX 归档；不会把反射结构交给旧 Optiland 透射镜头引擎，也不会用语言模型补造光线、指标或公差。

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
- `conic`：圆锥系数；必须 `> -1`。
- `asphere`：数组；`evenAsphere` 必须非空。元素可为 `{order, coefficient}`（order 为 ≥4 偶数）或纯数字。
- `thicknessMm`：非物面的顶点到下一面间隔必须有限；像/物面可省略或非负。
- `aperture`：非物/像面必须有真实 `outerDiameterMm` 或 `semiDiameterMm` > 0；`innerDiameterMm` 为中心孔内径（≥0 且小于外径）。也兼容表面级 `outerDiameterMm/semiDiameterMm/centralHoleMm`。无口径数据拒绝。
- `decenterMm` / `tiltDeg`：有限数字或二元有限数组，由外部脚本使用；旧透射引擎不解释这些字段。
- `role`：自由标签（如 `primary` / `secondary`）。

`reflective.elements[]`：`kind` 非空；`label/id`、`material`、`substrateThicknessMm`、`mountClearanceMm` 可带；`surfaces` 若给出必须是存在的表面 index 数组。`kind:"lens"` 且前两个 `surfaces` 指向一对折射面时，布局图会填充两者间的透镜截面。

### 2.2 光线采样 `reflective.sampleRays[]`

至少提供 `points`、`path` 或 `segments` 之一，不允许空对象：

- `points`: `[{zMm,yMm,surfaceIndex?}, ...]`，≥2 点；有限数字；`surfaceIndex` 必须存在。图按 `yMm` 画子午截面折线。
- `path`: `[[zMm,yMm], ...]`，≥2 点。
- `segments`: `[{z1Mm,y1Mm,z2Mm,y2Mm}, ...]`。
- 最多 500 条。它们只是**外部脚本的采样/检视数据**；前端只绘制，不据此声称完成光线追迹或验证像质。

### 2.3 数值结果 `measurements`

全部字段可省略；提供时建议带 `engine`，并且所有数字必须是有限 `number`（拒绝 `NaN/Infinity`）：

- `firstOrder`: `eflMm`, `realFNum` / `paraxialFNum`, `totalLengthMm`, `bflMm`。
- `rmsSpotUm` 或 `rmsSpotRadiusUm`：外部汇总。
- `mtf`: `{ series:[{label?, x:[], y:[], atNyquist?, ...}], nyquistCyclesMm? }`；每条至少 2 个等长有限数组。插件只画曲线，不重采样/补点。
- `spot.rows[]`：可带 `label`, `rmsSpotUm` 或 `rmsspot`, `field`, `wavelength`；前端只做卡片汇总。
- `notes`：来源说明。
- `engine.isZemaxMeasured`: 仅脚本明确声明为 `true` 时显示“脚本声明为 Zemax 实测”，插件不复核该声明；默认按外部脚本结果呈现。

### 2.4 可行性 / 公差 `feasibility`

这是**外部专用反射求解器**的可制造性与公差结果，不是旧 Optiland 镜片引擎补算的。插件不自动计算反射镜的局部厚度、遮拦/装调/热变形或公差良率；未同步就显示未同步。

建议字段：`status`, `verdict`, `physicalValidity:{status, blockingIssues[], checks[]}`, `assumptions[]`, `limitations[]`, `monteCarlo.summary{trials, completed, robustYieldPct, specYieldPct, traceFailures}`, `sensitivity[]`。前端非空原样整理；`invalid/fail/needs-redesign` 或阻塞项会红色警示。未知/缺省状态不会显示成绿色通过。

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

- **结果总览**：类型、布局、数据来源、数值卡、外部 MTF、结构预览。
- **布局与结构**：同轴 2D 截面（真实矢高画反射面/中心孔/折射体/采样光线）、表面表、元件/材料/装调信息；`off-axis/folded` 明确不画伪同轴图。
- **可行性 / 公差**：外部已同步结论、阻塞项、检查项、公差统计/假设/限制；无数据不通过。
- **ZMX 与报告**：导出/刷新最新版 ZMX、反射专用报告预览与下载。

## 5. 测试

```powershell
node --test tests/reflective-contract.test.mjs   # 在支持子进程的终端；临时 work/state，不碰真实工程
node tests/reflective-ui.test.mjs               # 单进程 VM 假 React，渲染前端契约
```

测试样例在 `examples/reflective-demo.json` 与 `tests/reflective-test-fixture.mjs`，明确标注 **SYNTHETIC CONTRACT FIXTURE / 非真实设计数据**，不能当光学交付。
