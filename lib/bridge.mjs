#!/usr/bin/env node
/** One brain, three faces: MCP stdio for the agent, HTTP for the DSH panel, disk for durability. */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { normalizeSpec, generateCandidates, buildRequest, variablesFor, renderReport, metricsFromSpec, redesignRequest, toleranceDefaults } from './theory.mjs'
import { isReflective, reflectivePhase, validateReflectiveImport, renderReflectiveReport, validateReflectiveZmxText } from './reflective.mjs'

const VERSION = '0.7.0'
const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOME = homedir()
const WORKDIR = resolve(process.env.DSH_OPTICS_WORKDIR || join(HOME, 'Documents', 'Zemax', 'DSH'))
const OPTICS_DIR = process.env.DSH_OPTICS_DIR || ''
const ENGINE = process.env.DSH_OPTICS_ENGINE || join(PKG, 'lib', 'optics-engine.mjs')
const PORT = Number(process.env.DSH_OPTICS_HTTP_PORT || 39031)
// The host may sandbox plugin children away from the user's output disk. Keep the
// durable control store under the plugin's profile data, and fall back for project
// artefacts only when the requested output directory is genuinely unwritable.
const STORE_DIR = process.env.DSH_OPTICS_STATE_DIR || join(HOME, '.dsh', 'optics-studio', 'state')
const STATE_FILE = join(STORE_DIR, 'state.json')
// One project = one direct child folder of the optics root (no extra projects/ level).
let PROJECTS_ROOT = WORKDIR
let ACTIVE_WORKDIR = WORKDIR
let state = {
  version: VERSION, phase: 'idle', connected: false, busy: false, message: '尚未创建项目。',
  workDir: WORKDIR, opticsDir: OPTICS_DIR, project: null, projects: [], externalProjects: [], logs: [], history: [], lastError: '',
}
let persistTimer = null
function now() { return new Date().toISOString().replace('T', ' ').slice(0, 19) }
// The exported hand-off file must be unambiguous in Explorer: a starred Chinese
// "latest" prefix plus the project slug and the actual round number. Keep only
// one such file per project, so a new export can never leave an older "latest".
function latestZmxFileName(p) {
  const rounds = (p.rounds || []).map((r) => Number(r.n)).filter(Number.isFinite)
  let n = rounds.length ? Math.max(...rounds) : 0
  if (isReflective(p) && Number.isInteger(p.reflective?.round)) n = Math.max(n, p.reflective.round)
  const pathMatch = /round-(\d+)\.opt\.json$/i.exec(String(p.modelPath || ''))
  if (pathMatch) n = Math.max(n, Number(pathMatch[1]))
  const seedMatch = /redesign-(\d+)-seed\.opt\.json$/i.exec(String(p.modelPath || ''))
  const tag = n > 0 ? `第${n}轮` : (seedMatch ? `返工${seedMatch[1]}种子` : '基线版')
  return `【最新版】${String(p.slug || 'design').replace(/[\\/:*?"<>|]/g, '-')}_${tag}.zmx`
}
function migrateLegacyZmx(p) {
  if (!p || !p.dir) return false
  const legacy = join(p.dir, 'design.zmx')
  if (!existsSync(legacy)) return false
  const target = join(p.dir, latestZmxFileName(p))
  if (existsSync(target)) return false
  try {
    renameSync(legacy, target)
    p.zmxPath = target
    p.zmxFile = latestZmxFileName(p)
    log('info', `已将旧命名的 Zemax 文件改名并保留原内容：${p.zmxFile}`)
    return true
  } catch (e) {
    log('error', `Zemax 最新版文件改名失败（保留原文件）：${e.message}`)
    return false
  }
}
function log(level, text) {
  state.logs.push({ time: now().slice(11), level, text: String(text) })
  if (state.logs.length > 300) state.logs.splice(0, state.logs.length - 300)
  schedulePersist()
}
function history(action, detail) { state.history.push({ time: now(), action, detail, project: state.project?.slug || null }); if (state.history.length > 300) state.history.shift() }
function safeParse(text) { try { return JSON.parse(text) } catch { return null } }
function persistNow() {
  try {
    mkdirSync(STORE_DIR, { recursive: true })
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8')
    if (state.project) writeFileSync(state.project.projectFile, JSON.stringify(state.project, null, 2), 'utf8')
  } catch (e) { log('error', '持久化失败: ' + e.message) }
}
function schedulePersist() { if (persistTimer) return; persistTimer = setTimeout(() => { persistTimer = null; persistNow() }, 150) }
function publicState() {
  const out = {
    version: VERSION, phase: state.phase, connected: state.connected, busy: state.busy, message: state.message,
    workDir: ACTIVE_WORKDIR, opticsDir: OPTICS_DIR, lastError: state.lastError,
    project: state.project, projects: state.projects, externalProjects: state.externalProjects || [], logs: state.logs.slice(-80), history: state.history.slice(-50),
  }
  if (isReflective(state.project)) {
    let md = state.project.reportMarkdown || ''
    if (!md && state.project.reportPath && existsSync(state.project.reportPath)) {
      try { md = readFileSync(state.project.reportPath, 'utf8') } catch {}
    }
    out.reportMarkdown = md
  }
  return out
}
function migrateProjectPaths(p, newDir) {
  const oldDir = typeof p.dir === 'string' ? p.dir.replace(/\\/g, '/').replace(/\/+$/, '') : ''
  const normNew = newDir.replace(/\\/g, '/').replace(/\/+$/, '')
  function rewrite(v) {
    if (Array.isArray(v)) return v.map(rewrite)
    if (v && typeof v === 'object') { const out = {}; for (const [k, val] of Object.entries(v)) out[k] = rewrite(val); return out }
    if (typeof v === 'string' && oldDir && oldDir.toLowerCase() !== normNew.toLowerCase()) {
      const norm = v.replace(/\\/g, '/')
      if (norm === oldDir) return newDir
      if (norm.startsWith(oldDir + '/')) return join(newDir, norm.slice(oldDir.length + 1))
    }
    return v
  }
  const out = rewrite(p)
  out.dir = newDir
  out.projectFile = join(newDir, 'project.json')
  const changed = JSON.stringify(out) !== JSON.stringify(p)
  return { project: out, changed }
}
function samePath(a, b) {
  if (!a || !b) return false
  return resolve(String(a)).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === resolve(String(b)).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}
function projectSummary(p, dir, external = false) {
  const item = { slug: p.slug, title: p.title, phase: projectPhase(p), profile: p.profile || 'refractive',
    updatedAt: p.updatedAt || p.autoDesign?.finishedAt || p.rounds?.at?.(-1)?.finishedAt || p.reflective?.updatedAt || p.measurements?.timestamp || p.choice?.at || p.createdAt || '', dir }
  if (external) item.external = true
  return item
}
function upsertSummary(list, item, dir) {
  const i = list.findIndex((x) => (x.dir ? samePath(x.dir, dir) : samePath(projectDir(x.slug), dir)))
  if (i >= 0) list[i] = Object.assign({}, list[i], item); else list.push(item)
}
function projectPhase(p) {
  if (isReflective(p)) return reflectivePhase(p)
  if (p.autoDesign?.status === 'exhausted') return 'needs-redesign'
  if (p.autoDesign?.status === 'running') return 'redesigning'
  return p.measurements ? 'evaluated' : p.modelPath ? 'built' : p.choice ? 'chosen' : p.theory ? 'theory' : 'draft'
}
function initStore() {
  mkdirSync(STORE_DIR, { recursive: true })
  try { mkdirSync(PROJECTS_ROOT, { recursive: true }) }
  catch (e) {
    PROJECTS_ROOT = join(STORE_DIR, 'projects'); ACTIVE_WORKDIR = STORE_DIR
    mkdirSync(PROJECTS_ROOT, { recursive: true })
    log('warn', `指定输出目录不可写（${e.code || e.message}），项目暂存到插件数据目录；可在重启 DSH 并放开目录权限后迁移。`)
  }
  const old = existsSync(STATE_FILE) ? safeParse(readFileSync(STATE_FILE, 'utf8')) : null
  if (old && typeof old === 'object') {
    state = { ...state, ...old, connected: false, busy: false }
    state.workDir = ACTIVE_WORKDIR; state.opticsDir = OPTICS_DIR
  }
  state.externalProjects = []
  // project.json is the durable source of truth. Rebuild the index directly from
  // the optics root, migrate legacy path fields, and always reopen the active
  // project from disk so a moved project never silently keeps old model paths.
  const diskProjects = []
  try {
    for (const name of readdirSync(PROJECTS_ROOT)) {
      const newDir = join(PROJECTS_ROOT, name), disk = join(newDir, 'project.json')
      if (!existsSync(disk)) continue
      const raw = safeParse(readFileSync(disk, 'utf8'))
      if (!raw || !raw.slug || !raw.title) continue
      const migrated = migrateProjectPaths(raw, newDir), p = migrated.project
      if (migrated.changed) {
        try { writeFileSync(disk, JSON.stringify(p, null, 2), 'utf8') } catch (e) { log('error', `项目路径迁移写盘失败 ${name}: ${e.message}`) }
      }
      diskProjects.push(projectSummary(p, newDir, false))
    }
  } catch {}
  state.projects = diskProjects
  // Folders chosen manually outside the canonical root are remembered by absolute
  // path. They are loaded only after project.json is re-read from disk; the disk
  // file remains the source of truth and stale/missing entries are dropped.
  for (const entry of Array.isArray(old?.externalProjects) ? old.externalProjects : []) {
    if (!entry || typeof entry.dir !== 'string' || !entry.dir.trim()) continue
    const extDir = resolve(entry.dir), extFile = join(extDir, 'project.json')
    if (!existsSync(extFile)) continue
    const raw = safeParse(readFileSync(extFile, 'utf8'))
    if (!raw || typeof raw.slug !== 'string' || !raw.slug.trim() || typeof raw.title !== 'string' || !raw.title.trim()) continue
    if (!raw.profile || !['refractive', 'reflective'].includes(raw.profile)) continue
    if (/[\\/]/.test(raw.slug) || raw.slug === '.' || raw.slug === '..') continue
    const p = migrateProjectPaths(raw, extDir).project
    if (samePath(extDir, projectDir(p.slug))) continue
    upsertSummary(state.externalProjects, projectSummary(p, extDir, true), extDir)
  }
  if (state.project?.slug) {
    const slug = slugify(state.project.slug)
    let activeDir = null, activeDisk = null
    if (state.project.projectFile && existsSync(state.project.projectFile)) {
      const persistedDir = dirname(resolve(state.project.projectFile))
      const known = state.projects.some((x) => x.dir && samePath(x.dir, persistedDir)) || state.externalProjects.some((x) => samePath(x.dir, persistedDir))
      if (known) { activeDir = persistedDir; activeDisk = join(persistedDir, 'project.json') }
    }
    if (!activeDisk) { activeDir = join(PROJECTS_ROOT, slug); activeDisk = join(activeDir, 'project.json') }
    const raw = existsSync(activeDisk) ? safeParse(readFileSync(activeDisk, 'utf8')) : null
    if (raw) { state.project = migrateProjectPaths(raw, activeDir).project; state.phase = projectPhase(state.project) }
    else { state.project = null; state.phase = 'idle'; state.message = '尚未打开项目。' }
  }
  // Existing folders used to contain design.zmx; keep the bytes (including any
  // edit saved by OpticStudio) but give the newest file the clear latest name.
  if (state.project && migrateLegacyZmx(state.project)) schedulePersist()
  // A control-plane crash/reload must not leave a permanently "running" label.
  if (['error', 'redesigning', 'checking', 'optimizing', 'evaluating', 'building'].includes(state.phase)) state.phase = state.project ? projectPhase(state.project) : 'idle'
}
function slugify(s) { return String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) }
function touch(action, detail) { history(action, detail); schedulePersist() }

