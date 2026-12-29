import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { validateReflectiveImport } from '../lib/reflective.mjs'
import { demoProject } from './reflective-test-fixture.mjs'

const SRC = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
const API = '/api/dsh-optics-studio'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); await sleep(15) }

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

function mount(initialState, actionHandler) {
  let current = initialState
  const calls = [], timers = []
  const fetch = async (url, opts) => {
    if (url === API + '/state') return { json: async () => current }
    if (url === API + '/action') {
      const body = JSON.parse(opts.body); calls.push(body)
      const result = actionHandler(body, current)
      if (result && result.state) current = result.state
      return { json: async () => result }
    }
    throw new Error('unexpected fetch ' + url)
  }
  let def
  const hooks = { values: [], effectDeps: {}, i: 0, dirty: false }
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...(props || {}), children: children.flat(Infinity) } } },
    useRef(init) { return { current: init } },
    useState(init) {
      const i = hooks.i++
      if (!(i in hooks.values)) hooks.values[i] = typeof init === 'function' ? init() : init
      return [hooks.values[i], (v) => { const value = typeof v === 'function' ? v(hooks.values[i]) : v; if (value !== hooks.values[i]) { hooks.values[i] = value; hooks.dirty = true } }]
    },
    useEffect(fn, deps) {
      const i = hooks.i++
      const key = JSON.stringify(deps || [])
      if (!(i in hooks.effectDeps)) { hooks.effectDeps[i] = key; fn() }
    },
    Component: class {},
  }
  const ctx = {
    window: { __ModuleLoader__: { load(d) { def = d } } },
    require(n) { if (n === 'react') return React; throw Error('unexpected require ' + n) },
    console, setTimeout, clearTimeout, Blob, URL, Error, Promise, Date, fetch,
    setInterval(fn, ms) { timers.push({ fn, ms }); return timers.length },
    clearInterval() {},
  }
  vm.runInNewContext(SRC, ctx, { filename: 'client.js' })
  const mod = def.factory(ctx.require)
  let runtimeCtx = null, registered = []
  const slots = { inject(_name, fn) { fn() }, register(defn) { registered.push(defn); return () => {} } }
  const workspace = { pickResult: undefined, onAction: actionHandler }
  runtimeCtx = {
    slots,
    get(name) { if (name === 'uiWorkspace') return { pickDirectory: async () => workspace.pickResult }; return null },
  }
  mod.apply(runtimeCtx)
  async function render() {
    for (let round = 0; round < 12; round++) {
      hooks.i = 0; hooks.dirty = false
      const view = mod.Dashboard()
      await flush()
      if (!hooks.dirty) return view
    }
    throw new Error('stateful render did not settle')
  }
  return { mod, calls, timers, workspace, render, registered, getCurrent: () => current }
}

const refrDir = 'E:/DSH/root-refractor'
const refrProject = { slug: 'root-refractor', title: '内置长波折射工程', profile: 'refractive', dir: refrDir, projectFile: refrDir + '/project.json', spec: null, theory: null, choice: null, modelPath: '', measurements: null, checks: [], rounds: [], feasibility: null }
const refrState = {
  version: '0.6.0', phase: 'evaluated', connected: true, busy: false, message: '已有实测结果',
  workDir: 'E:/DSH', opticDir: '', lastError: '', project: refrProject,
  projects: [{ slug: refrProject.slug, title: refrProject.title, profile: 'refractive', phase: 'evaluated', dir: refrDir, updatedAt: '2026-12-26 12:00:00' }],
  externalProjects: [], logs: [], history: [],
}
const extDir = 'E:/用户目录/外部折反工程'
const rp = validateReflectiveImport(demoProject('ext-reflector')).project
rp.title = '外部折反长波工程'; rp.dir = extDir; rp.projectFile = extDir + '/project.json'; rp.updatedAt = '2026-12-26 12:20:00'
const reflState = {
  ...refrState, phase: 'reflective', message: '外部反射结果已同步（演示）', project: rp,
  externalProjects: [{ slug: rp.slug, title: rp.title, profile: 'reflective', phase: 'reflective', dir: extDir, external: true, updatedAt: rp.updatedAt }],
}

test('project UI: directory service returns a folder, cancellation is harmless, unsupported client fails clearly', async () => {
  let answer = extDir
  const ctx1 = { get(name) { return name === 'uiWorkspace' ? { pickDirectory: async () => answer } : null } }
  assert.equal(await loadDirect().pickDirectoryFromWindow(ctx1), extDir)
  answer = null
  assert.equal(await loadDirect().pickDirectoryFromWindow(ctx1), null)
  await assert.rejects(loadDirect().pickDirectoryFromWindow({}), /uiWorkspace\.pickDirectory/)
  await assert.rejects(loadDirect().pickDirectoryFromWindow({ get() { return {} } }), /uiWorkspace\.pickDirectory/)
})

function loadDirect() {
  let def
  const ctx = { window: { __ModuleLoader__: { load(d) { def = d } } }, require(n) { if (n === 'react') return { Component: class {} }; throw Error('unexpected require ' + n) }, console, Error, Promise }
  vm.runInNewContext(SRC, ctx, { filename: 'client.js' })
  return def.factory(ctx.require)
}

