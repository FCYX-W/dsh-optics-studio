import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { validateReflectiveImport } from '../lib/reflective.mjs'
import { demoProject } from './reflective-test-fixture.mjs'

const SRC = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')

function loadClient() {
  let def
  const hooks = { values: [], i: 0 }
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...(props || {}), children: children.flat(Infinity) } } },
    useRef(init) { return { current: init } },
    useState(init) { const i = hooks.i++; if (!(i in hooks.values)) hooks.values[i] = init; return [hooks.values[i], (v) => { hooks.values[i] = typeof v === 'function' ? v(hooks.values[i]) : v }] },
    useEffect() {}, Component: class {},
  }
  const ctx = { window: { __ModuleLoader__: { load(d) { def = d } } }, require(n) { if (n === 'react') return React; throw Error('unexpected require ' + n) }, console, setTimeout, clearTimeout, Blob, URL, Error, Promise, Date, fetch }
  vm.runInNewContext(SRC, ctx, { filename: 'client.js' })
  return { mod: def.factory(ctx.require), hooks, React }
}
function text(node, out = []) {
  if (node == null || node === false) return out
  if (['string', 'number'].includes(typeof node)) { out.push(String(node)); return out }
  if (Array.isArray(node)) { for (const n of node) text(n, out); return out }
  if (typeof node.type === 'function') return text(node.type(node.props || {}), out)
  if (node.props) { for (const c of node.props.children || []) text(c, out) }
  return out
}
function all(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) all(n, out); return out }
  if (typeof node.type === 'function') { all(node.type(node.props || {}), out); return out }
  out.push(node)
  for (const c of node.props?.children || []) all(c, out)
  return out
}
const fixture = (slug) => validateReflectiveImport(demoProject(slug)).project

