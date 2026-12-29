import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'
import { resolveNode } from './runtime.mjs'

export const name = 'optics-studio'
// These services are supplied by the desktop/web host. We register tools ourselves:
// the host does not expose @deepseek-ai/dsh-mcp-client or dsh-skill-filesystem to link: plugins.
export const inject = ['webServer', 'systemPrompt', 'tools']
const BRIDGE = fileURLToPath(new URL('./bridge.mjs', import.meta.url))
const API = '/api/dsh-optics-studio'
const HOME = homedir()
const DEFAULT_WORKDIR = join(HOME, 'Documents', 'Zemax', 'DSH')
const DEFAULT_STATE_DIR = process.env.DSH_OPTICS_STATE_DIR || join(HOME, '.dsh', 'optics-studio', 'state')
const LOG = process.env.DSH_OPTICS_LOG_FILE || join(HOME, '.dsh', 'optics-studio', 'optics-boot.log')

export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  opticsDir: z.string().default('').volatile(),
  workDir: z.string().default('').volatile(),
  stateDir: z.string().default('').volatile(),
  httpPort: z.number().min(1024).max(65535).default(39031).volatile(),
  toolCallTimeoutMs: z.number().min(5000).max(1800000).default(600000).volatile(),
})

function plain(v) { return v && typeof v === 'object' && typeof v.get === 'function' ? v.get() : v }
function text(v, fallback) { const x = plain(v); return typeof x === 'string' && x.trim() ? x.trim() : fallback }
function num(v, fallback) { const x = plain(v); return typeof x === 'number' && Number.isFinite(x) ? x : fallback }
function debug(line) { try { mkdirSync(dirname(LOG), { recursive: true }); appendFileSync(LOG, new Date().toISOString() + ' ' + line + '\n') } catch {} }
function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}
async function readBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (Buffer.byteLength(Buffer.concat(chunks)) > 2_000_000) throw new Error('request too large')
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
}

const TOOL_SPECS = {
  status: { description: '查看光学系统设计（Optiland 引擎）状态：当前项目、阶段、候选推荐、真实数值测量摘要。不是 Zemax ZOS-API 的结果。', input: {} },
  create_project: { description: '在已配置的光学根目录下为每个项目直接新建一个同名文件夹（默认 ~/Documents/Zemax/DSH）；返回保存路径。', input: { slug: { type: 'string' }, title: { type: 'string' } } },
  theory: { description: '在已检索成熟设计并完成应用光学一阶手算/校核后，进行一阶理论计算并生成候选结构（自动识别红外/可见光波段；可见光使用 SCHOTT 玻璃和经典 Cooke 三片种子）；给出明确推荐但不替用户选择。没有项目时自动创建。', input: { slug: { type: 'string' }, title: { type: 'string' }, spec: { type: 'object' }, waveMinUm: { type: 'number' }, waveMaxUm: { type: 'number' }, eflMm: { type: 'number' }, fNumber: { type: 'number' }, halfFieldDeg: { type: 'number' }, pitchUm: { type: 'number' }, pixelsX: { type: 'number' }, pixelsY: { type: 'number' }, cooling: { type: 'string' } } },
  choose: { description: '记录用户明确选定的候选结构 ID。可见光例：triplet-cooke-nsk16-nf2 / doublet-nbk7-nsf11 / singlet-nbk7；红外例：triplet-ge-znse-ge / doublet-ge-si / singlet-ge-conic，具体以 optics_theory 返回 ID 为准。未获用户选择不得调用。', input: { candidateId: { type: 'string' } }, required: ['candidateId'] },
  build: { description: '把用户已选结构的种子写入 Optiland，保存 design.opt.json 并读取真实一阶结果。', input: {} },
  evaluate: { description: '对当前 Optiland 模型运行真实光线追迹、FFT MTF、点列图和厚度/间隔几何检查。', input: { maxFrequency: { type: 'number' }, mtfSamples: { type: 'number' } } },
  optimize: { description: '对已批准结构执行一轮有限 cycles 的真实局部优化，自动应用加工约束罚项，另存版本并重新评估 MTF/点列。仅调半径和厚度/间隔，不改镜片数/材料；报告须如实说明是否达标。', input: { cycles: { type: 'number' }, criterion: { type: 'string' } } },
  feasibility: { description: '对当前 Optiland 模型做实体可制造性与公差可行性分析：全口径局部厚度/相邻曲面矢高硬门一票否决，再做真实灵敏度、RSS/线性最坏预测、蒙特卡洛良率与自动返工。红外默认沿用历史公差；可见光默认使用更紧样机公差、MTF≥0.2，详见配置；所有公差限与判据可用参数覆盖。非 Zemax 实测，非量产承诺。', input: { trials: { type: 'number' }, seed: { type: 'number' }, rmsLimitUm: { type: 'number' }, mtfNyquistMin: { type: 'number' }, eflShiftPct: { type: 'number' }, rmsDegradationPct: { type: 'number' }, mtfDropMax: { type: 'number' }, radiusMm: { type: 'number' }, centerThicknessMm: { type: 'number' }, airGapMm: { type: 'number' }, indexNd: { type: 'number' }, decenterMm: { type: 'number' }, tiltDeg: { type: 'number' }, sigmaLevel: { type: 'number' }, autoRedesign: { type: 'boolean' }, maxRetries: { type: 'number' } } },
  export_zmx: { description: '把当前 Optiland 实模型导出成可直接用 OpticStudio 打开的原生顺序 .zmx（UTF-16，含光阑/视场/波长/材料）。文件保存在项目目录并统一命名为【最新版】<项目名>_第N轮.zmx（无轮次用_基线版）；上一份“最新版”导出自动归入项目 _obsolete 文件夹，根目录只留一份最新版且保留旧字节；用于在 Zemax 里核对，不代表 Zemax 追迹验收。', input: {} },
  report: { description: '生成并写出 Markdown 报告：需求与假设、理论、选择、当前真实模型与指标、优化历史、可制造性与未完成项。', input: {} },
  import_reflective: { description: '同步专用反射/折反光学脚本的结果（profile=reflective, schemaVersion=1）：校验反射面/真实光线/指标/可行性后写入项目文件夹，并展示反射专用布局、结果、可行性、报告；旧折射引擎被隔离，不会重算。可附外部脚本提供的 zmxText，经反射面校验后按【最新版】命名导出。', input: { project: { type: 'object', description: '完整反射结果对象；字段见 docs/REFLECTIVE-CONTRACT.md' } } },
}