class Engine {
  constructor() { this.child = null; this.seq = 0; this.pending = new Map(); this.stderr = '' }
  ensure() {
    if (this.child && !this.child.killed) return
    if (!existsSync(ENGINE)) throw new Error('找不到原生引擎: ' + ENGINE + '。请重新编译 optics-engine.mjs。')
    const fake = /\.(mjs|js)$/i.test(ENGINE)
    const command = fake ? process.execPath : ENGINE
    const args = fake ? [ENGINE, OPTICS_DIR] : [OPTICS_DIR]
    this.child = spawn(command, args, { cwd: PKG, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.stderr = ''
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const msg = safeParse(line); if (!msg) { log('info', line); return }
      if (msg.event === 'progress') {
        log('engine', msg.message || ''); state.message = msg.message || state.message
        // Persist the current modelling run's steps so the user can still see
        // exactly what was built (and with which parameters) after it finishes.
        if (state.phase === 'building' && state.project && msg.step != null) {
          if (!Array.isArray(state.project.buildProgress)) state.project.buildProgress = []
          state.project.buildProgress.push({ time: now().slice(11), step: msg.step ?? null, total: msg.total ?? null, message: msg.message || '' })
          if (state.project.buildProgress.length > 80) state.project.buildProgress.splice(0, state.project.buildProgress.length - 80)
          schedulePersist()
        }
        return
      }
      const p = this.pending.get(msg.id); if (!p) return
      this.pending.delete(msg.id); clearTimeout(p.timer)
      if (msg.ok) p.resolve(msg.data); else p.reject(Object.assign(new Error(msg.error || 'engine error'), { kind: msg.kind }))
    })
    this.child.stderr.on('data', (d) => { this.stderr = (this.stderr + d.toString()).slice(-1200) })
    this.child.on('exit', (code) => {
      this.child = null; state.connected = false
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(`引擎已退出 (${code}): ${this.stderr.trim().slice(-300) || '无错误输出'}`)) }
      this.pending.clear()
    })
    this.child.on('error', (e) => log('error', '启动引擎失败: ' + e.message))
  }
  call(cmd, args = {}, timeoutMs = 120000) {
    this.ensure()
    const id = 'e' + (++this.seq)
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`引擎请求 ${cmd} 超时（${Math.round(timeoutMs/1000)} s）`)) }, timeoutMs)
      this.pending.set(id, { resolve: resolvePromise, reject, timer })
      this.child.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n')
    })
  }
  stop() { if (this.child) { try { this.child.stdin.write(JSON.stringify({ id: 'bye', cmd: 'shutdown' }) + '\n') } catch {} ; setTimeout(() => { try { this.child?.kill() } catch {} }, 500) } }
}
const engine = new Engine()
function needProject() { if (!state.project) throw new Error('还没有项目：先调用 optics_theory（或带 slug/title 创建）。'); return state.project }
function projectDir(slug) {
  const d = resolve(PROJECTS_ROOT, slug)
  if (!d.startsWith(resolve(PROJECTS_ROOT) + sep)) throw new Error('非法项目路径')
  return d
}
function openProject(slug) {
  slug = slugify(slug); const p = state.projects.find((x) => x.slug === slug)
  if (!p) throw new Error('未找到项目: ' + slug)
  const dir = p.dir || projectDir(slug), disk = join(dir, 'project.json')
  state.project = existsSync(disk) ? safeParse(readFileSync(disk, 'utf8')) : p
  if (!state.project) throw new Error('项目 project.json 无法解析: ' + disk)
  state.project.dir = dir
  state.project.projectFile = disk
  if (migrateLegacyZmx(state.project)) persistNow()
  state.phase = projectPhase(state.project)
  state.message = `已打开项目 ${state.project.title || slug}`
  state.lastError = ''
  persistNow()
}
function openFolder(rawDir) {
  if (state.busy) throw new Error('当前有光学计算正在进行，请等它结束或取消后再切换工程文件夹。')
  if (typeof rawDir !== 'string' || !rawDir.trim()) throw new Error('缺少要打开的工程文件夹路径。')
  const dir = resolve(rawDir.trim())
  let info
  try { info = statSync(dir) } catch { throw new Error('所选文件夹不存在或不可访问：' + dir) }
  if (!info.isDirectory()) throw new Error('所选路径不是文件夹：' + dir)
  const projectFile = join(dir, 'project.json')
  if (!existsSync(projectFile)) throw new Error('所选文件夹不是 DSH 光学工程：这里没有 project.json。请选择工程根目录，而不是其中的 versions、_obsolete 等子目录。目录：' + dir)
  if (statSync(projectFile).size > 64 * 1024 * 1024) throw new Error('project.json 异常过大，拒绝载入：' + projectFile)
  let raw
  try { raw = JSON.parse(readFileSync(projectFile, 'utf8')) } catch (e) { throw new Error('所选工程的 project.json 无法解析：' + e.message) }
  if (!raw || typeof raw !== 'object' || typeof raw.slug !== 'string' || !raw.slug.trim() || typeof raw.title !== 'string' || !raw.title.trim() || /[\\/]/.test(raw.slug) || raw.slug === '.' || raw.slug === '..') throw new Error('project.json 无效：缺少合法的 slug / title。')
  if (raw.profile && !['refractive', 'reflective'].includes(raw.profile)) throw new Error('project.json 使用了未知 profile：' + raw.profile)
  const migrated = migrateProjectPaths(raw, dir).project
  migrated.dir = dir; migrated.projectFile = projectFile
  const canonical = projectDir(migrated.slug), insideRoot = samePath(dir, canonical)
  const desc = projectSummary(migrated, dir, !insideRoot)
  if (insideRoot) upsertSummary(state.projects, desc, dir)
  else {
    if (!Array.isArray(state.externalProjects)) state.externalProjects = []
    upsertSummary(state.externalProjects, desc, dir)
  }
  state.project = migrated
  state.phase = projectPhase(migrated); state.lastError = ''
  state.message = `已从所选文件夹打开工程：${migrated.title}（${migrated.profile === 'reflective' ? '反射/折反' : '折射'}）`
  if (migrated.changed) {
    try { writeFileSync(projectFile, JSON.stringify(migrated, null, 2), 'utf8') } catch (e) { log('warn', '所选工程路径迁移未能写盘（已按内存路径显示）：' + e.message) }
  }
  log('info', state.message + ' — ' + dir)
  touch('选择工程文件夹', `${migrated.title} — ${dir}`)
  persistNow()
  return { project: migrated }
}
function openReflectiveProject(slug) {
  const all = [...state.projects, ...(state.externalProjects || [])].filter((x) => x.profile === 'reflective')
  if (!all.length) throw new Error('还没有可打开的反射 / 折反工程。请用“选择工程文件夹…”打开外部反射项目，或先通过反射专用脚本生成并同步工程。')
  let chosen = slug ? all.find((x) => x.slug === slug || samePath(x.dir, slug)) : null
  if (!chosen && !slug) chosen = all.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0]
  if (!chosen) throw new Error('未找到指定的反射 / 折反工程：' + slug)
  const dir = chosen.dir || projectDir(chosen.slug)
  if (samePath(dir, projectDir(chosen.slug)) || chosen.external !== true) {
    openProject(chosen.slug)
  } else openFolder(dir)
  return { project: state.project }
}
function remember(p) {
  const dir = p.dir || projectDir(p.slug), insideRoot = !samePath(dir, join(PROJECTS_ROOT, '__external_sentinel__')) && samePath(dir, projectDir(p.slug))
  const small = projectSummary(p, dir, !insideRoot)
  if (insideRoot) {
    upsertSummary(state.projects, small, dir)
    if (Array.isArray(state.externalProjects)) state.externalProjects = state.externalProjects.filter((x) => !samePath(x.dir, dir))
  } else {
    if (!Array.isArray(state.externalProjects)) state.externalProjects = []
    upsertSummary(state.externalProjects, Object.assign({}, small, { external: true, updatedAt: now() }), dir)
  }
}
function createProject(body) {
  let defaultTitle = '红外共轴定焦镜头设计'
  try { if (normalizeSpec(body.spec || body.inputSpec || {}).band === 'VIS') defaultTitle = '可见光共轴定焦镜头设计' } catch {}
  const title = String(body.title || defaultTitle).trim().slice(0, 100)
  const slug = slugify(body.slug) || `ir-design-${Date.now().toString(36)}`
  if (state.projects.some((p) => p.slug === slug) && !body.reuse) throw new Error(`项目 ${slug} 已存在；请选打开或换一个 slug。`)
  const dir = projectDir(slug); mkdirSync(dir, { recursive: true })
  const p = { slug, title, dir, projectFile: join(dir, 'project.json'), createdAt: now(), spec: null, inputSpec: body.spec || {}, theory: null, choice: null, modelPath: '', measurements: null, checks: [], rounds: [], feasibility: null }
  state.project = p; remember(p); state.phase = 'draft'; state.lastError = ''; state.message = `已创建项目 ${title}`
  touch('新建项目', `${slug} — ${title}`); persistNow(); return p
}
async function doTheory(body) {
  let p = state.project
  if (!p || (body.slug && slugify(body.slug) !== p.slug)) {
    const slug = slugify(body.slug)
    if (slug && state.projects.some((x) => x.slug === slug)) openProject(slug)
    else p = createProject({ ...body, reuse: false })
  }
  const raw = body.spec || (p && p.inputSpec) || body
  const spec = normalizeSpec(raw)
  const theory = generateCandidates(spec)
  p.spec = spec; p.inputSpec = raw; p.theory = theory
  if (!body.keepSelection) { p.choice = null; p.measurements = null; p.modelPath = ''; p.checks = []; p.rounds = []; p.feasibility = null; p.reportPath = ''; p.autoDesign = null }
  state.phase = 'theory'; state.lastError = ''; state.message = `已算出 ${theory.candidates.length} 种候选，推荐：${theory.recommendation.name}；等待你选择。`
  touch('理论计算', `${spec.band} ${spec.waveMinUm}–${spec.waveMaxUm} µm, EFL ${spec.eflMm} mm, F/${spec.fNumber}, 半视场 ${spec.halfFieldDeg}°`)
  remember(p); persistNow(); return { project: p, spec, metrics: theory.metrics, recommendation: theory.recommendation, candidates: theory.candidates.map((c) => ({ ...c, recommended: c.id === theory.recommendation.id })) }
}
function choose(body) {
  const p = needProject(); if (!p.theory) throw new Error('先生成理论候选。')
  const c = p.theory.candidates.find((x) => x.id === body.candidateId || x.id === body.id)
  if (!c) throw new Error('没有这个候选: ' + body.candidateId)
  if (!c.seed?.surfaces?.length) throw new Error('该候选缺少种子结构。')
  p.choice = { id: c.id, name: c.name, at: now(), differsFromRecommendation: c.id !== p.theory.recommendation.id }
  p.measurements = null; p.modelPath = ''; p.checks = []; p.rounds = []; p.feasibility = null; p.reportPath = ''; p.autoDesign = null; state.phase = 'chosen'; state.lastError = ''
  state.message = `用户已选择：${c.name}`
  touch('用户选择方案', c.name + (p.choice.differsFromRecommendation ? '（不同于插件推荐）' : '（采用推荐）')); remember(p); persistNow()
  return { chosen: p.choice, next: '可调用 optics_build 建模' }
}
function build(args = {}) {
  const p = needProject(); if (!p.choice) throw new Error('必须先由用户选定结构，才能建模。')
  const c = p.theory.candidates.find((x) => x.id === p.choice.id)
  const request = buildRequest(c, p.spec)
  const modelPath = join(p.dir, 'design.opt.json')
  p.buildProgress = []
  p.feasibility = null; p.reportPath = ''; p.autoDesign = null; p.zmxPath = ''
  state.phase = 'building'; state.busy = true; state.message = '正在把初始结构写入 Optiland 数值模型（不是 Zemax ZOS-API）…'; state.lastError = ''
  touch('建模开始', `${p.title} → ${modelPath}`)
  let raw
  return engine.call('build', { ...request, path: modelPath, title: p.title, notes: `DSH Optiland Studio seed | ${c.name} | targets: EFL ${p.spec.eflMm} mm, F/${p.spec.fNumber}` }, 180000)
    .then((data) => {
      raw = data; p.modelPath = modelPath; p.rawInspection = raw.inspection; p.measurements = summarizeInspection(raw.inspection, p.spec); p.checks = checksFromInspection(raw.inspection, p.spec)
      state.phase = 'built'; state.message = raw.saved ? '基线 Optiland 数值模型已保存（.opt.json，非 Zemax .zos）。下一步：点列/MTF 仿真与分轮优化。' : '建模命令结束，但未确认文件保存。'
      touch('建模完成', `EFL ${p.measurements.firstOrder?.eflMm?.toFixed?.(3) ?? '—'} mm，${p.rawInspection.surfaces.length} 行 LDE`); remember(p); persistNow()
      return { project: p, saved: raw.saved, path: modelPath, inspection: p.rawInspection, measurements: p.measurements, checks: p.checks }
    }).catch((e) => { state.phase = 'error'; state.lastError = e.message; state.message = '建模失败：' + e.message; log('error', e.message); return Promise.reject(e) }).finally(() => { state.busy = false; schedulePersist() })
}
function summarizeInspection(insp, spec) {
  const fo = insp.firstOrder || {}
  const efl = Number(fo.efl || 0)
  const rows = insp.surfaces || []
  return {
    source: 'Optiland', timestamp: now(), firstOrder: { eflMm: efl, realFNum: fo.realFNum, paraxialFNum: fo.paraxialFNum, imageHeightMm: fo.imageHeight, totalLengthMm: fo.totalLengthMm, bflMm: fo.bflMm },
    eflErrorPct: spec?.eflMm ? Math.abs(efl / spec.eflMm - 1) * 100 : null,
    totalLengthMm: insp.geometry?.totalLengthMm ?? fo.totalLengthMm ?? rows.filter((r) => !r.isObject && !r.isImage).reduce((a, r) => a + Number(r.thickness || 0), 0),
    status: insp.status, mtf: null, rmsSpotUm: null,
  }
}
function checksFromInspection(insp, spec) {
  const fo = insp.firstOrder || {}, rows = (insp.surfaces || []).filter((r) => !r.isObject && !r.isImage)
  const g = insp.geometry || {}, lenses = g.lenses || []
  const efl = Number(fo.efl || 0), total = Number(g.totalLengthMm ?? fo.totalLengthMm ?? rows.reduce((a, r) => a + Number(r.thickness || 0), 0))
  const checks = []
  // Hard physical gate first: good RMS/MTF cannot make intersecting solids real.
  const geometryKnown = typeof g.isPhysicallyRealizable === 'boolean' && Array.isArray(g.airGaps)
  if (!geometryKnown) {
    checks.push({ name: '实体几何无干涉', ok: false, pending: true, detail: '当前读数来自旧版引擎，未包含全口径局部厚度与相邻镜片实体间隙检查。请重新运行仿真/可行性分析；未知不按通过处理。' })
  } else if (!g.isPhysicallyRealizable) {
    checks.push({ name: '实体几何无干涉', ok: false, detail: '不可行：' + ((g.blockingIssues || []).join('；') || '镜片实体发生干涉或出现非正厚度。') })
  } else {
    const minLocal = Number(g.minimumLocalThicknessMm), minClear = Number(g.minimumAirGapMm), minVertex = Number(g.minimumVertexAirGapMm)
    checks.push({ name: '实体几何无干涉', ok: true, detail: lenses.length <= 1 ? `已通过：局部厚度最薄 ${Number.isFinite(minLocal) ? minLocal.toFixed(3) : '—'} mm；本拓扑只有 1 个折射镜组，无相邻镜片间隙（镜间间隙项不适用）。按真实口径与曲面矢高采样。` : `已通过：局部厚度最薄 ${Number.isFinite(minLocal) ? minLocal.toFixed(3) : '—'} mm；相邻镜片实际最小间隙 ${Number.isFinite(minClear) ? minClear.toFixed(3) : '—'} mm（顶点最小 ${Number.isFinite(minVertex) ? minVertex.toFixed(3) : '—'} mm）。按真实口径与曲面矢高采样，非只看顶点。` })
  }
  if (efl > 0 && spec?.eflMm) checks.push({ name: 'EFL 目标', ok: Math.abs(efl / spec.eflMm - 1) <= 0.01, detail: `实测 ${efl.toFixed(4)} mm / 目标 ${spec.eflMm} mm（±1% 为门限）` })
  if (spec?.maxLengthMm) checks.push({ name: '总长上限', ok: total <= spec.maxLengthMm, detail: `${total.toFixed(2)} mm / 上限 ${spec.maxLengthMm} mm（轴向厚度之和，不含像面后附加）` })
  if (lenses.length) {
    const centers = lenses.map(l => Number(l.centerThicknessMm))
    const edges = lenses.map(l => Number(l.minimumLocalThicknessMm ?? l.edgeThicknessMm))
    const valid = centers.every(Number.isFinite) && edges.every(Number.isFinite)
    const minC = Math.min(...centers), maxC = Math.max(...centers), minE = Math.min(...edges)
    const cOk = !spec?.minCenterMm || minC >= spec.minCenterMm, mOk = !spec?.maxCenterMm || maxC <= spec.maxCenterMm
    checks.push({ name: '镜片中心厚度', ok: valid && cOk && mOk, detail: `实测 ${minC.toFixed(2)}–${maxC.toFixed(2)} mm；要求 ${spec?.minCenterMm ?? '—'}–${spec?.maxCenterMm ?? '—'} mm（${lenses.length} 片）` })
    checks.push({ name: '镜片边缘厚度', ok: valid && (!spec?.minEdgeMm || minE >= spec.minEdgeMm), detail: `全口径局部最薄 ${valid ? minE.toFixed(2) : '—'} mm / 要求 ≥ ${spec?.minEdgeMm ?? '—'} mm；口径取真实视场光线最大高度 + 1.0 mm 径向余量，采样曲面矢高` })
    const airs = (Array.isArray(g.airGaps) ? g.airGaps : []).map(a => a.minimumClearanceMm).filter(v => v != null && Number.isFinite(Number(v))).map(Number)
    if (lenses.length <= 1) {
      // A single refracting lens (or one cemented group) has no air space
      // between adjacent lens elements. Its back focal distance is still
      // modelled in optimize and checked as part of the image-side tolerance.
      checks.push({ name: '空气间隔', ok: true, applicable: false, detail: '本拓扑只有 1 个折射镜组（单片或胶合组），没有镜间空气间隔，此项不适用；后截距仍参与像质与公差检查。未知镜头数据不会进入此分支。' })
    } else if (airs.length) {
      const minA = Math.min(...airs)
      const vertex = Math.min(...g.airGaps.map(a => Number(a.vertexGapMm)).filter(Number.isFinite))
      checks.push({ name: '空气间隔', ok: !spec?.minAirMm || minA >= spec.minAirMm, detail: `实际最小间隙 ${minA.toFixed(3)} mm / 要求 ≥ ${spec?.minAirMm ?? '—'} mm；顶点最小 ${Number.isFinite(vertex) ? vertex.toFixed(3) : '—'} mm。已按共同口径上的曲面矢高采样；顶点值不能替代实体间隙。` })
    } else {
      checks.push({ name: '空气间隔', ok: false, pending: true, detail: '引擎未返回相邻镜片的实体间隙采样，未知不按通过处理。' })
    }
  } else {
    checks.push({ name: '中心厚度/边缘厚度实际核查', ok: false, detail: '本次引擎返回不含几何包络，未判定；不把未知当成通过。' })
  }
  checks.push({ name: '公差分析', ok: false, detail: '未执行；标称结果不代表可量产。' })
  return checks
}
function normalizeEvaluation(raw, spec, p) {
  const fo = raw.firstOrder || {}
  const efl = Number(fo.efl || 0)
  const spotRows = raw.spot?.rows || []
  const rmsValues = spotRows.map((r) => r.rmsspot == null ? NaN : Number(r.rmsspot)).filter((x) => Number.isFinite(x))
  const series = []
  const mtfRaw = raw.mtf || {}
  for (const ds of mtfRaw.series || []) {
    const rows = Array.isArray(ds.y) ? ds.y : []
    const labels = Array.isArray(ds.seriesLabels) ? ds.seriesLabels : []
    rows.forEach((y, i) => series.push({ label: String(labels[i] || ds.description || `曲线 ${i + 1}`),
      x: (ds.x || []).map((v) => v == null ? null : Number(v)),
      y: (Array.isArray(y) ? y : []).map((v) => v == null ? null : Number(v)) }))
  }
  const nyquist = metricsFromSpec(spec).nyquistCyclesMm
  for (const q of series) {
    let value = null
    for (let i = 0; i < q.x.length; i++) {
      if (q.x[i] === nyquist && Number.isFinite(q.y[i])) { value = q.y[i]; break }
      if (i > 0 && q.x[i-1] <= nyquist && q.x[i] >= nyquist && Number.isFinite(q.y[i-1]) && Number.isFinite(q.y[i])) {
        const t = (nyquist - q.x[i-1]) / (q.x[i] - q.x[i-1]); value = q.y[i-1] + t * (q.y[i] - q.y[i-1]); break
      }
    }
    q.atNyquist = value == null ? null : Number(value.toFixed(4)); q.min = q.y.length ? Math.min(...q.y.filter(Number.isFinite)).toFixed(4) : null
  }
  return {
    source: 'Optiland', timestamp: raw.timestamp || now(),
    firstOrder: { eflMm: efl, realFNum: fo.realFNum, paraxialFNum: fo.paraxialFNum, imageHeightMm: fo.imageHeight,
      totalLengthMm: fo.totalLengthMm ?? raw.inspection?.firstOrder?.totalLengthMm, bflMm: fo.bflMm ?? raw.inspection?.firstOrder?.bflMm },
    eflErrorPct: spec.eflMm ? Math.abs(efl / spec.eflMm - 1) * 100 : null,
    meritFunction: raw.meritFunction, mtf: { raw: mtfRaw, series, nyquistCyclesMm: nyquist }, rmsSpotUm: rmsValues.length ? rmsValues.reduce((a,b)=>a+b,0) / rmsValues.length : null,
    spot: raw.spot, notes: [raw.mtf?.message, raw.spot?.message].filter(Boolean).join('；'),
  }
}
function evaluate(args = {}) {
  const p = needProject(); if (!p.modelPath) throw new Error('先建模再进行仿真。')
  p.feasibility = null; p.reportPath = ''; p.autoDesign = null; p.zmxPath = ''
  state.phase = 'evaluating'; state.busy = true; state.message = 'Optiland 正在追迹光线，计算 FFT MTF 与点列图…'; state.lastError = ''
  const nyquist = metricsFromSpec(p.spec).nyquistCyclesMm
  const maxFrequency = Number(args.maxFrequency || Math.max(50, Math.ceil(nyquist * 1.5)))
  return engine.call('load', { path: p.modelPath }, 60000).then(() => engine.call('evaluate', { maxFrequency, mtfSamples: Number(args.mtfSamples || 256) }, 180000)).then((raw) => {
    if (raw.inspection) p.rawInspection = raw.inspection
    p.measurements = normalizeEvaluation(raw, p.spec, p); p.checks = checksFromInspection(p.rawInspection || {}, p.spec)
    state.phase = 'evaluated'; state.message = `Optiland 数值仿真完成：RMS 点列 ${p.measurements.rmsSpotUm?.toFixed?.(2) ?? '—'} µm，MTF 曲线 ${p.measurements.mtf.series.length} 条（非 Zemax 结果）。`
    touch('Optiland 仿真', `EFL ${p.measurements.firstOrder.eflMm.toFixed(4)} mm，RMS 点列 ${p.measurements.rmsSpotUm?.toFixed?.(2) ?? '—'} µm`); remember(p); persistNow()
    return { project: p, measurements: p.measurements, checks: p.checks }
  }).catch((e) => { state.phase = 'error'; state.lastError = e.message; state.message = '仿真失败：' + e.message; log('error', e.message); return Promise.reject(e) }).finally(() => { state.busy = false; schedulePersist() })
}
async function optimizeCore(args = {}) {
  const p = needProject()
  if (!p.modelPath) throw new Error('先建模再优化。')
  const c = p.theory?.candidates?.find((x) => x.id === p.choice?.id)
  if (!c) throw new Error('结构发生变化，需要重新确认。')
  const cycles = Math.max(1, Math.min(10, Math.round(Number(args.cycles || 5))))
  p.feasibility = null; p.reportPath = ''; p.zmxPath = ''
  state.phase = 'optimizing'; state.busy = true; state.lastError = ''
  state.message = `第 ${p.rounds.length + 1} 轮局部优化（${cycles} cycles）…`
  const targets = { ...buildRequest(c, p.spec).targets, eflWeight: 50, lengthWeight: 1, thicknessWeight: 5, edgeWeight: 10, airWeight: 5, distortionWeight: 2, mtfFrequency: metricsFromSpec(p.spec).nyquistCyclesMm }
  const round = { n: p.rounds.length + 1, startedAt: now(), cycles, criterion: args.criterion === 'contrast' ? 'contrast' : 'spot', before: p.measurements?.rmsSpotUm ?? null }
  touch('优化轮次开始', `第 ${round.n} 轮：${cycles} cycles / ${round.criterion}；Optiland 仅调已批准结构的半径和厚度/间隔，材料、镜片数、圆锥固定`)
  try {
    await engine.call('load', { path: p.modelPath }, 60000)
    const opt = await engine.call('optimize', { variables: variablesFor(c), targets, cycles, criterion: round.criterion }, 160000)
    if (opt.success === false && opt.status && opt.status !== 'ok' && opt.message) log('warn', '优化器提示: ' + opt.message)
    round.opt = opt; round.meritBefore = opt.meritBefore; round.meritAfter = opt.meritAfter; round.variables = opt.variables
    const versionPath = join(p.dir, 'versions'); mkdirSync(versionPath, { recursive: true })
    const version = join(versionPath, `round-${round.n}.opt.json`)
    await engine.call('save', { path: version }, 30000)
    p.modelPath = version; round.file = version; p.rounds.push(round)
    state.message = `第 ${round.n} 轮优化完成，Optiland 正在评估改动后的点列与 MTF…`
    const raw = await engine.call('evaluate', { maxFrequency: Math.max(50, Math.ceil(metricsFromSpec(p.spec).nyquistCyclesMm * 1.5)), mtfSamples: 256 }, 180000)
    p.measurements = normalizeEvaluation(raw, p.spec, p); round.after = p.measurements.rmsSpotUm; round.finishedAt = now()
    if (opt.inspectedAfter) { p.rawInspection = opt.inspectedAfter; p.checks = checksFromInspection(opt.inspectedAfter, p.spec) } else p.checks = checksFromInspection(p.rawInspection || {}, p.spec)
    if (raw.inspection) p.rawInspection = raw.inspection
    p.zmxPath = ''
    state.phase = 'evaluated'; state.message = `第 ${round.n} 轮完成：RMS 点列 ${round.before == null ? '—' : round.before.toFixed(2) + ' → '}${round.after?.toFixed(2)} µm，优化后 Optiland 模型已另存版本（非 Zemax）。`
    touch('优化轮次结束', `第 ${round.n} 轮 RMS ${round.before == null ? '—' : round.before.toFixed(2)} → ${round.after?.toFixed(2)} µm，MF ${Number(round.meritBefore).toFixed(3)} → ${Number(round.meritAfter).toFixed(3)}`)
    remember(p); persistNow()
    return { round, measurements: p.measurements, checks: p.checks, modelPath: p.modelPath }
  } catch (e) {
    state.phase = p.measurements ? 'evaluated' : p.modelPath ? 'built' : 'error'
    state.lastError = e.message; state.message = '优化失败：' + e.message; log('error', e.message); schedulePersist()
    throw e
  }
}
async function optimize(args = {}) {
  if (state.busy) throw new Error('已有 Optiland 操作正在进行，请等这一轮结束。')
  const p = needProject(); p.autoDesign = null
  state.busy = true
  try { return await optimizeCore(args) }
  finally { state.busy = false; schedulePersist() }
}
function feasibilityVerdict(f) {
  if (!f || !f.monteCarlo || !f.monteCarlo.summary) return { pass: false, reasons: ['尚未完成可行性分析'] }
  const cfg = f.config || {}, nom = f.nominal || {}, ms = f.monteCarlo.summary || {}, g = f.geometry || {}, pv = f.physicalValidity || {}
  const spec = state.project?.spec || {}
  const reasons = []
  const known = typeof g.isPhysicallyRealizable === 'boolean'
  if (!known) reasons.push('缺少全口径实体几何硬门读数，未知不能按通过处理')
  else if (g.isPhysicallyRealizable !== true || pv.isPhysicallyRealizable === false) reasons.push('实体几何硬门不通过：' + ((g.blockingIssues || pv.blockingIssues || []).join('；') || '镜片实体干涉或厚度不成立'))
  const rms = Number(nom.meanRmsUm), mtf = Number(nom.minMtfNyquist), efl = Number(nom.eflMm)
  const target = Number(cfg.eflTargetMm ?? spec.eflMm), rmsLimit = Number(cfg.rmsLimitUm ?? spec.pitchUm ?? 17), mtfLimit = Number(cfg.mtfNyquistMin ?? 0.3), eflShift = Number(cfg.eflShiftPct ?? 1)
  const nominalPass = !!(nom.ok && Number.isFinite(efl) && Math.abs(efl / target - 1) * 100 <= eflShift && Number.isFinite(rms) && rms <= rmsLimit && Number.isFinite(mtf) && mtf >= mtfLimit)
  if (!nominalPass) reasons.push(`标称性能未通过绝对预筛（EFL ${Number.isFinite(efl) && efl > 0 ? efl.toFixed(4) : '—'} mm；平均 RMS ${Number.isFinite(rms) ? rms.toFixed(2) : '—'} µm / ≤${rmsLimit} µm；最低 Nyquist MTF ${Number.isFinite(mtf) ? mtf.toFixed(4) : '—'} / ≥${mtfLimit}）`)
  const robustPct = Number(ms.robustYieldPct) || 0, failures = Number(ms.traceFailures) || 0, completed = Number(ms.completed) || 0, planned = Number(ms.trials ?? cfg.trials) || 0
  if (!(completed > 0 && completed === planned)) reasons.push(`蒙特卡洛样本未完整完成（${completed}/${planned}）`)
  if (failures > 0) reasons.push(`蒙特卡洛有 ${failures} 次追迹失败，不能按可行处理`)
  if (!(robustPct >= 95)) reasons.push(`稳健良率 ${robustPct.toFixed(1)}% 低于 95% 门槛`)
  return { pass: reasons.length === 0, reasons, nominalPass, robustPct, completed, planned, failures }
}
async function feasibilityCore(args = {}) {
  const p = needProject()
  if (!p.modelPath || !p.measurements) throw new Error('先建模并完成标称仿真，再做公差与可制造性分析。')
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)))
  const spec = p.spec || {}, met = metricsFromSpec(spec), defaults = toleranceDefaults(spec)
  const config = {
    band: spec.band, assumptionPreset: defaults.preset,
    trials: Math.round(clamp(args.trials ?? 100, 5, 200)),
    seed: Math.round(clamp(args.seed ?? 20261223, 1, 2147483647)),
    eflTargetMm: Number(spec.eflMm), nyquistCyclesMm: met.nyquistCyclesMm,
    rmsLimitUm: Number(args.rmsLimitUm ?? defaults.rmsLimitUm),
    mtfNyquistMin: Number(args.mtfNyquistMin ?? defaults.mtfNyquistMin),
    eflShiftPct: Number(args.eflShiftPct ?? defaults.eflShiftPct),
    rmsDegradationPct: Number(args.rmsDegradationPct ?? defaults.rmsDegradationPct),
    mtfDropMax: Number(args.mtfDropMax ?? defaults.mtfDropMax),
    radiusMm: Number(args.radiusMm ?? defaults.radiusMm),
    centerThicknessMm: Number(args.centerThicknessMm ?? defaults.centerThicknessMm),
    airGapMm: Number(args.airGapMm ?? defaults.airGapMm),
    indexNd: Number(args.indexNd ?? defaults.indexNd),
    decenterMm: Number(args.decenterMm ?? defaults.decenterMm),
    tiltDeg: Number(args.tiltDeg ?? defaults.tiltDeg),
    sigmaLevel: Number(args.sigmaLevel ?? defaults.sigmaLevel),
    assumptions: defaults.note,
  }
  for (const k of ['eflTargetMm','nyquistCyclesMm','rmsLimitUm','mtfNyquistMin','eflShiftPct','rmsDegradationPct','mtfDropMax','radiusMm','centerThicknessMm','airGapMm','indexNd','decenterMm','tiltDeg','sigmaLevel']) {
    if (!Number.isFinite(config[k]) || config[k] <= 0) throw new Error(`可行性分析参数无效：${k}`)
  }
  state.phase = 'checking'; state.busy = true; state.lastError = ''
  state.message = `Optiland 正在做可制造性与公差分析：逐项公差灵敏度 + ${config.trials} 次蒙特卡洛（约 1–2 分钟）…`
  touch('可行性分析开始', `参数假设：R ±${config.radiusMm} mm、厚度/间隔 ±${config.centerThicknessMm}/${config.airGapMm} mm、Δn_d ±${config.indexNd}、偏心 ±${config.decenterMm} mm、倾斜 ±${config.tiltDeg}°；${config.trials} 次 MC，seed ${config.seed}`)
  try {
    await engine.call('load', { path: p.modelPath }, 60000)
    const raw = await engine.call('feasibility', config, 600000)
    p.feasibility = { ...raw, config, modelPath: p.modelPath, round: p.rounds?.length || 0 }
    if (raw.geometry && p.rawInspection) p.rawInspection = { ...p.rawInspection, geometry: raw.geometry }
    p.checks = checksFromInspection(p.rawInspection || {}, p.spec)
    p.reportPath = ''
    const s = raw.monteCarlo?.summary || {}
    const tolCheck = p.checks?.find((x) => x.name === '公差分析')
    if (tolCheck) {
      const allPass = s.completed > 0 && s.completed === s.trials && s.traceFailures === 0 && s.robustPassCount === s.completed
      tolCheck.ok = !!allPass
      tolCheck.detail = `已执行：${s.completed}/${s.trials} 次 MC 有效，稳健良率 ${Number(s.robustYieldPct || 0).toFixed(1)}%（${s.robustPassCount || 0}/${s.completed || 0}），绝对规格良率 ${Number(s.specYieldPct || 0).toFixed(1)}%；假设公差下的统计结果，不代表量产承诺。`
    }
    state.phase = 'evaluated'
    const geometryBad = raw.geometry?.isPhysicallyRealizable === false
    const geometryText = geometryBad ? `实体几何不可行（${(raw.geometry.blockingIssues || []).join('；')}），不能作为设计方案；` : ''
    state.message = `可行性分析完成：${geometryText}稳健良率 ${Number(s.robustYieldPct || 0).toFixed(1)}%（${s.robustPassCount || 0}/${s.completed || 0}），最坏半径子集 MTF 下降 ${Number(raw.linear?.mtfDropWorst || 0).toFixed(3)}（Optiland 数值结果，非 Zemax）。`
    touch('可行性分析完成', `${geometryBad ? '实体几何不可行；' : ''}RSS 预测 RMS ${raw.linear?.rmsPredictedRssUm?.toFixed?.(1) ?? '—'} µm / 最坏 ${raw.linear?.rmsPredictedWorstUm?.toFixed?.(1) ?? '—'} µm；稳健良率 ${Number(s.robustYieldPct || 0).toFixed(1)}%（95%CI ${s.robustYieldCi95Pct?.map((v) => Number(v).toFixed(1)).join('–') ?? '—'}%）；${s.traceFailures || 0} 次追迹失败`)
    remember(p); persistNow()
    return { project: p, feasibility: p.feasibility, checks: p.checks }
  } catch (e) {
    state.phase = p.measurements ? 'evaluated' : p.modelPath ? 'built' : 'error'
    state.lastError = e.message; state.message = '可行性分析失败：' + e.message; log('error', e.message); schedulePersist()
    throw e
  }
}
async function autoRedesign(p, baseArgs, initialVerdict) {
  const maxRetries = Math.max(1, Math.min(3, Math.round(Number(baseArgs.maxRetries ?? 3))))
  const c = p.theory.candidates.find((x) => x.id === p.choice.id)
  const auto = { status: 'running', maxRetries, startedAt: now(), currentAttempt: 0, attempts: [],
    initialFailure: { reasons: initialVerdict.reasons.slice(0, 8) }, message: '' }
  p.autoDesign = auto
  touch('自动返工开始', `可行性未通过，自动返回结构参数设计并优化，最多 ${maxRetries} 次；片数、材料、圆锥系数不自动改变`)
  log('info', `自动返工：可行性未通过（${initialVerdict.reasons.join('；')}）。启动第 1/${maxRetries} 次重新设计。`)
  let latestFeas = null
  for (let i = 1; i <= maxRetries; i++) {
    const plan = redesignRequest(c, p.spec, i)
    const attempt = { n: i, status: 'redesigning', startedAt: now(), plan: plan.plan.label, note: plan.plan.note, failureReasons: [] }
    auto.currentAttempt = i; auto.attempts.push(attempt)
    auto.message = `自动返工第 ${i}/${maxRetries} 次：按方案 ${plan.plan.id} 重新生成起始结构，再优化、仿真与可行性分析。`
    state.phase = 'redesigning'; state.busy = true; state.lastError = ''; state.message = auto.message
    log('info', `自动返工第 ${i}/${maxRetries} 次：${plan.plan.note}`)
    touch('自动返工 · 重新设计', `第 ${i}/${maxRetries} 次：${plan.plan.label}`)
    remember(p); persistNow()
    try {
      const versionsDir = join(p.dir, 'versions'); mkdirSync(versionsDir, { recursive: true })
      const seedPath = join(versionsDir, `redesign-${i}-seed.opt.json`)
      const raw = await engine.call('build', { ...plan.request, path: seedPath, title: p.title, notes: `DSH auto-redesign attempt ${i}: ${plan.plan.label}` }, 180000)
      p.modelPath = seedPath; p.rawInspection = raw.inspection; p.measurements = summarizeInspection(raw.inspection, p.spec)
      p.checks = checksFromInspection(raw.inspection, p.spec); p.feasibility = null; p.reportPath = ''; p.zmxPath = ''
      attempt.seedPath = seedPath
      remember(p); persistNow()
      const seedEval = await engine.call('evaluate', { maxFrequency: Math.max(50, Math.ceil(metricsFromSpec(p.spec).nyquistCyclesMm * 1.5)), mtfSamples: 256 }, 180000)
      p.measurements = normalizeEvaluation(seedEval, p.spec, p)
      if (seedEval.inspection) p.rawInspection = seedEval.inspection
      p.checks = checksFromInspection(p.rawInspection, p.spec)
      attempt.seedRmsUm = p.measurements.rmsSpotUm
      attempt.seedGeometryValid = p.rawInspection?.geometry?.isPhysicallyRealizable === true
      log('info', `自动返工 ${i}/${maxRetries} 新起始结构：RMS ${Number(attempt.seedRmsUm).toFixed(2)} µm；实体几何${attempt.seedGeometryValid ? '通过' : '不通过'}。开始局部优化…`)
      const optimized = await optimizeCore({ cycles: plan.plan.cycles, criterion: baseArgs.criterion || 'spot' })
      attempt.round = optimized.round.n
      attempt.optimizedModel = optimized.modelPath
      attempt.afterRmsUm = optimized.measurements.rmsSpotUm
      attempt.optimize = { cycles: optimized.round.cycles, before: optimized.round.before, after: optimized.round.after, meritAfter: optimized.round.meritAfter }
      log('info', `自动返工 ${i}/${maxRetries} 优化完成：RMS ${Number(attempt.afterRmsUm).toFixed(2)} µm。开始可行性分析…`)
      const feas = await feasibilityCore({ ...baseArgs, trials: baseArgs.trials ?? 100, seed: baseArgs.seed ?? 20261223 })
      latestFeas = feas
      const verdict = feasibilityVerdict(p.feasibility)
      attempt.geometryValid = p.feasibility?.geometry?.isPhysicallyRealizable === true
      attempt.blockingIssues = p.feasibility?.geometry?.blockingIssues || []
      attempt.nominal = { eflMm: p.feasibility?.nominal?.eflMm, meanRmsUm: p.feasibility?.nominal?.meanRmsUm, minMtfNyquist: p.feasibility?.nominal?.minMtfNyquist }
      attempt.robustYieldPct = Number(p.feasibility?.monteCarlo?.summary?.robustYieldPct || 0)
      attempt.robustPassCount = Number(p.feasibility?.monteCarlo?.summary?.robustPassCount || 0)
      attempt.completed = Number(p.feasibility?.monteCarlo?.summary?.completed || 0)
      attempt.failureReasons = verdict.reasons.slice(0, 8)
      attempt.finishedAt = now()
      auto.latestAttempt = i
      if (verdict.pass) {
        attempt.status = 'passed'; auto.status = 'passed'; auto.passedAttempt = i; auto.finishedAt = now()
        auto.message = `自动返工成功：第 ${i}/${maxRetries} 次重新设计通过实体几何、标称指标与假设公差预筛。`
        state.phase = 'evaluated'; state.lastError = ''; state.message = auto.message
        log('info', auto.message); touch('自动返工通过', auto.message); remember(p); persistNow()
        return { ...feas, autoDesign: auto, autoRedesign: true, verdict }
      }
      attempt.status = 'failed'
      auto.message = `自动返工第 ${i}/${maxRetries} 次仍未通过：${attempt.failureReasons.join('；')}`
      log('warn', auto.message)
      touch('自动返工 · 未通过', `第 ${i}/${maxRetries} 次：${attempt.failureReasons.join('；')}`)
    } catch (e) {
      attempt.error = e.message; attempt.status = 'failed'; attempt.finishedAt = now(); state.lastError = e.message
      log('warn', `自动返工第 ${i}/${maxRetries} 次失败：${e.message}`)
      // If optimization aborted, the engine restored the physically safe new seed.
      // Re-run feasibility on that seed so the control panel still has an explicit
      // hard-gate result rather than an empty card.
      try {
        if (p.modelPath && p.measurements) {
          const feas = await feasibilityCore({ ...baseArgs, trials: Math.min(Number(baseArgs.trials ?? 30), 30), seed: baseArgs.seed ?? 20261223 })
          latestFeas = feas
          attempt.geometryValid = p.feasibility?.geometry?.isPhysicallyRealizable === true
          attempt.afterRmsUm = p.measurements?.rmsSpotUm ?? null
          attempt.blockingIssues = p.feasibility?.geometry?.blockingIssues || []
          attempt.failureReasons = feasibilityVerdict(p.feasibility).reasons.slice(0, 8)
          if (!attempt.failureReasons.length) attempt.failureReasons = ['优化器未产出可接受结果：' + e.message]
        } else attempt.failureReasons = [e.message]
      } catch (e2) {
        attempt.failureReasons = [e.message, '后续可行性复核失败：' + e2.message]
        log('warn', `自动返工第 ${i} 次后复核失败：${e2.message}`)
      }
      auto.message = `自动返工第 ${i}/${maxRetries} 次失败：${attempt.failureReasons.join('；')}`
    }
    p.autoDesign = auto; persistNow()
  }
  auto.status = 'exhausted'; auto.finishedAt = now()
  const lastReasons = auto.attempts.at(-1)?.failureReasons || []
  auto.message = `已自动重新设计 ${maxRetries} 次，仍未通过可行性分析。请更换设计：建议重新选择初始结构、材料体系或放宽指标；当前模型不能作为可交付设计。`
  state.phase = 'needs-redesign'; state.lastError = ''; state.message = auto.message + (lastReasons.length ? ` 最后一次未通过原因：${lastReasons.join('；')}` : '')
  log('warn', state.message); touch('自动返工耗尽', state.message)
  remember(p); persistNow()
  return { ...(latestFeas || {}), project: p, feasibility: p.feasibility, checks: p.checks, autoDesign: auto, needsRedesign: true, verdict: feasibilityVerdict(p.feasibility) }
}
async function feasibility(args = {}) {
  const p = needProject()
  if (!p.modelPath || !p.measurements) throw new Error('先建模并完成标称仿真，再做公差与可制造性分析。')
  if (state.busy) throw new Error('已有 Optiland 操作正在进行，请等当前任务结束。')
  state.busy = true
  try {
    const first = await feasibilityCore(args)
    const verdict = feasibilityVerdict(p.feasibility)
    const auto = args.autoRedesign !== false && Number(args.maxRetries ?? 3) !== 0
    if (!verdict.pass && auto) return await autoRedesign(p, args, verdict)
    p.autoDesign = { status: verdict.pass ? 'passed' : 'single-failed', maxRetries: 0, startedAt: now(), finishedAt: now(), attempts: [], message: verdict.pass ? '可行性分析通过。' : '可行性未通过；本次未启用自动返工。' }
    return { ...first, autoDesign: p.autoDesign, verdict }
  } catch (e) {
    state.busy = false
    schedulePersist()
    throw e
  } finally {
    state.busy = false
    schedulePersist()
  }
}
// ── Reflective / catadioptric bridge boundary ─────────────────────────────
// Dedicated reflective solvers run outside the legacy transmission Optiland
// engine. They import validated results here; this bridge displays, stores and
// guards them, and never fabricates ray paths or optical metrics.
function atomicWrite(path, data) {
  const tmp = path + '.tmp-' + process.pid + '-' + Date.now()
  writeFileSync(tmp, data)
  renameSync(tmp, path)
}
function zmxTextFromBuffer(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le')
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2)); swapped.swap16(); return swapped.toString('utf16le')
  }
  return buf.toString('utf8').replace(/^\ufeff/, '')
}
function importReflective(body = {}) {
  const raw = body.project && typeof body.project === 'object' ? body.project : body
  const checked = validateReflectiveImport(raw)
  const p = checked.project
  const existingFile = join(projectDir(p.slug), 'project.json')
  const existing = existsSync(existingFile) ? safeParse(readFileSync(existingFile, 'utf8')) : null
  if (existing && !isReflective(existing)) throw new Error('反射项目校验失败：slug ' + p.slug + ' 已被折射项目占用；不会覆盖旧项目，请更换 slug')
  // Read/validate optional external ZMX before mutating either project or state.
  let zmxText = checked.zmxText
  if (!zmxText && checked.zmxPath) {
    if (!existsSync(checked.zmxPath)) throw new Error('反射项目校验失败：zmxPath 不存在 ' + checked.zmxPath)
    zmxText = zmxTextFromBuffer(readFileSync(checked.zmxPath))
  }
  if (zmxText) validateReflectiveZmxText(zmxText, p)
  const dir = projectDir(p.slug)
  mkdirSync(dir, { recursive: true })
  const externalReport = p.reportMarkdown || ''
  p.dir = dir; p.projectFile = join(dir, 'project.json'); p.createdAt = existing?.createdAt || now(); p.updatedAt = now()
  p.zmxPath = existing?.zmxPath || ''; p.zmxFile = existing?.zmxFile || ''
  p.reflective = { ...p.reflective, round: p.reflective.round ?? checked.zmxRound, status: p.reflective.status || 'imported' }
  if (externalReport) p.reflective.externalReportMarkdown = externalReport
  if (zmxText) {
    const sourceFile = join(dir, '.reflective-zmx-source.txt')
    atomicWrite(sourceFile, zmxText)
    p.reflective.zmxSourceFile = sourceFile
    p.reflective.zmxRound = checked.zmxRound ?? p.reflective.round
    p.reflective.zmxPending = true
  }
  p.reportPath = join(dir, 'report.md')
  p.reportMarkdown = renderReflectiveReport(p)
  // project.json is the commit marker: write companion report/source first.
  atomicWrite(p.reportPath, p.reportMarkdown)
  atomicWrite(p.projectFile, JSON.stringify(p, null, 2))
  state.project = p
  remember(p); state.phase = projectPhase(p); state.lastError = ''
  state.message = (zmxText ? '已接收反射/折反结果与待导出的 ZMX 正文。' : '已接收反射/折反计算结果，等待外部脚本提供 ZMX 正文。') +
    '项目 ' + p.slug + '（' + p.title + '）。未调用旧折射引擎。'
  log('info', state.message); touch('同步反射/折反结果', p.slug + ' · ' + p.subtype + ' · ' + p.reflective.surfaces.length + ' 面 · ' + p.reflective.sampleRays.length + ' 条真实光线示例')
  persistNow()
  return { project: p, reportMarkdown: p.reportMarkdown, reportPath: p.reportPath, created: !existing, zmxPending: !!zmxText }
}
function prepareLatestZmxPath(p) {
  const filename = latestZmxFileName(p), outPath = join(p.dir, filename), obsolete = join(p.dir, '_obsolete')
  mkdirSync(obsolete, { recursive: true })
  const archive = (f) => {
    const stamp = Date.now()
    let name = '上次导出_' + stamp + '_' + f, i = 1
    while (existsSync(join(obsolete, name))) name = '上次导出_' + stamp + '_' + (i++) + '_' + f
    renameSync(join(p.dir, f), join(obsolete, name))
  }
  for (const f of readdirSync(p.dir)) {
    if (f !== filename && f.startsWith('【最新版】') && f.endsWith('.zmx')) {
      try { archive(f) } catch {}
    }
  }
  if (existsSync(outPath)) archive(filename)
  return { filename, outPath }
}
function exportReflectiveZmx(p, body = {}) {
  if (!isReflective(p)) throw new Error('当前不是反射/折反项目')
  let text = typeof body.zmxText === 'string' ? body.zmxText : body.zmx && typeof body.zmx.text === 'string' ? body.zmx.text : ''
  if (!text) {
    const sourceFile = p.reflective?.zmxSourceFile
    if (sourceFile && existsSync(sourceFile)) text = readFileSync(sourceFile, 'utf8')
  }
  if (!text) {
    if (p.zmxPath && existsSync(p.zmxPath)) {
      return { path: p.zmxPath, filename: p.zmxFile || latestZmxFileName(p), note: '复用已导入的反射 ZMX；本插件未重新生成。', project: p }
    }
    throw new Error('还没有反射系统的 ZMX 正文。请让专用反射脚本通过 import-reflective 的 zmxText 或 export-zmx 的 zmxText 提交；旧折射导出器对此项目已禁用。')
  }
  validateReflectiveZmxText(text, p)
  const { filename, outPath } = prepareLatestZmxPath(p)
  // OpticStudio's native ZMX is UTF-16LE with a BOM. Keep the external bytes'
  // meaning; no surface remapping happens in this bridge.
  atomicWrite(outPath, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text.replace(/^\ufeff/, ''), 'utf16le')]))
  p.zmxPath = outPath; p.zmxFile = filename
  p.reflective.zmxPending = false
  state.message = '已按指定名称写出反射 ZMX：' + outPath + '（正文由外部反射脚本提交；本插件没有原生生成或追迹该反射结构）。'
  log('info', state.message); touch('导出反射 ZMX', outPath); remember(p); persistNow()
  return { path: outPath, filename, note: '外部反射脚本提交的 ZMX 正文；本插件仅校验并命名归档，不是本插件原生生成或 Zemax 追迹验收。', project: p }
}
function reflectiveReport() {
  const p = needProject()
  if (!isReflective(p)) throw new Error('当前不是反射项目')
  p.reportMarkdown = renderReflectiveReport(p)
  p.reportPath = join(p.dir, 'report.md')
  atomicWrite(p.reportPath, p.reportMarkdown)
  state.message = '已按反射/折反专用模板刷新报告；未调用旧折射模板。'
  log('info', state.message); touch('生成反射报告', p.reportPath); schedulePersist()
  return { markdown: p.reportMarkdown, path: p.reportPath }
}

