import assert from 'node:assert/strict'
import { test } from 'node:test'

import { base64, reportBody, reportMac, reportSequence, reportSession, resumeTarget } from '../lib/report.js'
import { createReporter } from '../lib/index.js'

const TOKEN = 'dummy-token-replace-me'

test('report body and mac match herdr-core published vectors', () => {
  const body = reportBody({
    pid: 74877,
    time: 1795543200,
    argv: ['nvim', '-S', '/home/user/.local/state/nvim/sessions/8f2c1d.vim'],
  })
  assert.equal(
    body,
    'pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt',
  )
  assert.equal(reportMac(body, TOKEN), '9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b')

  const withCwd = reportBody({ pid: 74877, time: 1795543200, argv: ['lazygit'], cwd: '/home/user/src/project' })
  assert.equal(
    withCwd,
    'pid=74877:time=1795543200:argv=bGF6eWdpdA==:cwd=L2hvbWUvdXNlci9zcmMvcHJvamVjdA==',
  )
  assert.equal(reportMac(withCwd, TOKEN), '35cb909805c380336efd3689a125acc774a9dec8422a1d21492ebec06ca758e1')
})

test('sequence is one signed OSC 7577 ending in ST', () => {
  const sequence = reportSequence({
    pid: 4242,
    time: 1795543200,
    argv: ['dsh-tui', '--resume', '8cc44844-7f24-4a3d-bdab-9de954584d21'],
    cwd: '/repo',
    token: TOKEN,
  })
  assert.match(sequence, /^\x1b\]7577;pid=4242:time=1795543200:argv=[^:]+:cwd=[^:]+:mac=[0-9a-f]{64}\x1b\\$/)
})

test('invalid or unsafe report fields are rejected', () => {
  assert.equal(reportSequence({ pid: 1, time: 1, argv: ['dsh-tui', 'bad\narg'], token: TOKEN }), undefined)
  assert.equal(reportSequence({ pid: 1, time: 1, argv: ['dsh-tui'], cwd: 'relative', token: TOKEN }), undefined)
  assert.equal(reportSequence({ pid: 1, time: 1, argv: ['dsh-tui'], cwd: '/bad\ncwd', token: TOKEN }), undefined)
  assert.equal(reportSequence({ pid: 1, time: 1, argv: ['dsh-tui'], token: '' }), undefined)
  assert.equal(base64('x'), 'eA==')
})

test('only durable top-level DSH sessions are resume targets', () => {
  const session = {
    id: 'abc',
    seq: 3,
    header: { id: 'abc', cwd: '/repo', origin: undefined, delegationDepth: 0 },
  }
  assert.deepEqual(resumeTarget(session), { id: 'abc', cwd: '/repo' })
  assert.equal(resumeTarget({ ...session, header: { ...session.header, origin: 'subagent' } }), undefined)
  assert.equal(resumeTarget({ ...session, header: { ...session.header, origin: 'side' } }), undefined)
  assert.equal(resumeTarget({ ...session, header: { ...session.header, delegationDepth: 1 } }), undefined)
  assert.equal(reportSession({ ...session, seq: 0 }, { env: { OSC7577_TOKEN: TOKEN, HC_TERMINAL_ID: 't1' }, pid: 7, now: 1000 }), undefined)
  assert.equal(reportSession(session, { env: { OSC7577_TOKEN: '', HC_TERMINAL_ID: 't1' }, pid: 7, now: 1000 }), undefined)
})

test('reporter writes once per session and folder and ignores subagents', () => {
  const written = []
  const env = { OSC7577_TOKEN: TOKEN, HC_TERMINAL_ID: 't1' }
  const report = createReporter({ env, pid: 4242, now: () => 1795543200 * 1000, write: (seq) => (written.push(seq), true) })
  const main = { id: 'abc', seq: 2, header: { cwd: '/repo', delegationDepth: 0 } }
  const sub = { id: 'sub', seq: 2, header: { cwd: '/repo', origin: 'subagent', delegationDepth: 1 } }
  assert.equal(report.enabled, true)
  report(main)
  report(main)
  report(sub)
  assert.equal(written.length, 1)
  report({ ...main, id: 'def' })
  assert.equal(written.length, 2)
  assert.equal(report({ ...main, id: 'def' }), undefined)
  report(main)
  assert.equal(written.length, 3)

  const disabled = createReporter({ env: { HC_TERMINAL_ID: 't1' }, pid: 1, write: () => { throw new Error('must not write') } })
  assert.equal(disabled.enabled, false)
  assert.equal(disabled(main), undefined)
})