test('reflective UI: overview comparison, real scatter, rounds and SVG detail', () => {
  const { mod, hooks } = loadClient()
  const p = fixture('ui-reflective')
  p.reportMarkdown = 'REPORT-UI-MARKER 演示报告'
  p.reflective.zmxPending = true
  const st = { version: '0.6.0', project: p, phase: 'reflective', busy: false, workDir: 'C:/x/DSH', message: '外部反射结果已同步（演示）', logs: [], history: [], lastError: '', connected: false }
  const props = { st, err: '', setErr() {}, report: p.reportMarkdown, setReport() {}, updated: '12:00:00', busy: '', locked: false, refresh() {}, run() {} }
  hooks.values = []; hooks.i = 0
  let view = mod.ReflectiveDashboard(props)
  let t = text(view).join(' ')
  for (const s of ['光学系统设计 · 反射 / 折反专用视图', '布局与结构', '优化轮次', '规格对照', '有效焦距 EFL（示例）', '几何 RMS 点列（示例目标 3.0）', '✗ 未通过', '— 未判定', 'MTF@Nyquist 轴上', '入瞳 / 有效口径', '遮挡比', '100.0000 mm', '3.420 µm', '反射系统数值结果', '点列散点', '外部脚本同步的逐视场 / 波长坐标']) assert.ok(t.includes(s), 'overview missing ' + s)
  assert.ok(!t.includes('Optiland 引擎已连接'))
  assert.ok(!/undefined|NaN/.test(t), 'no undefined/NaN in overview')
  // Structured judgement: pass/fail/unknown are distinct, missing actual is never a pass.
  const rows = mod.buildReflectiveComparison(p), by = Object.fromEntries(rows.map((r) => [r.key, r]))
  assert.equal(by.eflMm.tone, 'pass')
  assert.equal(by.fNumber.tone, 'pass')
  assert.equal(by.rmsSpotUm.tone, 'fail')
  assert.equal(by.mtfOnAxisNyquist.tone, 'pass')
  assert.equal(by.mtfFullFieldNyquist.tone, 'pass')
  assert.equal(by.rmsSpotUm.deviation, '超限 0.4200 µm')
  assert.equal(rows.find((r) => r.label.startsWith('工作波段')).tone, 'unknown')
  assert.equal(by.notImplementedMetric.tone, 'unknown')
  // Real scatter points only: two diagrams, 48 points each, same coordinate range.
  const spot = all(view).find((n) => n.type === 'svg' && n.props?.['aria-label'] === '点列散点图')
  const spotPoints = all(view).filter((n) => n.type === 'circle' && n.props?.['data-role'] === 'spot-point')
  assert.ok(spot, 'scatter SVG must exist')
  assert.equal(all(view).filter((n) => n.type === 'svg' && n.props?.['aria-label'] === '点列散点图').length, 2)
  assert.equal(spotPoints.length, 96)
  // 2D SVG: rays, direction arrows, true sag mirror paths, hole, STO and aspheric body.
  const svg = all(view).find((n) => n.type === 'svg' && n.props?.id === 'reflective-layout-svg')
  assert.ok(svg, '2D layout SVG must exist')
  assert.equal(all(svg).filter((n) => n.type === 'path' && n.props?.['data-role'] === 'mirror').length, 4)
  assert.ok(all(svg).some((n) => n.props?.['data-role'] === 'ray-arrow'), 'direction arrows must exist')
  assert.equal(all(svg).filter((n) => n.type === 'path' && n.props?.['data-role'] === 'ray').length, 3)
  assert.ok(all(svg).some((n) => n.props?.['data-role'] === 'hole'), 'central hole must be drawn')
  const layoutText = text(mod.ReflectiveLayout({ p })).join(' ')
  for (const s of ['STO', '主镜（带中心孔）', '次镜', 'A4=1.200e-8', 'A6=-2.000e-12', '外部脚本光线', '箭头按输入点顺序']) assert.ok(layoutText.includes(s), 'layout missing ' + s)
  // Changing an even-asphere coefficient of the refractor must change the drawn body.
  const asp2 = structuredClone(p)
  asp2.reflective.surfaces[1].asphere[0].coefficient = 2.4e-6
  const a = all(mod.ReflectiveLayout({ p })).find((n) => n.type === 'polygon' && n.props?.['data-role'] === 'lens').props.points
  const b = all(mod.ReflectiveLayout({ p: asp2 })).find((n) => n.type === 'polygon' && n.props?.['data-role'] === 'lens').props.points
  assert.notEqual(a, b, 'aspheric refractor outline must use all even terms, not a spherical shortcut')
  // Mirror curve uses signed sag, and hole line uses sag(inner radius) rather than vertex z.
  const hole = all(svg).find((n) => n.props?.['data-role'] === 'hole')
  const sag = mod.refSag(-160, 11, -0.92, [])
  const xh = 48 + (71 + sag - (-60)) * (920 - 48 - 34) / 140
  assert.ok(Math.abs(Number(hole.props.x1) - xh) < 0.2, 'hole x must include sag, got ' + hole.props.x1 + ' vs ' + xh)
  const aspMirror = structuredClone(p)
  aspMirror.reflective.surfaces[3].asphere = [{ order: 4, coefficient: 1e-7 }, { order: 8, coefficient: -2e-12 }]
  const dm1 = all(svg).filter((n) => n.props?.['data-role'] === 'mirror' && n.props?.['data-surface'] === 3).map((n) => n.props.d)
  const dm2 = all(mod.ReflectiveLayout({ p: aspMirror })).filter((n) => n.props?.['data-role'] === 'mirror' && n.props?.['data-surface'] === 3).map((n) => n.props.d)
  assert.notDeepEqual(dm1, dm2)
  assert.ok(all(mod.ReflectiveLayout({ p: aspMirror })).filter((n) => n.props?.['data-role'] === 'mirror' && n.props?.['data-surface'] === 3).every((n) => n.props['data-asphere'] === 'true'))
  // All three supported ray formats render with arrows.
  const mixed = structuredClone(p); const pts = mixed.reflective.sampleRays[0].points
  mixed.reflective.sampleRays = [
    { label: 'points', points: pts },
    { label: 'path', path: pts.map((q) => [q.zMm, q.yMm]) },
    { label: 'segments', segments: pts.slice(1).map((q, i) => ({ z1Mm: pts[i].zMm, y1Mm: pts[i].yMm, z2Mm: q.zMm, y2Mm: q.yMm })) },
  ]
  const mv = mod.ReflectiveLayout({ p: mixed }), svgM = all(mv).find((n) => n.type === 'svg')
  assert.equal(all(svgM).filter((n) => n.props?.['data-role'] === 'ray').length, 7, '1 points polyline + 1 path polyline + 5 segment paths')
  assert.ok(all(svgM).some((n) => n.props?.['data-format'] === 'path') && all(svgM).some((n) => n.props?.['data-format'] === 'segments'))
  assert.ok(text(mv).join(' ').includes('segments'))
  // Click through tabs using the actual stateful component.
  function clickTab(label) {
    const btn = all(view).find((n) => n.type === 'button' && text(n).join('') === label)
    assert.ok(btn, 'tab missing: ' + label)
    btn.props.onClick(); hooks.i = 0; view = mod.ReflectiveDashboard(props); return text(view).join(' ')
  }
  t = clickTab('布局与结构')
  for (const s of ['反射面与元件处方', '偶次非球面系数', 'A4=1.200e-8', 'STO', '导出当前布局 SVG', '基体厚 12 mm', '安装净空 8 mm']) assert.ok(t.includes(s), 'layout tab missing ' + s)
  t = clickTab('优化轮次')
  for (const s of ['全部历史', '第 1 轮', '第 2 轮', '未收敛', '第 3 轮', '被几何约束否决', '示例变量：中心厚度 +0.10 mm', '4.200 → 3.800']) assert.ok(t.includes(s), 'rounds tab missing ' + s)
  t = clickTab('可行性 / 公差')
  for (const s of ['契约测试示例，不是可行性结论', 'SYNTHETIC FIXTURE / 非实算', '假设：示例公差仅用于界面测试，不是供应商承诺。', '本插件不复算反射追迹/公差']) assert.ok(t.includes(s), 'feasibility demo tab missing ' + s)
  t = clickTab('ZMX 与报告')
  assert.ok(t.includes('原生 ZMX 交付')); assert.ok(t.includes('【最新版】')); assert.ok(t.includes('待导出')); assert.ok(t.includes('REPORT-UI-MARKER 演示报告'))
  assert.ok(all(view).some((n) => n.type === 'button' && text(n).join('') === '下载 report.md'))
})