async function act(action, body = {}) {
  if (typeof action !== 'string') throw new Error('缺少 action')
  if (action === 'import-reflective') return importReflective(body)
  if (action === 'create-project') return { project: createProject(body) }
  if (action === 'open-project') { openProject(body.slug); return { project: state.project } }
  if (action === 'open-folder') return openFolder(body.dir)
  if (action === 'open-reflective') return openReflectiveProject(body.slug)
  const p0 = state.project
  const LEGACY_ACTIONS = ['theory', 'choose', 'build', 'evaluate', 'optimize', 'feasibility']
  if (isReflective(p0) && LEGACY_ACTIONS.includes(action)) {
    throw new Error('当前是反射/折反项目：旧折射引擎的 ' + action + ' 已被隔离。请用专用反射脚本重算并通过 import-reflective 同步；插件不会把它改写成透射透镜或调用旧优化/公差流程。')
  }
  if (action === 'export-zmx' && isReflective(p0)) return exportReflectiveZmx(p0, body)
  if (action === 'report' && isReflective(p0)) return reflectiveReport()
  if (action === 'theory') return await doTheory(body)
  if (action === 'choose') return choose(body)
  if (action === 'build') return await build(body)
  if (action === 'evaluate') return await evaluate(body)
  if (action === 'optimize') return await optimize(body)
  if (action === 'feasibility') return await feasibility(body)
  if (action === 'export-zmx') {
    const p = needProject(); if (!p.modelPath) throw new Error('先建模才能导出 Zemax .zmx。')
    await engine.call('load', { path: p.modelPath }, 60000)
    const filename = latestZmxFileName(p)
    const outPath = join(p.dir, filename)
    // Keep the project root unambiguous (one starred latest file) without
    // destroying older bytes: move prior starred exports and any existing
    // same-name file into _obsolete first. This protects edits saved in
    // OpticStudio before a user asks the plugin to regenerate the hand-off.
    const obsolete = join(p.dir, '_obsolete'); mkdirSync(obsolete, { recursive: true })
    const archive = (dir, f) => {
      const stamp = Date.now()
      let name = `上次导出_${stamp}_${f}`, i = 1
      while (existsSync(join(obsolete, name))) name = `上次导出_${stamp}_${i++}_${f}`
      renameSync(join(dir, f), join(obsolete, name))
    }
    for (const f of readdirSync(p.dir)) {
      if (f !== filename && f.startsWith('【最新版】') && f.endsWith('.zmx')) {
        try { archive(p.dir, f) } catch {}
      }
    }
    if (existsSync(outPath)) { try { archive(p.dir, filename) } catch {} }
    const r = await engine.call('export_zmx', { path: outPath, name: p.title || p.slug }, 60000)
    p.zmxPath = r.path
    p.zmxFile = filename
    state.message = '已生成原生 Zemax .zmx：' + r.path + '（由当前 Optiland 实模型转换；请在 OpticStudio 打开核对，不是 Zemax 实测验收）。'
    log('info', state.message); touch('导出原生 ZMX', r.path); remember(p); persistNow()
    return { path: r.path, filename, text: r.text, note: r.note, project: p }
  }
  if (action === 'connect') {
    state.message = '正在连接 Optiland 数值引擎…'; state.lastError = ''
    try { await engine.call('ping', {}, 15000); const r = await engine.call('connect', {}, 45000); state.connected = true; state.message = '已连接 Optiland 数值引擎：' + (r.mode || 'Optiland') + '（未连接 Zemax ZOS-API）。'; log('info', state.message); touch('连接 Optiland', state.message); return { connected: true, ...r } }
    catch (e) { state.connected = false; state.lastError = e.message; state.message = '未连上 Optiland 引擎：' + e.message; log('error', state.message); throw e }
  }
  if (action === 'disconnect') { engine.stop(); state.connected = false; state.message = '已断开引擎（模型仍保留在 Optiland/磁盘）。'; return { connected: false } }
  if (action === 'report') { const md = renderReport(state); if (state.project) { state.project.reportPath = join(state.project.dir, 'report.md'); writeFileSync(state.project.reportPath, md, 'utf8'); persistNow() } return { markdown: md, path: state.project?.reportPath || '' } }
  if (action === 'select-project') { openProject(body.slug); return { project: state.project } }
  throw new Error('未知 action: ' + action)
}

