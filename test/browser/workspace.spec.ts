import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

const api = 'http://127.0.0.1:18765'
const sidebar = (page: Page) => page.locator('.sidebar')
const workspaceLink = (page: Page, name: string) => sidebar(page).getByRole('link', { name, exact: true })
const loadLaunch = (page: Page) => page.goto('/', { waitUntil: 'domcontentloaded' })

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
})

async function openFolder(page: Page, testInfo: TestInfo, parent = '') {
  const root = testInfo.outputPath(parent, 'fixture')
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'README.md'), '# Browser fixture\nThe example starts in src/app.ts.\n')
  await writeFile(join(root, 'src', 'app.ts'), "import { getGreeting } from './greet'\nexport const greet = () => getGreeting()\n")
  await writeFile(join(root, 'src', 'greet.ts'), "export const getGreeting = () => 'Hello from the browser fixture'\n")
  await writeFile(join(root, 'src', 'isolated.ts'), 'export const isolated = 1\n')

  // Supply the path through the supported fallback. The OS picker is outside Chromium.
  await page.route('**/api/project/choose-folder', route => route.fulfill({
    status: 503,
    headers: { 'access-control-allow-origin': 'http://127.0.0.1:15174' },
    json: { error: 'Use the path fallback for this fixture.' },
  }))
  await loadLaunch(page)
  await page.locator('#launch-open-folder').click()
  await page.locator('#local-project-path').fill(root)
  const indexed = page.waitForResponse(response => response.url() === api + '/api/project/index')
  await page.locator('#local-project-open').click()
  expect((await indexed).ok()).toBe(true)
  await expect(sidebar(page).getByText('Ready', { exact: true })).toBeVisible()
  return root
}

test('opens a real source file, finds text, and preserves a browser draft across detach', async ({ page }) => {
  const openFile = async (source = 'export const marker = 1\n// MARKER\n') => {
    const selection = page.waitForEvent('filechooser')
    await page.locator('#launch-open-file').click()
    await (await selection).setFiles({
      name: 'single.ts',
      mimeType: 'text/plain',
      buffer: Buffer.from(source),
    })
    await workspaceLink(page, 'Explorer').click()
  }
  await loadLaunch(page)
  await openFile()
  const editor = page.locator('main textarea').first()
  await expect(editor).toHaveValue(/const marker/)
  await page.getByTitle('Find in file (Ctrl+F)').click()
  const query = page.getByPlaceholder('Find in file…')
  await query.fill('marker')
  await expect(page.getByRole('status').filter({ hasText: '1 of 2' })).toBeVisible()
  await query.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: '2 of 2' })).toBeVisible()
  await expect(page.locator('.editor-find-match')).toHaveText('MARKER')
  await query.press('Shift+Enter')
  await expect(page.getByRole('status').filter({ hasText: '1 of 2' })).toBeVisible()
  await editor.focus()
  await editor.press('Control+End')
  await editor.pressSequentially('suffix')
  await expect(editor).toHaveValue(/\/\/ MARKER\nsuffix$/)
  await query.fill('[')
  await expect(page.getByRole('status').filter({ hasText: '0 matches' })).toBeVisible()
  await query.press('Escape')
  await editor.fill('export const marker = 1\n// Kept browser draft\n')
  await editor.press('Control+s')
  await page.getByRole('button', { name: 'Close Project' }).click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Choose a Workspace' })).toBeVisible()
  await openFile()
  await expect(editor).toHaveValue(/Kept browser draft/)
  await page.getByRole('button', { name: 'Close Project' }).click()
  await openFile('export const otherSelection = 2\n')
  await expect(editor).toHaveValue('export const otherSelection = 2\n')
})