test('project UI: known-project chips, cancel picker, and external folder opens refractive project from disk without command', async () => {
  const h = mount(refrState, (body, st) => {
    if (body.action === 'open-folder' && body.dir === extDir) return { ok: true, state: reflState }
    if (body.action === 'open-project' && body.slug === 'root-refractor') return { ok: true, state: refrState }
    return { ok: false, error: 'unexpected action ' + JSON.stringify(body) }
  })
  assert.ok(h.registered.some((x) => x.name === 'main' && x.key === 'dsh-optics-studio'))
  let view = await h.render()
  let t = text(view).join(' ')
  for (const s of ['选择工程文件夹…', '反射 / 折反工作台 · 看优化过程', '工程快捷入口：', '◎ 折射 · 内置长波折射工程']) assert.ok(t.includes(s), 'missing ' + s)

  // Cancel the native folder dialog: no backend action, project remains the same.
  h.workspace.pickResult = null
  let pick = all(view).find((n) => n.type === 'button' && text(n).join('').includes('选择工程文件夹'))
  assert.ok(pick && pick.props.onClick)
  pick.props.onClick(); await flush(); view = await h.render()
  assert.equal(h.calls.length, 0)
  assert.equal(h.getCurrent().project.slug, 'root-refractor')

  // Choose an already-existing external folder: call picker, POST open-folder with
  // the returned absolute path, refresh state, and switch immediately to its UI.
  h.workspace.pickResult = extDir
  pick = all(view).find((n) => n.type === 'button' && text(n).join('').includes('选择工程文件夹'))
  pick.props.onClick(); await flush(); view = await h.render()
  assert.deepEqual(h.calls.at(-1), { action: 'open-folder', dir: extDir })
  t = text(view).join(' ')
  assert.ok(t.includes('反射 / 折反专用视图'), 'must switch to reflective project view')
  assert.ok(t.includes('外部折反长波工程'))
  assert.ok(t.includes('◇ 反射 · 外部折反长波工程'))
  assert.ok(t.includes('选择工程文件夹…') && t.includes('工程快捷入口：'), 'picker also stays available inside reflective view')
  assert.ok(t.includes('SYNTHETIC TEST FIXTURE'))
  // Reflective view opened by folder selection starts on overview, not forced rounds.
  const activeTab = all(view).find((n) => n.type === 'button' && ['结果总览', '优化轮次'].includes(text(n).join('')) && n.props.style?.background === '#1769e0')
  assert.equal(text(activeTab).join(''), '结果总览')
})

test('project UI: purple reflective button opens newest reflective project directly on optimization history', async () => {
  const h = mount(refrState, (body) => {
    if (body.action === 'open-reflective') return { ok: true, state: reflState }
    return { ok: false, error: 'unexpected action ' + JSON.stringify(body) }
  })
  let view = await h.render()
  let t = text(view).join(' ')
  const btn = all(view).find((n) => n.type === 'button' && text(n).join('').includes('反射 / 折反工作台'))
  assert.ok(btn, 'reflective UI button must exist in refractive view')
  assert.equal(btn.props.disabled, false)
  assert.equal(btn.props.style.background, '#7c3aed')
  btn.props.onClick(); await flush(); view = await h.render()
  assert.deepEqual(h.calls.at(-1), { action: 'open-reflective' })
  t = text(view).join(' ')
  assert.ok(t.includes('反射 / 折反专用视图'))
  assert.ok(t.includes('第 1 轮') && t.includes('第 2 轮') && t.includes('第 3 轮'), 'optimization process must be visible immediately')
  const tabs = all(view).filter((n) => n.type === 'button' && ['结果总览', '优化轮次'].includes(text(n).join('')))
  const active = tabs.filter((n) => n.props.style?.background === '#1769e0')
  assert.equal(active.length, 1)
  assert.equal(text(active[0]).join(''), '优化轮次', 'button must land on optimization process tab')
  // Reflective data must be read from synced project only; no legacy Optiland re-run.
  assert.ok(t.includes('外部反射结果已同步') || t.includes('SYNTHETIC TEST FIXTURE'))
})

test('project UI: no reflective project gives an actionable error and leaves current project untouched', async () => {
  const h = mount(refrState, (body) => ({ ok: false, error: '还没有可打开的反射 / 折反工程。请用“选择工程文件夹…”打开外部反射项目，或先通过反射专用脚本生成并同步工程。' }))
  const view = await h.render()
  const btn = all(view).find((n) => n.type === 'button' && text(n).join('').includes('反射 / 折反工作台'))
  btn.props.onClick(); await flush()
  const after = await h.render()
  const t = text(after).join(' ')
  assert.ok(t.includes('还没有可打开的反射 / 折反工程'))
  assert.ok(t.includes('内置长波折射工程'), 'current refractive project remains visible')
  assert.equal(h.getCurrent().project.slug, 'root-refractor')
})
