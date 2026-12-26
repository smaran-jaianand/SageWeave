import path from 'node:path'

const DOC = /^(?:readme|contributing|onboarding|getting[-_ ]started|setup)(?:\.[^.]+)?$/i
const MANIFEST = /^(?:package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|gemfile|composer\.json|makefile)$/i
const START = /^(?:main|start|server|app|index)\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php)$/i
const TEST = /(?:^|\/)(?:test|tests|__tests__)(?:\/|$)|\.(?:test|spec)\.[^.]+$/i
const SECONDARY = /(?:^|\/)(?:examples?|fixtures?|samples?|benchmarks?)(?:\/|$)/i

function firstForDifferentModules(files, scope, limit) {
  const selected = new Map()
  for (const file of files) {
    const relative = scope && file.startsWith(scope + '/') ? file.slice(scope.length + 1) : file
    const segments = relative.split('/')
    const group = segments.length < 2 ? '.' : segments.slice(0, /^(?:apps|packages|services)$/.test(segments[0]) ? 2 : 1).join('/')
    if (!selected.has(group)) selected.set(group, file)
    if (selected.size === limit) break
  }
  return [...selected.values()]
}

function excerpt(store, file, role, { from = 0, size = 950 } = {}) {
  const indexed = store.getFileContent(file)
  if (!indexed?.content.trim()) return null
  const lines = indexed.content.split('\n')
  // A later setup section is useful even when the README opens with a long overview.
  const start = from === 'setup'
    ? lines.findIndex(line => /^#{1,6}\s+.*\b(?:getting started|quick ?start|installation|prerequisites|setup|running locally)\b/i.test(line))
    : 0
  if (start < 0) return null
  const content = lines.slice(start, start + 75).join('\n').slice(0, size).trimEnd()
  if (!content.trim()) return null
  return {
    role,
    content,
    sources: [{ file, startLine: start + 1, endLine: start + content.split('\n').length }],
  }
}

export function onboardingEvidence(store, files, scope) {
  const paths = files.map(file => file.path).filter(file => !SECONDARY.test(file))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
  const docs = paths.filter(file => DOC.test(path.posix.basename(file)))
  const overview = docs.find(file => /^readme(?:\.|$)/i.test(path.posix.basename(file))) ?? docs[0]
  const setup = docs.find(file => /^(?:getting[-_ ]started|setup|onboarding)(?:\.|$)/i.test(path.posix.basename(file)))
  const manifests = firstForDifferentModules(paths.filter(file => MANIFEST.test(path.posix.basename(file))), scope, 2)
  const entries = firstForDifferentModules(paths.filter(file => START.test(path.posix.basename(file)) && !TEST.test(file)), scope, 3)
  const guides = []
  if (overview) {
    const intro = excerpt(store, overview, 'Overview')
    const setupExcerpt = excerpt(store, overview, 'Setup', { from: 'setup' })
    if (intro) guides.push(intro)
    if (setupExcerpt && (!intro || setupExcerpt.sources[0].startLine > intro.sources[0].endLine)) guides.push(setupExcerpt)
  }
  if (setup && setup !== overview) guides.push(excerpt(store, setup, 'Setup'))
  guides.push(...manifests.map(file => excerpt(store, file, 'Build and dependencies', { size: 800 })))
  guides.push(...entries.map(file => excerpt(store, file, 'Entry point', { size: 850 })))
  const test = paths.find(file => TEST.test(file))
  if (test) guides.push(excerpt(store, test, 'Example test', { size: 550 }))
  return guides.filter(Boolean)
}