test('same-named folders keep chats separate and earlier chats can be restored on purpose', async ({ page }, testInfo) => {
  await openFolder(page, testInfo, 'first')
  await page.evaluate(() => {
    localStorage.setItem('sageweave_sessions_fixture', JSON.stringify([{
      id: 'previous-session',
      title: 'Previous notebook question',
      projectName: 'fixture',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      messages: [],
    }]))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Previous notebook question')).toHaveCount(0)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Restore earlier chats' }).click()
  await expect(page.getByText('Previous notebook question')).toBeVisible()
  await page.getByRole('button', { name: 'Close Project' }).click()
  await openFolder(page, testInfo, 'second')
  await expect(page.getByText('Previous notebook question')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore earlier chats' })).toHaveCount(0)
})

test('provider prompts refresh their evidence and exact chat cache stays scoped to the request', async ({ page, request }, testInfo) => {
  const root = await openFolder(page, testInfo)
  const requests: string[] = []
  const providerServer = createServer(async (incoming, response) => {
    const chunks = []
    for await (const chunk of incoming) chunks.push(chunk)
    requests.push(Buffer.concat(chunks).toString('utf8'))
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content: 'Fixture provider response' } }] }))
  })
  await new Promise<void>(resolve => providerServer.listen(0, '127.0.0.1', resolve))
  const address = providerServer.address()
  if (!address || typeof address === 'string') throw new Error('Fixture provider did not bind to a port')
  const endpoint = 'http://127.0.0.1:' + address.port
  const provider = { id: 'custom', model: 'fixture', endpoint }

  const post = async (path: string, data: unknown) => {
    const result = await request.post(api + path, { data })
    expect(result.ok()).toBe(true)
    return result.json()
  }

  try {
    const projectChat = { rootPath: root, question: 'How does getGreeting work?', provider }
    const first = await post('/api/chat', projectChat)
    expect(first.cache.hit).toBe(false)
    expect((await post('/api/chat', projectChat)).cache.hit).toBe(true)
    const history = [{ role: 'user', content: 'Limit the question to the fixture return value.' }]
    expect((await post('/api/chat', { ...projectChat, history })).cache.hit).toBe(false)
    expect((await post('/api/chat', { ...projectChat, provider: { ...provider, endpoint: endpoint + '/second' } })).cache.hit).toBe(false)
    expect(requests).toHaveLength(3)

    const study = (await post('/api/self-learning/topics', { title: 'Prompt evidence test' })).topic
    const route = '/api/self-learning/topics/' + study.id
    const original = (await post(route + '/notes', { title: 'Notebook entry', content: 'Legacyword quoted text.' })).note
    const firstAnswer = await post(route + '/chat', { question: 'What is in the notebook entry?' })
    expect(firstAnswer.answer).toContain('Legacyword')
    await post(route + '/notes', { id: original.id, title: original.title, content: 'Updatedword current text.' })
    await post(route + '/chat', { question: 'What is the Updatedword content?', provider })
    expect(requests.at(-1)).toContain('Updatedword')
    expect(requests.at(-1)).not.toContain('Legacyword')
    const studyResult = await request.get(api + route)
    expect((await studyResult.json()).topic.messages.some((message: { content: string }) => message.content.includes('Legacyword'))).toBe(true)
  } finally {
    providerServer.closeAllConnections()
    await new Promise<void>((resolve, reject) => providerServer.close(error => error ? reject(error) : resolve()))
  }
})

test('right-click wheel, pinned graph, and agent context use the indexed project', async ({ page }, testInfo) => {
  await openFolder(page, testInfo)
  const main = page.locator('main')
  await main.click({ button: 'right', position: { x: 450, y: 220 } })
  const menu = page.getByRole('menu', { name: 'Workspace actions' })
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Graph', exact: true }).press('Enter')
  const node = (id: string) => page.locator('.react-flow__node').and(page.locator('[data-id="' + id + '"]'))
  const root = node('folder:__root__')
  await root.click()
  await expect(root.locator('.is-selected')).toBeVisible()
  await expect(node('folder:src')).toHaveCount(0)
  await root.dblclick()
  await node('folder:src').dblclick()
  await node('file:src/app.ts').click()
  const pin = main.getByRole('button', { name: 'Linked files only' })
  await pin.click()
  await expect(node('file:src/isolated.ts')).toHaveCount(0)
  await node('file:src/greet.ts').click()
  await expect(main.getByRole('status').filter({ hasText: 'Pinned to app.ts' })).toBeVisible()
  await expect(node('file:src/isolated.ts')).toHaveCount(0)
  const saved = page.waitForEvent('download')
  await main.getByRole('button', { name: 'Create context' }).click()
  const download = await saved
  expect(download.suggestedFilename()).toMatch(/\.md$/)
  expect(await readFile(await download.path(), 'utf8')).toContain('src/greet.ts')
  await main.getByRole('button', { name: 'Open in Explorer', exact: true }).click()
  await workspaceLink(page, 'Graph').click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await pin.click()
  await expect(node('file:src/isolated.ts')).toBeVisible()
})

