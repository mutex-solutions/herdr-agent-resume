// DSH TUI plugin: report the current top-level session to herdr-core over
// OSC 7577, so a kept terminal resumes with `dsh-tui --resume <id>`.

import { closeSync, openSync, writeSync } from 'node:fs'
import { reportSession } from './report.js'

export const name = 'herdr-agent-resume-dsh-tui'

export function writeToTerminal(sequence, write = writeSync) {
  try {
    write(1, sequence)
    return true
  } catch {
    // fall through to /dev/tty
  }
  if (process.platform !== 'win32') {
    try {
      const fd = openSync('/dev/tty', 'w')
      try {
        write(fd, sequence)
      } finally {
        closeSync(fd)
      }
      return true
    } catch {
      // no usable terminal
    }
  }
  return false
}

export function createReporter(options = {}) {
  const write = options.write ?? writeToTerminal
  const log = options.log ?? (() => {})
  const env = options.env ?? process.env
  const now = options.now ?? Date.now
  const enabled = Boolean(env.OSC7577_TOKEN && env.HC_TERMINAL_ID)
  let last = ''
  const report = (session) => {
    if (!enabled) return undefined
    try {
      if (typeof session?.seq === 'number' && session.seq <= 0) return undefined
      const sequence = reportSession(session, { ...options, now: now() })
      if (!sequence) return undefined
      const target = session.header.cwd ?? ''
      const key = `${session.id}\u0000${target}`
      if (key === last) return undefined
      if (!write(sequence)) return undefined
      last = key
      return sequence
    } catch (error) {
      log(error)
      return undefined
    }
  }
  report.enabled = enabled
  return report
}

export function apply(ctx) {
  const reporter = createReporter({
    log: (error) => {
      try {
        ctx.logger?.warn?.(`herdr-agent-resume-dsh-tui: ${error instanceof Error ? error.message : String(error)}`)
      } catch {
        // never break the host
      }
    },
  })
  if (!reporter.enabled) return
  ctx.on('session/created', (session) => reporter(session))
  ctx.on('session/event', (session) => reporter(session))
  try {
    for (const session of ctx.sessions?.list?.() ?? []) reporter(session)
  } catch {
    // a missing session store is not fatal; events still drive reporting
  }
}
