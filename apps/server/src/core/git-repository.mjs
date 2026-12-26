import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'

const execFileAsync = promisify(execFile)
const MAX_GIT_BUFFER = 8 * 1024 * 1024
const FIELD_SEPARATOR = '\u001f'
const RECORD_SEPARATOR = '\u001e'

export class GitRepositoryError extends Error {
  constructor(message, { statusCode = 400, code } = {}) {
    super(message)
    this.name = 'GitRepositoryError'
    this.statusCode = statusCode
    this.code = code
  }
}

function cleanOutput(value) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim()
}

function messageFrom(error) {
  return cleanOutput(error?.stderr || error?.stdout || error?.message)
}

function isGitMissing(error) {
  return error?.code === 'ENOENT' || /not recognized as an internal or external command|command not found/i.test(messageFrom(error))
}

function isNotARepository(error) {
  return /not a git repository|outside repository|must be run in a work tree/i.test(messageFrom(error))
}

async function runGit(cwd, args, { allowExitCodes = [] } = {}) {
  try {
    const result = await execFileAsync('git', ['-C', cwd, ...args], {
      cwd,
      windowsHide: true,
      maxBuffer: MAX_GIT_BUFFER,
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: '0',
        GIT_PAGER: 'cat',
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'Never',
      },
    })
    return { stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? ''), exitCode: 0 }
  } catch (error) {
    if (allowExitCodes.includes(error?.code)) {
      return { stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? ''), exitCode: Number(error.code) }
    }
    throw error
  }
}

async function requireDirectory(rootPath) {
  if (typeof rootPath !== 'string' || !rootPath.trim() || !path.isAbsolute(rootPath)) {
    throw new GitRepositoryError('rootPath must be an absolute local folder path.')
  }
  let resolved
  try {
    resolved = await realpath(path.resolve(rootPath))
    const details = await stat(resolved)
    if (!details.isDirectory()) throw new Error('not a directory')
  } catch {
    throw new GitRepositoryError('The selected project folder is not accessible.', { statusCode: 404 })
  }
  return resolved
}

function asPosixPath(value) {
  return value.split(path.sep).join('/')
}

function isWithinScope(gitPath, scopePath) {
  return !scopePath || gitPath === scopePath || gitPath.startsWith(`${scopePath}/`)
}

function statusLabel(index, worktree, recordKind) {
  if (recordKind === '?') return 'untracked'
  if (recordKind === 'u') return 'conflicted'
  const labels = []
  const describe = (value, location) => ({
    M: `${location} modified`, A: `${location} added`, D: `${location} deleted`,
    R: `${location} renamed`, C: `${location} copied`, T: `${location} type changed`,
    U: 'conflicted',
  }[value])
  if (index !== '.') labels.push(describe(index, 'staged'))
  if (worktree !== '.') labels.push(describe(worktree, 'working tree'))
  return labels.filter(Boolean).join(' · ') || 'clean'
}

function changeKind(index, worktree, recordKind) {
  if (recordKind === '?') return 'untracked'
  if (recordKind === 'u' || index === 'U' || worktree === 'U') return 'conflicted'
  if (index === 'A') return 'added'
  if (index === 'D' || worktree === 'D') return 'deleted'
  if (index === 'R' || worktree === 'R') return 'renamed'
  if (index === 'C' || worktree === 'C') return 'copied'
  if (index === 'T' || worktree === 'T') return 'type-changed'
  return 'modified'
}