const TOOL_SPECS = {
  status: { description: '查看 Optiland Studio 状态：当前项目、阶段、候选推荐、真实数值测量摘要。此引擎不是 Zemax ZOS-API。', input: {} },
  create_project: { description: '在已配置的光学根目录（默认 ~/Documents/Zemax/DSH）下为每个项目直接新建一个对应文件夹；工程路径以 optics_status 返回为准。', input: { slug: { type: 'string' }, title: { type: 'string' } } },
  theory: { description: '根据光学规格进行一阶理论计算并生成三种共轴定焦候选结构（自动识别波段：长波红外用 Ge/ZnSe/Ge 三片、Ge/Si 双片等；可见光 0.38–0.78 µm 用 SCHOTT 玻璃的单片、双片和经典 Cooke 三片）。可选推荐但不替用户选择；没有项目时自动创建。' , input: { slug: { type: 'string' }, title: { type: 'string' }, spec: { type: 'object' }, waveMinUm: { type: 'number' }, waveMaxUm: { type: 'number' }, eflMm: { type: 'number' }, fNumber: { type: 'number' }, halfFieldDeg: { type: 'number' }, pitchUm: { type: 'number' }, pixelsX: { type: 'number' }, pixelsY: { type: 'number' }, cooling: { type: 'string' } } },
  choose: { description: '记录用户明确选定的候选结构 ID；例如长波红外 triplet-ge-znse-ge / doublet-ge-si / singlet-ge-conic，可见光 triplet-cooke-nsk16-nf2 / doublet-nbk7-nsf11 / singlet-nbk7（以 optics_theory 返回的 id 为准）。未获用户选择禁止调用。', input: { candidateId: { type: 'string' } }, required: ['candidateId'] },
  build: { description: '把用户已选结构的理论种子写入 Optiland，保存 design.opt.json 并读取真实一阶结果。', input: {} },
  evaluate: { description: '对当前 Optiland 模型运行真实光线追迹、FFT MTF、点列图和厚度/间隔几何检查，返回曲线与指标。', input: { maxFrequency: { type: 'number' }, mtfSamples: { type: 'number' } } },
  optimize: { description: '对已批准结构执行一轮有限 cycles 局部优化，应用加工约束罚项，另存版本并重新评估 MTF/点列。仅调半径、厚度/间隔，不增删镜片、不改材料或圆锥；本轮完成后建议调用 optics_feasibility 触发闭环可行性预筛。', input: { cycles: { type: 'number' }, criterion: { type: 'string' } } },
  feasibility: { description: '对当前 Optiland 模型做实体几何硬门 + 公差可制造性分析（真实灵敏度、RSS/线性最坏预测、蒙特卡洛良率）。默认自动闭环：未通过时只在同一批准拓扑内重设曲率/中心厚/空气间隔/后截距并优化，最多3次；3次仍不通过返回 needsRedesign。公差不分波段固定：红外默认沿用历史假设（间隔等±0.05 mm、MTF≥0.3）；可见光默认更紧且显式写入 config（半径±0.01、中心厚±0.02、间隔±0.01 mm、Δn_d±0.0002、偏心±0.01 mm、倾斜±0.01°、MTF≥0.2、RMS劣化≤20%、MTF下降≤0.05），任何一项都可用参数覆盖。不是 Zemax 实测或量产承诺。', input: { trials: { type: 'number' }, seed: { type: 'number' }, rmsLimitUm: { type: 'number' }, mtfNyquistMin: { type: 'number' }, eflShiftPct: { type: 'number' }, rmsDegradationPct: { type: 'number' }, mtfDropMax: { type: 'number' }, radiusMm: { type: 'number' }, centerThicknessMm: { type: 'number' }, airGapMm: { type: 'number' }, indexNd: { type: 'number' }, decenterMm: { type: 'number' }, tiltDeg: { type: 'number' }, sigmaLevel: { type: 'number' }, autoRedesign: { type: 'boolean' }, maxRetries: { type: 'number' }, criterion: { type: 'string' } } },
  export_zmx: { description: '把当前 Optiland 实模型的表面处方转换导出成可用 OpticStudio 打开的原生顺序 .zmx（UTF-16，含光圈/视场/波长/材料）。文件直接保存在项目文件夹里，统一命名为【最新版】<项目名>_第N轮.zmx，并自动把上一份“最新版”导出归入项目 _obsolete 文件夹，保证根目录只留一份最新版且不丢旧内容；用于在 Zemax 核对，不代表 Zemax 追迹验收。', input: {} },
  report: { description: '生成并写出 Markdown 报告（需求、理论、用户选择、真实模型与仿真、优化历史、未完成项）。', input: {} },
  import_reflective: { description: '同步专用反射/折反光学脚本的计算结果（profile=reflective, schemaVersion=1）：校验表面/真实光线/结果/可行性，写入当前项目文件夹并显示专用布局与报告；绝不由旧折射引擎重算。旧折射项目的 slug 不会被覆盖。可同时提交外部脚本产生的 zmxText 供严格校验后按最新版命名导出。', input: { project: { type: 'object', description: '完整反射结果对象：slug,title,profile=reflective,subtype,reflective{...schemaVersion:1,surfaces,elements,sampleRays,checks},spec,measurements,feasibility,zmxText?。详见 docs/REFLECTIVE-CONTRACT.md。' } } },
}
const TOOLS = Object.entries(TOOL_SPECS).map(([name, d]) => ({ name: 'optics_' + name, description: d.description, inputSchema: { type: 'object', properties: d.input, ...(d.required ? { required: d.required } : {}) } }))
async function callTool(name, args) {
  const short = name.replace(/^optics_/, '')
  if (short === 'status') return publicState()
  if (short === 'create_project') return createProject(args)
  if (short === 'import_reflective') return await act('import-reflective', args)
  if (short === 'export_zmx') return await act('export-zmx', args)
  if (short === 'theory') {
    let spec = args.spec || args
    if (!args.spec) { const { slug, title, keepSelection, ...rest } = args; spec = rest }
    return await doTheory({ ...args, spec })
  }
  return await act(short, args)
}