test('reflective UI: hard geometric gate, ordered tolerance blocks, scoped missing values', () => {
  const { mod } = loadClient()
  const base = fixture('feas-ui')
  const bad = structuredClone(base)
  bad.feasibility = {
    status: 'invalid', verdict: '实体穿模，不可行', physicalValidity: { status: 'invalid', blockingIssues: ['主镜与像面实体干涉 -1.234 mm'], checks: [
      { label: '边厚', status: 'failed', actualMm: -0.2, limitMm: 1.0, operator: '>=', location: 'L1 边缘' },
      { label: '顶点间隔', status: 'pass', actualMm: 12.0, limitMm: 4.0, operator: '>=', marginMm: 8.0, location: 'L2–L3' },
    ] },
    monteCarlo: { summary: { trials: 100, completed: 100, robustYieldPct: 99.9, specYieldPct: 98.8 } },
    sensitivity: [{ label: '不应展示的统计', maxAbsRmsDeltaUm: 9.9 }], limitations: ['未做无热化'],
  }
  const badView = mod.ReflectiveFeasibility({ p: bad }), bt = text(badView).join(' ')
  assert.ok(bt.includes('✖'))
  assert.ok(bt.includes('一票否决'))
  assert.ok(bt.includes('主镜与像面实体干涉 -1.234 mm'))
  assert.ok(bt.includes('公差 / 良率暂不显示为验收结论'))
  assert.ok(!bt.includes('99.9'), 'invalid geometry must not show yield as acceptance')
  assert.ok(!bt.includes('不应展示的统计'), 'invalid geometry must not list tolerance sensitivity as conclusion')
  assert.ok(bt.includes('L1 边缘') && bt.includes('-0.200 mm') && bt.includes('≥ 1.000 mm'))
  assert.ok(bt.includes('✗ 未通过'), 'a failed feasibility check must be shown as fail, not pass')
  const badTexts = all(badView).filter((n) => n.type === 'tr').map((n) => text(n).join(' '))
  assert.ok(badTexts.find((s) => s.includes('边厚')).includes('✗ 未通过'))
  assert.ok(badTexts.find((s) => s.includes('顶点间隔')).includes('✓ 通过'))
  assert.ok(bt.includes('未做无热化'))

  const good = structuredClone(base)
  good.feasibility = {
    status: 'pass', verdict: '实体几何通过，假设公差下可制造性预筛完成', demoOnly: false,
    physicalValidity: { status: 'valid', passed: true, checks: [{ label: '全口径中心/边缘厚度', status: 'pass', actualMm: 2.1, limitMm: 1.8, operator: '>=', marginMm: 0.3, location: 'L1 全口径', detail: '最小边缘厚' }] },
    monteCarlo: { summary: { trials: 100, completed: 100, traceFailures: 2, robustYieldPct: 92.3, specYieldPct: 88.4, rmsUm: { mean: 3.41, p95: 3.9 }, mtf: { p05: 0.47 } } },
    linear: { rmsPredictedWorstUm: 3.9, rmsDegradeWorstUm: 0.5, rmsPredictedRssUm: 3.5, rmsDegradeRssUm: 0.1, mtfPredictedWorst: 0.40, mtfDropWorst: 0.08, mtfPredictedRss: 0.45, mtfDropRss: 0.03 },
    compensation: '后截距重调焦（假设 ±0.2 mm）',
    sensitivity: [
      { label: 'A 小扰动', assumedLimit: '±0.05 mm', maxAbsRmsDeltaUm: 0.1, deltaMtfNyquist: 0.01, deltaEflPct: 0.02 },
      { label: 'B 最大扰动', assumedLimit: '±0.1 mm', maxAbsRmsDeltaUm: 0.9, deltaMtfNyquist: 0.06, deltaEflPct: 0.05 },
      { label: 'C 中等扰动', assumedLimit: '±0.05 deg', maxAbsRmsDeltaUm: 0.4, deltaMtfNyquist: 0.03, deltaEflPct: 0.0 },
    ],
    assumptions: ['所有公差限为界面测试假设，不是供应商承诺。'], limitations: ['不包含热分析/无热化、镀膜、冷反射/杂散光、装配公差。'],
  }
  const goodView = mod.ReflectiveFeasibility({ p: good }), gt = text(goodView).join(' ')
  for (const s of ['✓ 实体几何硬门：通过', '92.3%', '88.4%', '2 /', '3.410 µm', '线性最坏 RMS 预测', '3.900 µm', '线性 RSS RMS 预测', '3.500 µm', '补偿器 / 重调焦声明', '后截距重调焦', '敏感公差项排序', 'B 最大扰动', 'A 小扰动', '公差限为外部脚本假设', '所有公差限为界面测试假设', '不包含热分析/无热化']) assert.ok(gt.includes(s), 'feasible state missing ' + s)
  assert.ok(gt.indexOf('B 最大扰动') < gt.indexOf('C 中等扰动') && gt.indexOf('C 中等扰动') < gt.indexOf('A 小扰动'), 'sensitivity must be sorted by |delta RMS|')
  assert.ok(gt.indexOf('B 最大扰动') < gt.indexOf('A 小扰动'), 'A small perturbation must not be presented before B')
  assert.ok(text(all(goodView).find((n) => n.type === 'tr' && text(n).join(' ').includes('全口径中心'))).join(' ').includes('✓ 通过'))

  const pending = structuredClone(base); pending.feasibility = { status: 'unknown', verdict: '尚未明确', physicalValidity: {}, assumptions: [] }
  const pt = text(mod.ReflectiveFeasibility({ p: pending })).join(' ')
  assert.ok(pt.includes('未声明通过') || pt.includes('尚未明确'))
  assert.ok(!pt.includes('稳健良率'))
  assert.ok(!pt.includes('敏感公差项排序'))
  assert.ok(pt.includes('未同步公差假设明细') && pt.includes('未同步未覆盖项声明：热分析/无热化'))
  const nodeFeas = structuredClone(base); nodeFeas.feasibility = null
  assert.ok(text(mod.ReflectiveFeasibility({ p: nodeFeas })).join(' ').includes('未计算不等于通过'))
})