// Link-installed plugins resolve a local identity `defineTool` shim, so nothing
// compiles the author-facing parameter DSL into JSON Schema anymore. Passing the raw
// property map to the host makes keys such as `title` look like JSON Schema keywords
// and providers reject the tool definition. Build the object-rooted JSON Schema
// explicitly here, independent of which `defineTool` the linker happens to resolve.
function schemaNode(node) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return node
  const out = { ...node }
  if (out.type === 'object') {
    if (out.additionalProperties === undefined) out.additionalProperties = true
    if (out.properties && typeof out.properties === 'object') {
      out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, schemaNode(v)]))
    }
  }
  if (out.items !== undefined) out.items = schemaNode(out.items)
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    if (Array.isArray(out[key])) out[key] = out[key].map(schemaNode)
  }
  return out
}

function buildTool(options) {
  const input = options.parameters && typeof options.parameters === 'object' ? options.parameters : {}
  const properties = {}
  const required = []
  for (const [key, value] of Object.entries(input)) {
    if (key === 'required' && Array.isArray(value)) continue
    properties[key] = schemaNode(value)
    if (value && typeof value === 'object' && value.required === true) {
      delete properties[key].required
      required.push(key)
    }
  }
  if (Array.isArray(input.required)) {
    for (const key of input.required) if (typeof key === 'string' && Object.hasOwn(properties, key) && !required.includes(key)) required.push(key)
  }
  const parameters = { type: 'object', properties, ...(required.length ? { required } : {}) }
  return { ...options, parameters }
}