function parseStatus(stdout, scopePath) {
  const branch = { head: null, oid: null, upstream: null, ahead: 0, behind: 0, detached: false, initial: false }
  const changes = []
  const records = stdout.split('\0')

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    if (!record) continue
    if (record.startsWith('# ')) {
      const [key, ...rest] = record.slice(2).split(' ')
      const value = rest.join(' ')
      if (key === 'branch.head') {
        branch.detached = value === '(detached)'
        branch.head = branch.detached ? null : value
      } else if (key === 'branch.oid') {
        branch.initial = value === '(initial)'
        branch.oid = branch.initial ? null : value
      } else if (key === 'branch.upstream') branch.upstream = value
      else if (key === 'branch.ab') {
        const [ahead, behind] = value.split(' ')
        branch.ahead = Number(ahead?.replace('+', '')) || 0
        branch.behind = Math.abs(Number(behind?.replace('-', ''))) || 0
      }
      continue
    }

    const kind = record[0]
    let xy = '..'
    let filePath = ''
    let originalPath = null
    if (kind === '1') {
      const fields = record.split(' ', 9)
      xy = fields[1] ?? '..'
      filePath = fields[8] ?? ''
    } else if (kind === '2') {
      const fields = record.split(' ', 10)
      xy = fields[1] ?? '..'
      filePath = fields[9] ?? ''
      originalPath = records[index + 1] || null
      index += 1
    } else if (kind === 'u') {
      const fields = record.split(' ', 11)
      xy = fields[1] ?? 'UU'
      filePath = fields[10] ?? ''
    } else if (kind === '?') {
      filePath = record.slice(2)
    } else {
      continue
    }

    if (!filePath || !isWithinScope(filePath, scopePath)) continue
    const indexStatus = xy[0] ?? '.'
    const worktreeStatus = xy[1] ?? '.'
    const recordKind = kind === '?' ? '?' : kind
    const change = {
      path: filePath,
      displayPath: scopePath ? filePath.slice(scopePath.length + 1) : filePath,
      originalPath: originalPath && isWithinScope(originalPath, scopePath) ? originalPath : null,
      indexStatus,
      worktreeStatus,
      staged: indexStatus !== '.' && kind !== '?',
      unstaged: worktreeStatus !== '.' && kind !== '?',
      kind: changeKind(indexStatus, worktreeStatus, recordKind),
      label: statusLabel(indexStatus, worktreeStatus, recordKind),
      status: xy,
    }
    changes.push(change)
  }

  changes.sort((a, b) => a.displayPath.localeCompare(b.displayPath))
  const summary = {
    total: changes.length,
    staged: changes.filter((change) => change.staged).length,
    unstaged: changes.filter((change) => change.unstaged).length,
    untracked: changes.filter((change) => change.kind === 'untracked').length,
    conflicts: changes.filter((change) => change.kind === 'conflicted').length,
    added: changes.filter((change) => change.kind === 'added').length,
    modified: changes.filter((change) => change.kind === 'modified').length,
    deleted: changes.filter((change) => change.kind === 'deleted').length,
    renamed: changes.filter((change) => change.kind === 'renamed').length,
  }
  return { branch, changes, summary }
}

async function contextFor(rootPath) {
  const activeRoot = await requireDirectory(rootPath)
  let repoRoot
  try {
    repoRoot = cleanOutput((await runGit(activeRoot, ['rev-parse', '--show-toplevel'])).stdout)
  } catch (error) {
    if (isGitMissing(error)) throw new GitRepositoryError('Git is not installed or is not available on PATH.', { statusCode: 503, code: 'GIT_UNAVAILABLE' })
    if (isNotARepository(error)) return { activeRoot, isRepository: false }
    throw new GitRepositoryError(`Git could not inspect this folder: ${messageFrom(error)}`, { statusCode: 502, code: 'GIT_ERROR' })
  }
  const canonicalRepoRoot = await realpath(repoRoot)
  const relativeScope = asPosixPath(path.relative(canonicalRepoRoot, activeRoot))
  if (relativeScope.startsWith('..') || path.isAbsolute(relativeScope)) {
    throw new GitRepositoryError('The selected project folder is outside the Git work tree.', { statusCode: 400 })
  }
  return {
    activeRoot,
    repoRoot: canonicalRepoRoot,
    scopePath: relativeScope === '.' ? '' : relativeScope,
    isRepository: true,
  }
}

async function requireRepository(rootPath) {
  const context = await contextFor(rootPath)
  if (!context.isRepository) throw new GitRepositoryError('This project folder is not inside a Git repository.', { statusCode: 404, code: 'NOT_A_REPOSITORY' })
  return context
}

function requireGitPath(value, context) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\')) {
    throw new GitRepositoryError('A safe repository-relative file path is required.')
  }
  const normalized = path.posix.normalize(value)
  if (normalized === '.' || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) {
    throw new GitRepositoryError('The requested file is outside the active project.')
  }
  if (!isWithinScope(normalized, context.scopePath)) {
    throw new GitRepositoryError('The requested file is outside the active project.')
  }
  const absolute = path.resolve(context.repoRoot, ...normalized.split('/'))
  const relative = path.relative(context.repoRoot, absolute)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new GitRepositoryError('The requested file is outside the repository.')
  }
  return normalized
}

function parseSeparatedRecords(stdout, fields) {
  return stdout.split(RECORD_SEPARATOR)
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const values = record.split(FIELD_SEPARATOR)
      return Object.fromEntries(fields.map((field, index) => [field, values[index] ?? '']))
    })
}

function parseNulFieldRecords(stdout, fields) {
  const values = stdout.split('\0')
  if (values.at(-1) === '') values.pop()
  const records = []
  for (let index = 0; index + fields.length <= values.length; index += fields.length) {
    records.push(Object.fromEntries(fields.map((field, fieldIndex) => [field, values[index + fieldIndex] ?? ''])))
  }
  return records
}

