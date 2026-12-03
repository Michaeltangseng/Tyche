/**
 * Runtime PID records for crash recovery.
 *
 * OAR spawns the native CLI itself, outside Tyche's managed-spawn /
 * process-registry. An OAR session normally disposes its process; a hard crash
 * leaves the detached process group behind. The runtime wrapper writes
 * <pid>\t<ps lstart> before exec, and sweepRuntimeProcesses() at the next
 * startup kills only a group whose recorded identity still matches.
 */
const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

const inspect = require('../agents/process/process-inspect.cjs')

const execFileAsync = promisify(execFile)
const EXEC_OPTIONS = Object.freeze({ encoding: 'utf8', maxBuffer: 1024 * 1024 })

function psInC(file, args, options = {}) {
  return execFileAsync(file, args, {
    ...options,
    env: { ...process.env, LC_ALL: 'C' },
  })
}

function pidFilePath(directory, runId) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw new TypeError('ROOM_RUNTIME_STATE_DIRECTORY_MUST_BE_ABSOLUTE')
  }
  if (typeof runId !== 'string' || !/^[A-Za-z0-9._-]+$/.test(runId)) {
    throw new TypeError('ROOM_RUNTIME_RUN_ID_INVALID')
  }
  return path.join(directory, `${runId}.pid`)
}

function removeRuntimePid({ directory, runId }) {
  try {
    fs.rmSync(pidFilePath(directory, runId), { force: true })
  } catch { /* cleanup is best effort */ }
}

async function stopRecordedProcess(file, { kill = process.kill, inspectFn = inspect, warn = () => {} } = {}) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { killed: false, removed: false, skipped: false }
  }
  const tab = text.indexOf('\t')
  const pid = Number.parseInt((tab < 0 ? text : text.slice(0, tab)).trim(), 10)
  const recordedStart = tab < 0 ? '' : text.slice(tab + 1).trim()
  if (!Number.isInteger(pid) || pid <= 0 || recordedStart === '') {
    fs.rmSync(file, { force: true })
    return { killed: false, removed: true, skipped: false }
  }

  const currentStart = await inspectFn.processStartTime(pid, { execFileFn: psInC }).catch(() => null)
  if (currentStart === null) {
    // The launcher may have exec'd/exited while its children stayed in the
    // process group. The group id is the recorded PID; kill it if it still
    // has members, otherwise only forget the stale file.
    let groupAlive = true
    try {
      groupAlive = !inspectFn.groupEmpty(pid, { killFn: kill })
    } catch {
      groupAlive = false
    }
    let killed = false
    if (groupAlive) {
      try {
        kill(-pid, 'SIGKILL')
        killed = true
      } catch { /* the group is already gone */ }
    }
    fs.rmSync(file, { force: true })
    return { killed, removed: true, skipped: groupAlive && !killed }
  }

  if (currentStart !== recordedStart) {
    // The PID now belongs to another process; never signal it.
    fs.rmSync(file, { force: true })
    return { killed: false, removed: true, skipped: true }
  }

  let pgid = pid
  try {
    pgid = await inspectFn.processGroupOf(pid) ?? pid
  } catch { /* fall back to the recorded PID as the group */ }
  let killed = false
  try {
    kill(-pgid, 'SIGKILL')
    killed = true
  } catch {
    try {
      kill(pid, 'SIGKILL')
      killed = true
    } catch {
      killed = false
    }
  }
  if (!killed) warn(`could not stop runtime process ${pid} from ${path.basename(file)}`)
  fs.rmSync(file, { force: true })
  return { killed, removed: true, skipped: !killed }
}

async function stopRuntimeProcess({
  directory,
  runId,
  kill = process.kill,
  inspectFn = inspect,
  warn = () => {},
} = {}) {
  if (process.platform === 'win32') return { killed: false, unsupported: true }
  const file = pidFilePath(directory, runId)
  if (!fs.existsSync(file)) return { killed: false, removed: false, skipped: false }
  return stopRecordedProcess(file, { kill, inspectFn, warn })
}

async function sweepRuntimeProcesses({
  directory,
  kill = process.kill,
  inspectFn = inspect,
  warn = () => {},
} = {}) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw new TypeError('ROOM_RUNTIME_STATE_DIRECTORY_MUST_BE_ABSOLUTE')
  }
  if (!fs.existsSync(directory)) return { killed: 0, removed: 0, skipped: 0 }
  if (process.platform === 'win32') {
    // The POSIX wrapper/process-group path is not implemented on Windows yet.
    return { killed: 0, removed: 0, skipped: 0, unsupported: true }
  }

  let killed = 0
  let removed = 0
  let skipped = 0
  for (const name of fs.readdirSync(directory)) {
    if (!name.endsWith('.pid')) continue
    const result = await stopRecordedProcess(path.join(directory, name), { kill, inspectFn, warn })
    if (result.killed) killed += 1
    if (result.removed) removed += 1
    if (result.skipped) skipped += 1
  }
  return { killed, removed, skipped }
}

module.exports = { pidFilePath, removeRuntimePid, stopRuntimeProcess, sweepRuntimeProcesses }
