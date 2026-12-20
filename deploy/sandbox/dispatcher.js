/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 代码沙箱执行服务（sidecar dispatcher）——逐字执行 server 下发的脚本，无模型参与。
 * 安全分层：容器边界（主：只读 rootfs / 非 root / internal 网络 / 资源限额）
 * + bubblewrap 内核沙箱（纵深：unshare-net 断网 + unshare-pid，可用则叠加、不可用降级直跑）。
 * 无持久状态：脚本经 stdin 传入不落盘，产物仅 stdout/stderr（32KB 截断）。
 */
'use strict'

const http = require('node:http')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')

const PORT = Number(process.env.PORT || 3081)
const TOKEN = process.env.AI_SANDBOX_TOKEN || ''
const MAX_TIMEOUT_MS = 30_000
const MAX_SCRIPT_CHARS = 64_000
const MAX_BODY_CHARS = 96_000
const MAX_OUTPUT_CHARS = 32_000
const REQUEST_TIMEOUT_MS = 60_000
const LANGUAGES = new Set(['bash', 'node'])

// 最小执行环境：不透传容器 env（防敏感配置经环境变量泄漏给脚本进程）
const CHILD_ENV = { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', HOME: '/tmp', LANG: 'C.UTF-8' }

/** bubblewrap 可用性：启动时探测一次（user namespace / unshare 被容器运行时禁用时降级直跑，容器层兜底） */
let bwrapAvailable = false

function detectBwrap() {
  return new Promise((resolve) => {
    const child = spawn('bwrap', [
      '--unshare-net', '--unshare-pid', '--die-with-parent', '--new-session',
      '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
      '/bin/true',
    ], { env: CHILD_ENV, stdio: 'ignore', timeout: 5000 })
    child.on('close', code => resolve(code === 0))
    child.on('error', () => resolve(false))
  })
}

function truncate(text) {
  if (text.length <= MAX_OUTPUT_CHARS)
    return { value: text, truncated: false }
  return { value: `${text.slice(0, MAX_OUTPUT_CHARS)}\n…[输出已截断]`, truncated: true }
}

/** 在沙箱中执行脚本：根只读 + /tmp 一次性 tmpfs + 断网；脚本经 stdin 传入不落盘 */
function executeScript(script, language, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now()
    let argv
    if (bwrapAvailable) {
      argv = [
        'bwrap',
        '--unshare-net', '--unshare-pid', '--die-with-parent', '--new-session',
        '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
        '--chdir', '/tmp',
      ]
      if (language === 'bash')
        argv.push('bash', '-s')
      else
        argv.push('node')
    }
    else {
      argv = language === 'bash' ? ['bash', '-s'] : ['node']
    }

    // detached + 独立进程组：超时可整组击杀（bwrap 与脚本子孙一并回收）
    const child = spawn(argv[0], argv.slice(1), {
      cwd: bwrapAvailable ? undefined : '/tmp',
      env: CHILD_ENV,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    })

    let stdout = ''
    let stderr = ''
    let killed = false
    const timer = setTimeout(() => {
      killed = true
      try {
        process.kill(-child.pid, 'SIGKILL')
      }
      catch {
        child.kill('SIGKILL')
      }
    }, timeoutMs)

    child.stdout.on('data', chunk => {
      if (stdout.length < MAX_OUTPUT_CHARS + 1)
        stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', chunk => {
      if (stderr.length < MAX_OUTPUT_CHARS + 1)
        stderr += chunk.toString('utf8')
    })

    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ exitCode: 127, stdout: '', stderr: `进程启动失败：${err.message}`, durationMs: Date.now() - started, truncated: false })
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      const out = truncate(stdout)
      const errText = truncate(stderr)
      const timedOut = killed || signal === 'SIGKILL'
      if (timedOut && errText.value)
        errText.value += `\n[脚本执行超时（${timeoutMs}ms），已强制终止]`
      resolve({
        exitCode: timedOut ? 124 : code ?? 1,
        stdout: out.value,
        stderr: errText.value,
        durationMs: Date.now() - started,
        truncated: out.truncated || errText.truncated,
      })
    })

    child.stdin.end(script, 'utf8')
  })
}

/** Bearer 恒等比对（防时序侧信道），未配置令牌时服务拒绝一切执行 */
function authorized(req) {
  if (!TOKEN)
    return false
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer '))
    return false
  const given = Buffer.from(header.slice(7), 'utf8')
  const expected = Buffer.from(TOKEN, 'utf8')
  return given.length === expected.length && timingSafeEqual(given, expected)
}

function timingSafeEqual(a, b) {
  let diff = 0
  for (let i = 0; i < a.length; i++)
    diff |= a[i] ^ b[i]
  return diff === 0
}

function respond(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(body)
}

const server = http.createServer((req, res) => {
  if (req.method !== 'POST' || req.url !== '/execute') {
    respond(res, 404, { error: 'not found' })
    return
  }
  if (!authorized(req)) {
    respond(res, 401, { error: 'unauthorized' })
    return
  }

  let body = ''
  let overflow = false
  req.on('data', (chunk) => {
    body += chunk.toString('utf8')
    if (body.length > MAX_BODY_CHARS) {
      overflow = true
      req.destroy()
    }
  })
  req.on('error', () => {})
  req.on('end', () => {
    if (overflow) {
      respond(res, 413, { error: 'payload too large' })
      return
    }
    let parsed
    try {
      parsed = JSON.parse(body)
    }
    catch {
      respond(res, 400, { error: 'invalid json' })
      return
    }
    const script = typeof parsed.script === 'string' ? parsed.script : ''
    const language = typeof parsed.language === 'string' ? parsed.language : ''
    const timeoutMs = Number(parsed.timeoutMs)
    if (!script.trim() || !LANGUAGES.has(language)) {
      respond(res, 400, { error: 'script 与 language 必填且语言受白名单限制' })
      return
    }
    if (script.length > MAX_SCRIPT_CHARS) {
      respond(res, 413, { error: `脚本超出长度上限（${MAX_SCRIPT_CHARS} 字符）` })
      return
    }
    const safeTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? Math.min(Math.floor(timeoutMs), MAX_TIMEOUT_MS)
      : MAX_TIMEOUT_MS

    executeScript(script, language, safeTimeout).then((result) => {
      respond(res, 200, result)
    }).catch(() => {
      respond(res, 500, { error: '执行器内部错误' })
    })
  })
})

// 慢速连接防御：请求级超时 + 服务端 socket 空闲回收
server.requestTimeout = REQUEST_TIMEOUT_MS
server.headersTimeout = 10_000
server.keepAliveTimeout = 5000

async function main() {
  bwrapAvailable = await detectBwrap()
  server.listen(PORT, '0.0.0.0', () => {
    // eslint-disable-next-line no-console -- sidecar 独立进程，不经过 Nest Logger 体系
    console.log(`[sandbox] listening on :${PORT}, bubblewrap=${bwrapAvailable ? 'enabled' : 'unavailable (container-boundary only)'}`)
  })
}

main()