test('reflective UI: unsupported layouts stay explicit and failed evidence stays honest', () => {
  const { mod } = loadClient()
  const p = fixture('ui-edge')
  const off = structuredClone(p); off.reflective.layoutMode = 'off-axis'
  const offView = mod.ReflectiveLayout({ p: off })
  assert.ok(text(offView).join(' ').includes('只支持同轴结构'))
  assert.equal(all(offView).some((n) => n.type === 'svg'), false)
  const invalidSag = structuredClone(p); invalidSag.reflective.surfaces[3].radiusMm = -10
  // Even if a malformed payload bypasses validation, the renderer must refuse to draw a non-finite root.
  const noDraw = mod.ReflectiveLayout({ p: invalidSag })
  assert.equal(all(noDraw).some((n) => n.type === 'svg'), false)
  assert.ok(text(noDraw).join(' ').includes('几何定义域错误'))
  const empty = structuredClone(p); empty.measurements = null
  assert.ok(text(mod.ReflectiveResults({ p: empty })).join(' ').includes('尚未同步真实数值结果'))
  const noScatter = structuredClone(p); delete noScatter.measurements.spot.scatter
  assert.ok(text(mod.ReflectiveResults({ p: noScatter })).join(' ').includes('未提供 points 散点'))
  const noRounds = structuredClone(p); noRounds.rounds = []
  assert.ok(text(mod.ReflectiveRounds({ p: noRounds })).join(' ').includes('未提供轮次不等于一轮通过'))
})
