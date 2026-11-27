const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { listDirectory, resolveForRead } = require('../../src/room/workdir-access.cjs')
const { createProjectSkillSync, skillAllowRoots } = require('../../src/room/project-skills.cjs')

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tyche-skill-link-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const workspace = path.join(root, 'workspace')
  const library = path.join(root, 'library', 'deck')
  const state = path.join(root, 'state')
  fs.mkdirSync(library, { recursive: true })
  fs.writeFileSync(path.join(library, 'SKILL.md'), '# deck\n')
  fs.mkdirSync(workspace, { recursive: true })
  const sync = createProjectSkillSync({ stateRoot: state, platform: 'darwin' })
  sync.sync({
    workspace,
    providers: ['codex'],
    skills: [{ id: 'shared/library/deck', name: 'deck', sourceDirectory: library }],
  })
  return {
    rootInfo: { realRoot: fs.realpathSync(workspace), caseInsensitive: false },
    allowedRoots: skillAllowRoots(sync.manifestPath, workspace),
    skillFile: fs.realpathSync(path.join(library, 'SKILL.md')),
  }
}

test('reads a managed Skill symlink that points outside the workspace', async (t) => {
  const { rootInfo, allowedRoots, skillFile } = setup(t)
  const listed = await listDirectory(rootInfo, '.codex/skills/deck', 0, {
    allowedRoots,
    fdRealPathFn: async () => path.dirname(skillFile),
  })
  assert.equal(listed.entries.some(entry => entry.name === 'SKILL.md'), true)

  const opened = await resolveForRead(rootInfo, '.codex/skills/deck/SKILL.md', {
    allowedRoots,
    fdRealPathFn: async () => skillFile,
  })
  const text = fs.readFileSync(opened.fd, 'utf8')
  fs.closeSync(opened.fd)
  assert.equal(text, '# deck\n')
})

test('rejects a symlink that is not a managed Skill', async (t) => {
  const { rootInfo } = setup(t)
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'tyche-skill-outside-'))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'nope')
  fs.symlinkSync(outside, path.join(rootInfo.realRoot, 'escape'))
  await assert.rejects(
    () => listDirectory(rootInfo, 'escape', 0, { allowedRoots: [], fdRealPathFn: async () => outside }),
    { code: 'WORKDIR_PATH_REJECTED' },
  )
})