test('terminal Enter executes in the active project directory', async ({ page }, testInfo) => {
  const root = await openFolder(page, testInfo)
  await workspaceLink(page, 'Explorer').click()
  const output: string[] = []
  page.on('websocket', socket => {
    if (!socket.url().startsWith('ws://127.0.0.1:18766/')) return
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as { data: string }
      output.push(message.data)
    })
  })
  await page.locator('main').getByRole('button', { name: 'Terminal', exact: true }).click()
  await expect(page.locator('[data-terminal-status]')).toHaveAttribute('data-terminal-status', 'connected')
  const terminal = page.locator('.xterm-helper-textarea')
  await terminal.focus()
  const command = process.platform === 'win32'
    ? "Write-Output ('SAGEWEAVE_' + 'TERMINAL_OK'); (Get-Location).Path"
    : "printf 'SAGEWEAVE_%s\\n' TERMINAL_OK; pwd"
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
  await expect.poll(() => output.join('')).toContain('SAGEWEAVE_TERMINAL_OK')
  await expect.poll(() => output.join('')).toContain(root)
})

test('project chat opt-out skips persistence and local profile saves', async ({ page, request }, testInfo) => {
  const root = await openFolder(page, testInfo)
  await workspaceLink(page, 'Settings').click()
  const chatSetting = page.getByText('Save Chat History', { exact: true }).locator('../..').getByRole('switch')
  await chatSetting.click()
  await expect(chatSetting).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await workspaceLink(page, 'Overview').click()
  const question = 'Where does getGreeting return its text?'
  const response = page.waitForResponse(reply => reply.url() === api + '/api/chat')
  await page.locator('#chat-input').fill(question)
  await page.locator('#chat-input').press('Enter')
  const result = await response
  expect(result.ok()).toBe(true)
  expect((await result.json()).generationId).toBeNull()
  const history = await request.get(api + '/api/history?' + new URLSearchParams({ rootPath: root }))
  expect(await history.text()).not.toContain(question)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText(question, { exact: true })).toHaveCount(0)

  await page.locator('#topbar-profile').click()
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByLabel('Display name').fill('Browser fixture profile')
  await page.getByRole('button', { name: 'Save Changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Profile saved' })).toBeVisible()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Browser fixture profile' })).toBeVisible()
})

test('all current routes load and Self Learning remains accessible separately', async ({ page }, testInfo) => {
  await loadLaunch(page)
  await page.locator('#launch-self-learning').click()
  await expect(page.getByRole('heading', { name: 'Study library', exact: true })).toBeVisible()
  await expect(sidebar(page)).toHaveCount(0)
  await openFolder(page, testInfo)
  await expect(workspaceLink(page, 'Self Learning')).toHaveCount(0)
  const routes = ['Explorer', 'Graph', 'Analyses', 'History', 'Metrics', 'Sensor Data', 'Git Tracking', 'AutoNav', 'Electronics', 'Settings', 'Docs', 'Help']
  for (const name of routes) {
    await workspaceLink(page, name).click()
    await expect(page.locator('main')).toBeVisible()
  }
  await expect(page.getByRole('link', { name: 'Open GitHub Issues' })).toBeVisible()
})

test('real analysis and metrics exports use the indexed source', async ({ page }, testInfo) => {
  await openFolder(page, testInfo)
  await workspaceLink(page, 'Analyses').click()
  await page.locator('main').getByRole('button', { name: 'New Analysis', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New Analysis' })
  await form.locator('textarea').fill('Describe the architecture of src/app.ts and getGreeting')
  await form.getByPlaceholder('Entire project').fill('src')
  await form.getByRole('button', { name: 'Add to Queue' }).click()
  await expect(form).toBeHidden()
  await page.locator('#topbar-job-queue').click()
  await page.getByRole('button', { name: 'View analysis', exact: true }).click()
  await expect(page.locator('.analysis-body')).toBeVisible()

  const report = page.waitForEvent('download')
  await page.getByTitle('Export as markdown').click()
  const markdown = await report
  expect(markdown.suggestedFilename()).toMatch(/\.md$/)
  expect(await readFile(await markdown.path(), 'utf8')).toContain('src/app.ts')

  await workspaceLink(page, 'Metrics').click()
  const pdf = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF' }).click()
  expect((await readFile(await (await pdf).path())).subarray(0, 5).toString()).toBe('%PDF-')
})