async function httpHandler(req, res) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  try {
    if (req.method === 'GET' && req.url === '/state') { res.writeHead(200, headers); res.end(JSON.stringify(publicState())); return }
    if (req.method === 'POST' && req.url === '/action') {
      const chunks = []; let size = 0
      for await (const c of req) { size += c.length; if (size > 2_000_000) throw new Error('request too large'); chunks.push(c) }
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
      const data = await act(body.action, body)
      res.writeHead(200, headers); res.end(JSON.stringify({ ok: true, ...data, state: publicState() })); return
    }
    if (req.method === 'GET' && req.url === '/health') { res.writeHead(200, headers); res.end(JSON.stringify({ ok: true, version: VERSION })); return }
    res.writeHead(404, headers); res.end(JSON.stringify({ ok: false, error: 'not found' }))
  } catch (e) {
    state.lastError = e.message; state.message = e.message; log('error', e.message); schedulePersist()
    res.writeHead(500, headers); res.end(JSON.stringify({ ok: false, error: e.message, state: publicState() }))
  }
}
function mcpSend(obj) { process.stdout.write(JSON.stringify(obj) + '\n') }
function startMcp() {
  const rl = createInterface({ input: process.stdin })
  rl.on('line', async (line) => {
    if (!line.trim()) return
    let r; try { r = JSON.parse(line) } catch { return }
    if (r.method === 'initialize') { mcpSend({ jsonrpc: '2.0', id: r.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'optics-studio', version: VERSION } } }); return }
    if (r.id == null || r.method === 'notifications/initialized') return
    try {
      if (r.method === 'tools/list') { mcpSend({ jsonrpc: '2.0', id: r.id, result: { tools: TOOLS } }); return }
      if (r.method === 'tools/call') {
        const value = await callTool(r.params?.name, r.params?.arguments || {})
        mcpSend({ jsonrpc: '2.0', id: r.id, result: { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] } }); return
      }
      mcpSend({ jsonrpc: '2.0', id: r.id, error: { code: -32601, message: 'unknown method' } })
    } catch (e) { mcpSend({ jsonrpc: '2.0', id: r.id, result: { content: [{ type: 'text', text: 'ERROR ' + e.message }], isError: true } }) }
  })
}
function boot() {
  initStore()
  if (process.argv.includes('--mcp')) { startMcp(); return }
  createServer(httpHandler).on('error', (e) => { if (e.code === 'EADDRINUSE') { process.stderr.write(`port ${PORT} already in use\n`) } }).listen(PORT, '127.0.0.1', () => process.stdout.write(`optics-studio bridge http://127.0.0.1:${PORT}\n`))
}
boot()
