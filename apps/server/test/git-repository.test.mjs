import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import {
  getGitBlame,
  getGitCommit,
  getGitDiff,
  inspectGitRepository,
  listGitCommits,
  listGitFileHistory,
  listGitRefs,
} from '../src/core/git-repository.mjs'

const execFileAsync = promisify(execFile)

async function git(root, ...args) {
  await execFileAsync('git', ['-C', root, ...args], { windowsHide: true })
}

test('inspects a repository without changing it and returns diffs, refs, and history', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sageweave-git-'))
  t.after(async () => rm(root, { recursive: true, force: true }))

  await mkdir(path.join(root, 'src'))
  await git(root, 'init', '-q')
  await git(root, 'config', 'user.email', 'tests@sageweave.local')
  await git(root, 'config', 'user.name', 'SageWeave Tests')
  await writeFile(path.join(root, 'src', 'app.ts'), 'export const answer = 41\n')
  await git(root, 'add', 'src/app.ts')
  await git(root, 'commit', '-qm', 'Initial application')
  await git(root, 'tag', 'v0.1.0')

  await writeFile(path.join(root, 'src', 'app.ts'), 'export const answer = 42\n')
  await writeFile(path.join(root, 'src', 'new-file.ts'), 'export const fresh = true\n')

  const overview = await inspectGitRepository(root)
  assert.equal(overview.repository.isRepository, true)
  assert.equal(overview.summary.total, 2)
  assert.equal(overview.summary.untracked, 1)
  assert.ok(overview.changes.some((change) => change.path === 'src/app.ts' && change.kind === 'modified'))
  assert.ok(overview.changes.some((change) => change.path === 'src/new-file.ts' && change.kind === 'untracked'))

  const diff = await getGitDiff(root, 'src/app.ts', 'working')
  assert.match(diff.content, /-export const answer = 41/)
  assert.match(diff.content, /\+export const answer = 42/)
  const untracked = await getGitDiff(root, 'src/new-file.ts', 'working')
  assert.equal(untracked.isUntracked, true)
  assert.match(untracked.content, /\+export const fresh = true/)
  assert.deepEqual((await getGitBlame(root, 'src/new-file.ts')).lines, [])

  const commits = await listGitCommits(root, 10)
  assert.equal(commits.length, 1)
  assert.equal(commits[0].subject, 'Initial application')
  const detail = await getGitCommit(root, commits[0].hash)
  assert.equal(detail.files[0].path, 'src/app.ts')
  assert.equal((await listGitFileHistory(root, 'src/app.ts', 10))[0].subject, 'Initial application')
  assert.equal((await getGitBlame(root, 'src/app.ts')).lines[0].author, 'Not Committed Yet')

  const refs = await listGitRefs(root)
  assert.ok(refs.branches.some((branch) => branch.type === 'local'))
  assert.ok(refs.tags.some((tag) => tag.name === 'v0.1.0'))
})

test('reports a regular folder as a non-repository state', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sageweave-non-git-'))
  t.after(async () => rm(root, { recursive: true, force: true }))
  const overview = await inspectGitRepository(root)
  assert.equal(overview.repository.isRepository, false)
  assert.deepEqual(overview.changes, [])
})
