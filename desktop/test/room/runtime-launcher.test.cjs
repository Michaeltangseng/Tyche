const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const test = require('node:test')
const { createOarRuntimeAdapter, selectRoomRuntime } = require('../../src/room/runtime-adapter.cjs')
const { pidFilePath } = require('../../src/room/runtime-processes.cjs')
const { processStartTime } = require('../../src/agents/process/process-inspect.cjs')

test('selectRoomRuntime uses the registry and rejects a missing launcher', () => {
  const pi = { id: 'pi' }
  const registry = { get: id => (id === 'pi' ? pi : undefined) }
  assert.equal(selectRoomRuntime(registry, 'pi'), pi)
  assert.throws(
    () => selectRoomRuntime(registry, 'hermes'),
    error => error.code === 'ROOM_RUNTIME_UNSUPPORTED'
      && /no launcher for "hermes"/.test(error.message),
  )
})

test('adapter reports launcher ids after OAR loads', async () => {
  const adapter = createOarRuntimeAdapter({
    roomDb: { database: { prepare: () => ({ get: () => null }) } },
    repository: {},
    timeline: {},
    sessions: {},
    dispatcher: {},
    loadOar: async () => ({
      defaultRuntimes: {
        list: () => [{ id: 'claude' }, { id: 'pi' }],
        get: () => undefined,
      },
    }),
  })
  assert.equal(adapter.launchProviderIds(), null)
  for (let i = 0; i < 10 && adapter.launchProviderIds() === null; i += 1) {
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.deepEqual(adapter.launchProviderIds(), ['claude', 'pi'])
  assert.equal(adapter.hasLauncher('pi'), true)
  assert.equal(adapter.hasLauncher('hermes'), false)
})

test('stopping a run disposes the session and kills its process group', {
  skip: process.platform === 'win32',
}, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tyche-runtime-halt-'))
  const previous = process.env.LC_ALL
  process.env.LC_ALL = 'C'
  const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' })
  const events = []
  let disposeCalls = 0
  let abortCalls = 0
  const session = {
    id: 'session-1',
    events(listener) {
      this.listener = listener
      return () => { this.listener = null }
    },
    prompt() {
      return Promise.resolve({ kind: 'accepted', seq: 1 })
    },
    abort() {
      abortCalls += 1
      return Promise.resolve({ kind: 'accepted' })
    },
    dispose() {
      disposeCalls += 1
      return Promise.resolve()
    },
  }
  t.after(() => {
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
    try { child.kill('SIGKILL') } catch { /* already gone */ }
    process.env.LC_ALL = previous
    fs.rmSync(directory, { recursive: true, force: true })
  })
  await once(child, 'spawn')
  const runId = 'run-halt'
  fs.writeFileSync(pidFilePath(directory, runId), `${child.pid}\t${await processStartTime(child.pid)}\n`)
  const runtime = {
    id: 'claude',
    installation: async () => ({ kind: 'available' }),
    session: async () => session,
  }
  const adapter = createOarRuntimeAdapter({
    roomDb: { database: { prepare: () => ({ get: () => ({ revision: 1, prompt: 'be brief' }) }) } },
    repository: {
      getRole: () => ({ id: 'role-1', provider: 'claude', isCaptain: false }),
      getChat: () => ({ id: 'chat-1', roomId: 'room-1' }),
      getRoom: () => ({ id: 'room-1', workspace: directory }),
    },
    timeline: { get: () => ({ id: runId, rootMessageId: runId }) },
    sessions: {},
    dispatcher: { bindRun() {} },
    mcpFactory: async () => null,
    executables: { claude: process.execPath },
    runtimeWrapperPath: path.join(directory, 'wrapper.sh'),
    runtimeStateDir: directory,
    loadOar: async () => ({
      awaitTurnEnd: () => new Promise(() => {}),
      defaultRuntimes: {
        list: () => [runtime],
        get: id => (id === 'claude' ? runtime : undefined),
      },
    }),
  })
  const controller = new AbortController()
  const run = adapter.start({
    runId,
    chatId: 'chat-1',
    roleId: 'role-1',
    prompt: 'keep going',
    signal: controller.signal,
    onEvent: event => events.push(event),
  })
  await run.launch
  controller.abort()
  session.listener?.({ kind: 'tool_call_started', toolName: 'shell', callId: 'call-1' })
  const outcome = await run.completion
  assert.equal(outcome.status, 'stopped')
  assert.equal(disposeCalls > 0, true)
  assert.equal(abortCalls, 0)
  assert.equal(events.length, 0)
  await once(child, 'exit')
})
