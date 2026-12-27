// Pure OSC 7577 resume-report helpers for the DSH TUI plugin.
// Wire format: herdr-core crates/herdr-core/src/resume/protocol.rs.

import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

export function base64(value) {
  return Buffer.from(value, 'utf8').toString('base64')
}

export function reportMac(body, token) {
  return createHash('sha256').update(`${body}:${token}`).digest('hex')
}

export function reportBody({ pid, time, argv, cwd }) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0xffffffff) return undefined
  if (!Number.isSafeInteger(time) || time < 0) return undefined
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 64) return undefined
  if (!argv.every(arg => typeof arg === 'string' && !CONTROL.test(arg))) return undefined
  const first = argv[0]
  if (!first || (first.includes('/') && !isAbsolute(first))) return undefined
  let body = `pid=${pid}:time=${time}:argv=${argv.map(base64).join(',')}`
  if (cwd !== undefined && cwd !== null && cwd !== '') {
    if (typeof cwd !== 'string' || CONTROL.test(cwd) || !isAbsolute(cwd)) return undefined
    body += `:cwd=${base64(cwd)}`
  }
  return body
}

export function reportSequence({ pid, time, argv, cwd, token }) {
  if (typeof token !== 'string' || token.length === 0) return undefined
  const body = reportBody({ pid, time, argv, cwd })
  if (body === undefined) return undefined
  return `\x1b]7577;${body}:mac=${reportMac(body, token)}\x1b\\`
}

export function isTopLevelSession(session) {
  const header = session?.header
  if (header === null || typeof header !== 'object') return false
  if (header.origin === 'subagent' || header.origin === 'side') return false
  return (header.delegationDepth ?? 0) === 0
}

// The session id and folder to put in `dsh-tui --resume <id>`.
export function resumeTarget(session, fallbackCwd = process.cwd()) {
  if (!isTopLevelSession(session)) return undefined
  const id = typeof session.id === 'string' ? session.id : String(session.header.id ?? '')
  if (id === '' || CONTROL.test(id)) return undefined
  const reported = session.header.cwd
  const cwd = typeof reported === 'string' && reported !== '' ? reported : fallbackCwd
  if (typeof cwd !== 'string' || CONTROL.test(cwd) || !isAbsolute(cwd)) return undefined
  return { id, cwd }
}

export function reportSession(session, options = {}) {
  const { env = process.env, pid = process.pid, now = Date.now(), token = env.OSC7577_TOKEN, fallbackCwd = process.cwd() } = options
  if (!token || !env.HC_TERMINAL_ID) return undefined
  if (typeof session?.seq === 'number' && session.seq <= 0) return undefined
  const target = resumeTarget(session, fallbackCwd)
  if (target === undefined) return undefined
  return reportSequence({
    pid,
    time: Math.floor(now / 1000),
    argv: ['dsh-tui', '--resume', target.id],
    cwd: target.cwd,
    token,
  })
}