function parseNameStatus(stdout) {
  return stdout.split('\n').filter(Boolean).map((line) => {
    const [status, filePath, originalPath] = line.split('\t')
    return { status, path: filePath ?? '', originalPath: originalPath ?? null }
  })
}

function limitFrom(value, fallback = 50, max = 250) {
  const number = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(number) ? Math.min(Math.max(number, 1), max) : fallback
}

function trimDiff(value) {
  const limit = 2_000_000
  if (value.length <= limit) return { content: value, truncated: false }
  return { content: `${value.slice(0, limit)}\n\n… Diff truncated at 2 MB …\n`, truncated: true }
}

export async function inspectGitRepository(rootPath) {
  const context = await contextFor(rootPath)
  if (!context.isRepository) {
    return { repository: { isRepository: false, activeRoot: context.activeRoot }, branch: null, summary: null, changes: [], readOnly: true }
  }
  const [{ stdout: version }, { stdout: status }] = await Promise.all([
    runGit(context.repoRoot, ['--version']),
    runGit(context.repoRoot, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
  ])
  const parsed = parseStatus(status, context.scopePath)
  return {
    repository: {
      isRepository: true,
      rootPath: context.repoRoot,
      activeRoot: context.activeRoot,
      scopePath: context.scopePath || null,
      name: path.basename(context.repoRoot),
      gitVersion: cleanOutput(version).replace(/^git version\s*/i, ''),
    },
    ...parsed,
    readOnly: true,
    refreshedAt: Date.now(),
  }
}

export async function listGitCommits(rootPath, limit) {
  const context = await requireRepository(rootPath)
  const count = limitFrom(limit)
  const format = `%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%P%x1f%D%x1f%s%x1e`
  const { stdout } = await runGit(context.repoRoot, ['log', '--all', `-n${count}`, `--pretty=format:${format}`])
  return parseSeparatedRecords(stdout, ['hash', 'shortHash', 'author', 'authorEmail', 'authoredAt', 'parents', 'decorations', 'subject'])
    .map((commit) => ({ ...commit, parents: commit.parents ? commit.parents.split(' ').filter(Boolean) : [], decorations: commit.decorations ? commit.decorations.split(', ').filter(Boolean) : [] }))
}

export async function getGitCommit(rootPath, revision) {
  const context = await requireRepository(rootPath)
  if (typeof revision !== 'string' || !/^[0-9a-f]{7,64}$/i.test(revision)) throw new GitRepositoryError('A commit hash is required.')
  const format = `%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%P%x1f%D%x1f%s%x1f%B%x1e`
  const [{ stdout: detail }, { stdout: files }] = await Promise.all([
    runGit(context.repoRoot, ['show', '--no-ext-diff', '--no-patch', `--pretty=format:${format}`, revision]),
    runGit(context.repoRoot, ['show', '--no-ext-diff', '--format=', '--name-status', '-M', revision]),
  ])
  const [commit] = parseSeparatedRecords(detail, ['hash', 'shortHash', 'author', 'authorEmail', 'authoredAt', 'parents', 'decorations', 'subject', 'body'])
  if (!commit?.hash) throw new GitRepositoryError('The requested commit could not be found.', { statusCode: 404 })
  return {
    ...commit,
    parents: commit.parents ? commit.parents.split(' ').filter(Boolean) : [],
    decorations: commit.decorations ? commit.decorations.split(', ').filter(Boolean) : [],
    files: parseNameStatus(files).filter((file) => isWithinScope(file.path, context.scopePath)),
  }
}

export async function listGitRefs(rootPath) {
  const context = await requireRepository(rootPath)
  // for-each-ref supports %00, while its format language does not support the
  // pretty-format %xNN escape. NUL is safe here because ref fields cannot contain it.
  const branchFormat = '%(refname:short)%00%(refname)%00%(objectname:short)%00%(upstream:short)%00%(committerdate:iso-strict)%00%(subject)%00'
  const tagFormat = '%(refname:short)%00%(objectname:short)%00%(creatordate:iso-strict)%00%(subject)%00'
  const stashFormat = '%gd%x1f%H%x1f%ci%x1f%gs%x1f%s%x1e'
  const [{ stdout: branches }, { stdout: tags }, { stdout: remotes }, { stdout: stashes }] = await Promise.all([
    runGit(context.repoRoot, ['for-each-ref', `--format=${branchFormat}`, 'refs/heads', 'refs/remotes']),
    runGit(context.repoRoot, ['for-each-ref', '--sort=-creatordate', `--format=${tagFormat}`, 'refs/tags']),
    runGit(context.repoRoot, ['remote', '-v']),
    runGit(context.repoRoot, ['stash', 'list', `--format=${stashFormat}`]),
  ])
  const remoteMap = new Map()
  for (const line of remotes.split('\n').filter(Boolean)) {
    const match = line.match(/^([^\s]+)\s+(.+?)\s+\((fetch|push)\)$/)
    if (!match) continue
    const [, name, url, direction] = match
    remoteMap.set(name, { ...(remoteMap.get(name) ?? { name, fetchUrl: null, pushUrl: null }), [direction === 'fetch' ? 'fetchUrl' : 'pushUrl']: url })
  }
  return {
    branches: parseNulFieldRecords(branches, ['name', 'ref', 'shortHash', 'upstream', 'updatedAt', 'subject'])
      .filter((branch) => branch.name && !/\/HEAD$/.test(branch.name))
      .map((branch) => ({ ...branch, type: branch.ref.startsWith('refs/remotes/') ? 'remote' : 'local' })),
    tags: parseNulFieldRecords(tags, ['name', 'shortHash', 'createdAt', 'subject']),
    stashes: parseSeparatedRecords(stashes, ['reference', 'hash', 'createdAt', 'message', 'subject']),
    remotes: [...remoteMap.values()],
  }
}

export async function getGitDiff(rootPath, filePath, mode = 'working') {
  const context = await requireRepository(rootPath)
  const safePath = requireGitPath(filePath, context)
  if (!['working', 'staged', 'head'].includes(mode)) throw new GitRepositoryError('diff mode must be working, staged, or head.')
  const overview = await inspectGitRepository(context.activeRoot)
  const change = overview.changes.find((item) => item.path === safePath)
  if (!change) throw new GitRepositoryError('This file has no current Git change in the active project.', { statusCode: 404 })

  if (change.kind === 'untracked') {
    const { stdout, stderr } = await runGit(context.repoRoot, ['diff', '--no-index', '--no-ext-diff', '--no-color', '--', '/dev/null', path.resolve(context.repoRoot, ...safePath.split('/'))], { allowExitCodes: [1] })
    const diff = trimDiff(stdout || stderr)
    return { path: safePath, mode: 'untracked', ...diff, isUntracked: true }
  }
  const args = ['diff', '--no-ext-diff', '--no-color', '--find-renames', '-U3']
  if (mode === 'staged') args.push('--cached')
  if (mode === 'head') args.push('HEAD')
  args.push('--', safePath)
  const { stdout } = await runGit(context.repoRoot, args)
  return { path: safePath, mode, ...trimDiff(stdout), isUntracked: false }
}

export async function listGitFileHistory(rootPath, filePath, limit) {
  const context = await requireRepository(rootPath)
  const safePath = requireGitPath(filePath, context)
  const count = limitFrom(limit, 50, 150)
  const format = '%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e'
  const { stdout } = await runGit(context.repoRoot, ['log', '--follow', `-n${count}`, `--pretty=format:${format}`, '--', safePath])
  return parseSeparatedRecords(stdout, ['hash', 'shortHash', 'author', 'authoredAt', 'subject'])
}

export async function getGitBlame(rootPath, filePath, start, end) {
  const context = await requireRepository(rootPath)
  const safePath = requireGitPath(filePath, context)
  const startLine = Math.max(Number.parseInt(String(start ?? ''), 10) || 1, 1)
  const endLine = Math.min(Math.max(Number.parseInt(String(end ?? ''), 10) || startLine + 199, startLine), startLine + 999)
  let stdout
  try {
    ({ stdout } = await runGit(context.repoRoot, ['blame', '--line-porcelain', `-L${startLine},${endLine}`, '--', safePath]))
  } catch (error) {
    // Newly created (untracked) files have no HEAD object to blame. This is a
    // normal read-only state, not an error that should obscure their diff.
    if (/no such path .* in HEAD|path .* does not exist/i.test(messageFrom(error))) {
      return { path: safePath, start: startLine, end: endLine, lines: [] }
    }
    throw error
  }
  const lines = []
  let current = null
  for (const line of stdout.split('\n')) {
    const header = line.match(/^([0-9a-f]{40})\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/i)
    if (header) {
      current = { hash: header[1], originalLine: Number(header[2]), line: Number(header[3]), author: '', authorTime: 0, summary: '', content: '' }
      continue
    }
    if (!current) continue
    if (line.startsWith('author ')) current.author = line.slice(7)
    else if (line.startsWith('author-time ')) current.authorTime = Number(line.slice(12)) * 1000
    else if (line.startsWith('summary ')) current.summary = line.slice(8)
    else if (line.startsWith('\t')) {
      current.content = line.slice(1)
      lines.push(current)
      current = null
    }
  }
  return { path: safePath, start: startLine, end: endLine, lines }
}
