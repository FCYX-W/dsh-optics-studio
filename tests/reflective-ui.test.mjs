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
  const hooks = { values: [] }
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...(props || {}), children: children.flat(Infinity) } } },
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
test('reflective UI: dedicated dashboard, drawn mirror curves, tabs, fail-closed fallback', () => {
  const { mod, hooks } = loadClient()
  const { project: p } = validateReflectiveImport(demoProject('ui-reflective'))
  p.reportMarkdown = 'REPORT-UI-MARKER 演示报告'
  p.reflective.zmxPending = true
  const st = { version: '0.4.0', project: p, phase: 'reflective', busy: false, workDir: 'C:/x/DSH', message: '外部反射结果已同步（演示）', logs: [], history: [], lastError: '', connected: false }
  const props = { st, err: '', setErr() {}, report: p.reportMarkdown, setReport() {}, updated: '12:00:00', busy: '', locked: false, refresh() {}, run() {} }
  hooks.values = []; hooks.i = 0
  let view = mod.ReflectiveDashboard(props)
  let t = text(view).join(' ')
  for (const s of ['反射 / 折反专用视图', '折反式', '同轴', '反射系统数值结果', 'SYNTHETIC', '契约测试示例 · 不是实算', '不代表 Optiland 折射引擎或 Zemax 实测', '100.0000 mm', 'F/2', '3.420 µm', '外部脚本提供的光线采样点，共 3 条', '主镜（带中心孔）', '次镜', '2D 布局预览']) assert.ok(t.includes(s), 'overview missing ' + s)
  assert.ok(!t.includes('Optiland 引擎已连接'), 'legacy engine pill must not appear')
  assert.ok(!/undefined|NaN/.test(t), 'no undefined/NaN in overview')
  const svg = all(view).find((n) => n.type === 'svg' && n.props?.role === 'img')
  assert.ok(svg, '2D layout SVG must exist')
  const strokePaths = all(svg).filter((n) => n.type === 'path' && n.props.stroke === '#b45309')
  assert.ok(strokePaths.length >= 4, 'expected actual sag curves for both sides of primary and secondary mirrors')
  const rays = all(svg).filter((n) => n.type === 'path' && n.props.opacity === 0.86)
  assert.equal(rays.length, 3)
  assert.ok(all(svg).some((n) => n.type === 'polygon'), 'refractor corrector body should be drawn')
  function clickTab(label) {
    const btn = all(view).find((n) => n.type === 'button' && text(n).join('') === label)
    assert.ok(btn, 'tab missing: ' + label)
    btn.props.onClick()
    hooks.i = 0
    view = mod.ReflectiveDashboard(props)
    return text(view).join(' ')
  }
  t = clickTab('布局与结构')
  for (const s of ['反射面与元件处方', 'evenAsphere', '中心孔', '矫正镜前表面', '本插件未追迹', '基体厚 12 mm', '安装净空 8 mm']) assert.ok(t.includes(s), 'layout tab missing ' + s)
  t = clickTab('可行性 / 公差')
  for (const s of ['可行性结论（外部反射脚本同步）', 'SYNTHETIC FIXTURE / 非实算', '不是本插件重新追迹或公差复算', '未同步蒙特卡洛良率数字']) assert.ok(t.includes(s), 'feasibility demo tab missing ' + s)
  t = clickTab('ZMX 与报告')
  assert.ok(t.includes('原生 ZMX 交付')); assert.ok(t.includes('【最新版】'))
  assert.ok(t.includes('待导出')); assert.ok(t.includes('外部反射求解脚本提供'))
  assert.ok(t.includes('REPORT-UI-MARKER 演示报告')); assert.ok(t.includes('反射/折反专用'))
  assert.ok(all(view).some((n) => n.type === 'button' && text(n).join('') === '下载 report.md'))
  // Contract: invalid physical result must show its blocking issue, never a green pass.
  const bad = structuredClone(p)
  bad.feasibility = { status: 'invalid', verdict: '实体穿模，不可行', physicalValidity: { status: 'invalid', blockingIssues: ['主镜与像面实体干涉 -1.234 mm'] }, limitations: ['未做无热化'] }
  const badText = text(mod.ReflectiveFeasibility({ p: bad })).join(' ')
  assert.ok(badText.includes('✖')); assert.ok(badText.includes('主镜与像面实体干涉 -1.234 mm')); assert.ok(badText.includes('未做无热化'))
  // Contract: asymmetric layouts are deliberately not guessed from a coaxial drawing.
  const off = structuredClone(p); off.reflective.layoutMode = 'off-axis'
  const offView = mod.ReflectiveLayout({ p: off })
  assert.ok(text(offView).join(' ').includes('仅支持同轴结构'))
  assert.equal(all(offView).some((n) => n.type === 'svg'), false)
  // Contract: no measurements / no results are not rendered as success.
  const empty = structuredClone(p); empty.measurements = null
  assert.ok(text(mod.ReflectiveResults({ p: empty })).join(' ').includes('尚未同步真实数值结果'))
  assert.ok(text(mod.ReflectiveFeasibility({ p: { ...empty, feasibility: null } })).join(' ').includes('未计算不等于通过'))
})