export function apply(ctx, config) {
  const active = () => {
    const value = plain(config)
    const out = {}
    if (value && typeof value === 'object') for (const key of Object.keys(value)) out[key] = plain(value[key])
    return out
  }
  const port = () => num(active().httpPort, 39031)
  const root = async (path, options = {}) => {
    const timeout = options.timeout ?? num(active().toolCallTimeoutMs, 600000)
    const r = await fetch(`http://127.0.0.1:${port()}${path}`, { ...options, signal: AbortSignal.timeout(timeout) })
    const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))
    if (!r.ok) throw new Error(data.error || `服务返回 HTTP ${r.status}`)
    return data
  }

  // Own the bridge lifecycle. bridge.mjs is dependency-free and serves both the
  // tools and the native DSH panel, so there is no external MCP transport to load.
  let child
  const startBridge = () => {
    if (child && child.exitCode === null) return
    const cfg = active()
    const env = {
      ...process.env,
      DSH_OPTICS_DIR: text(cfg.opticsDir, ''),
      DSH_OPTICS_WORKDIR: text(cfg.workDir, DEFAULT_WORKDIR),
      DSH_OPTICS_STATE_DIR: text(cfg.stateDir, DEFAULT_STATE_DIR),
      DSH_OPTICS_HTTP_PORT: String(num(cfg.httpPort, 39031)),
      DSH_OPTICS_ENGINE: fileURLToPath(new URL('./optics-engine.mjs', import.meta.url)),
    }
    child = spawn(resolveNode(), [BRIDGE], { env, cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    child.stdout.on('data', d => debug('bridge out ' + String(d).trim()))
    child.stderr.on('data', d => debug('bridge err ' + String(d).trim()))
    child.on('error', e => debug('bridge spawn error ' + e.stack))
    child.on('exit', (code, signal) => debug(`bridge exit code=${code} signal=${signal}`))
    debug(`bridge spawned pid=${child.pid} port=${env.DSH_OPTICS_HTTP_PORT}`)
  }
  startBridge()
  ctx.effect(() => () => {
    try { if (child && child.exitCode === null) child.kill() } catch {}
    debug('bridge stopped with plugin dispose')
  }, 'optics-studio: bridge')

  // Register tools directly with the Cordis tools service.
  const textRender = (args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
  {
    const disposers = []
    for (const [short, spec] of Object.entries(TOOL_SPECS)) {
      disposers.push(ctx.tools.register(buildTool({
        name: 'optics_' + short,
        description: spec.description,
        parameters: { ...spec.input, ...(Array.isArray(spec.required) ? { required: spec.required } : {}) },
        // DSH 0.3 requires a real JSON Schema here (not the old `type: 'json'` shorthand).
        output: { schema: { type: 'object', additionalProperties: true }, render: textRender },
        isConcurrencySafe: () => short === 'status' || short === 'report',
        async execute(args = {}) {
          startBridge()
          if (short === 'status') return await root('/state', { timeout: 5000 })
          const action = short === 'create_project' ? 'create-project' : short === 'import_reflective' ? 'import-reflective' : short === 'export_zmx' ? 'export-zmx' : short
          return await root('/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...args, action }), timeout: num(active().toolCallTimeoutMs, 600000) })
        },
      })))
    }
    debug('registered tools: ' + Object.keys(TOOL_SPECS).map(n => 'optics_' + n).join(', '))
    ctx.effect(() => () => { for (const d of disposers.splice(0)) { try { d() } catch {} } }, 'optics-studio: tools')
  }

  const routes = [
    {
      kind: 'exact', method: 'GET', path: API + '/state',
      handler: async (req, res) => {
        try { send(res, 200, await root('/state', { timeout: 4000 })) }
        catch (e) { send(res, 200, { phase: 'offline', connected: false, message: 'Optiland 桥接服务尚未启动：' + e.message, projects: [], logs: [] }) }
      },
    },
    {
      kind: 'exact', method: 'POST', path: API + '/action',
      handler: async (req, res) => {
        try {
          startBridge()
          const body = await readBody(req)
          const r = await fetch(`http://127.0.0.1:${port()}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(460000) })
          send(res, r.status, await r.json())
        } catch (e) { send(res, 502, { ok: false, error: e.message }) }
      },
    },
  ]
  ctx.effect(() => routes.map(r => ctx.webServer.register(r)), 'optics-studio: routes')
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'optics-studio', order: 160,
    text: [
      '## 光学系统设计 · Optiland 光学设计台 (dsh-optics-studio)',
      '用户要求光学系统设计时使用 optics_* 工具。强制流程：整理需求与假设 -> 先上网检索成熟设计/专利并记录可核验来源 -> 用应用光学公式自行计算一阶结构、材料/偏折分配与初始半径/厚度，并先核对 EFL、F/#、BFL、像高、几何可行性 -> optics_theory 计算几种候选并明确推荐 -> 等用户选定 -> optics_choose -> optics_build -> optics_evaluate -> 分轮 optics_optimize -> optics_feasibility（可制造性与公差）-> optics_report。理论计算未达到一阶目标前不得开始正式建模；不能把论文/专利参数原样搬来冒充自己的设计，也不能跳过用户选型或编造结果。',
      '本插件当前用 Optiland 0.7 数值引擎，不是 Zemax ZOS-API，不生成 .zos；结果与报告必须写“Optiland 数值结果”，不得称为 Zemax 实测。可用 optics_export_zmx 导出原生 ZMX，让用户认准项目目录里唯一突出命名的【最新版】<项目名>_第N轮.zmx 直接在 OpticStudio 打开核对；不要引导手工整表粘贴。',
      '仅调已批准结构内的半径、厚度与间隔；镜片数、材料、圆锥系数固定。增删镜片、拆合胶合、新增非球面/换材料体系须先经用户明确同意，再扩展结构并做新基线。每轮同时看 MTF/点列和可制造性；未达标就如实说未达标；仿真/优化失败时回到理论或更可靠的成熟起始结构，不在坏种子上空转。可行性的第一道门是实体几何：按全口径局部厚度和相邻曲面矢高查穿模/负间隙，穿模一票否决、不得交付；只有通过后才看公差真实数值（灵敏度、最坏/RSS、蒙特卡洛良率），其公差限是假设，不能称量产承诺；未执行的热分析/无热化、镀膜、冷反射等不得声称完成。',
      '面板“光学系统设计”为白底界面，有实时进度、需求/方案/优化/可行性/报告页与操作历史；最终交付含 .opt.json、report.md、来源清单、理论手算、真实指标、可制造性与公差结果和理论说明。详细方法见插件内置 skill optics-studio-design。',
    ].join('\n'),
  }), 'optics-studio: prompt')
  debug('apply completed')
}
