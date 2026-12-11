import { routerDefaults } from '../skill/quire-novel/router.mjs'
import { app, BrowserWindow, ipcMain, dialog, safeStorage, nativeImage, Menu, shell } from 'electron'
import { join, basename } from 'node:path'
import {
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  mkdirSync,
  readdirSync,
  copyFileSync,
  unlinkSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { newBook, chapter, proposals } from '../skill/quire-novel/workflow.mjs'
import {
  generate,
  imageRequest,
  listAbliterationModels,
  normalizeBaseURL,
} from '../skill/quire-novel/providers.mjs'
import { epub, word, markdown, printHTML } from './publish.mjs'
import { share } from './mobile.mjs'

const root =
  process.env.QUIRE_TEST_DIR && !app.isPackaged
    ? process.env.QUIRE_TEST_DIR
    : join(app.getPath('appData'), 'Quire')
mkdirSync(root, { recursive: true })
app.setPath('userData', root)
app.setName('Quire')
const library = join(root, 'Manuscripts')
mkdirSync(library, { recursive: true })
let win, reader
const jobs = new Map()
function path(id, ext = 'json') {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw Error('Invalid document ID')
  return join(library, id + '.' + ext)
}
function read(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}
function atomic(file, content) {
  writeFileSync(file + '.tmp', content, { mode: 0o600, flush: true })
  renameSync(file + '.tmp', file)
}
const prefs = join(root, 'preferences.json')
const config = existsSync(prefs) ? { imageProvider: 'openai', ...read(prefs) } : { ...routerDefaults }
const keyNames = ['geminiKey', 'openaiKey', 'openrouterKey', 'abliterationKey']
const first = join(root, 'current')
const list = () =>
  readdirSync(library)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { title, author, id, cover } = read(join(library, f))
      return { title, author, id, cover }
    })
function save(book) {
  const file = path(book.id)
  if (existsSync(file)) copyFileSync(file, file + '.prev')
  atomic(file, JSON.stringify(book))
}
function storeCover(buffer) {
  const art = nativeImage.createFromBuffer(buffer)
  if (art.isEmpty()) throw Error('Choose a JPEG or PNG image.')
  const id = randomUUID()
  atomic(path(id, 'jpg'), art.toJPEG(95))
  return id
}
function fromMD(source) {
  const blocks = source.replace(/\r/g, '').split(/^##\s+(.+)$/m)
  const [heading, ...lines] = blocks[0].trim().split('\n')
  const hasTitle = heading.startsWith('# ')
  const preface = hasTitle ? lines.join('\n').trim() : blocks[0].trim()
  const byline =
    hasTitle && blocks.length > 1 && preface.length <= 120 && !preface.includes('\n') ? preface : ''
  const b = newBook(randomUUID(), hasTitle ? heading.slice(2).trim() : 'Imported manuscript', byline)
  if (blocks.length > 1 && preface && !byline) b.chapters.push(chapter(randomUUID(), 'Opening', preface))
  for (let i = 1; i < blocks.length; i += 2)
    b.chapters.push(chapter(randomUUID(), blocks[i].trim(), blocks[i + 1].trim()))
  if (!b.chapters.length)
    b.chapters = [chapter(randomUUID(), 'Chapter One', hasTitle ? lines.join('\n').trim() : source)]
  return b
}
function readKey(name) {
  if (config[name]) return safeStorage.decryptString(Buffer.from(config[name], 'base64'))
  if (name === 'abliterationKey') return process.env.ABLITERATION_API_KEY
  if (name === 'openrouterKey') return process.env.OPENROUTER_API_KEY
  return name === 'geminiKey'
    ? process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
    : process.env.OPENAI_API_KEY
}
const roles = ['writing', 'editing', 'image']
function encryptKey(key) {
  if (!safeStorage.isEncryptionAvailable()) throw Error('System credential storage unavailable.')
  return safeStorage.encryptString(key).toString('base64')
}
function providerKey(provider, role) {
  if (provider === 'compatible') {
    const encrypted = config.connections?.[role]?.encryptedKey
    return encrypted ? safeStorage.decryptString(Buffer.from(encrypted, 'base64')) : undefined
  }
  if (['openai', 'gemini', 'openrouter', 'abliteration'].includes(provider))
    return readKey(provider + 'Key')
}
function settings() {
  const { geminiKey, openaiKey, openrouterKey, abliterationKey, connections, ...plain } = config
  return {
    ...plain,
    connections: Object.fromEntries(
      Object.entries(connections || {}).map(([role, c]) => [
        role,
        { baseURL: c.baseURL, model: c.model, hasKey: !!c.encryptedKey },
      ]),
    ),
    hasAbliteration: !!(abliterationKey || readKey('abliterationKey')),
    hasOpenRouter: !!(openrouterKey || readKey('openrouterKey')),
    hasGemini: !!(geminiKey || readKey('geminiKey')),
    hasOpenAI: !!(openaiKey || readKey('openaiKey')),
  }
}
function loadEnvironment() {
  if (process.platform === 'win32') return
  const paths = [process.env.PATH, join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin']
  const nvm = join(homedir(), '.nvm/versions/node')
  if (existsSync(nvm))
    for (const dir of readdirSync(nvm).sort().reverse()) paths.push(join(nvm, dir, 'bin'))
  process.env.PATH = paths.join(':')
  if (app.isPackaged && process.platform === 'darwin') {
    try {
      const output = execFileSync(
        '/bin/zsh',
        [
          '-ilc',
          'printf "\\\\nQUIRE_ENV\\\\0%s\\\\0%s\\\\0%s\\\\0%s\\\\0%s" "$PATH" "$GEMINI_API_KEY" "$OPENAI_API_KEY" "$OPENROUTER_API_KEY" "$ABLITERATION_API_KEY"',
        ],
        { timeout: 4500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      const [p, g, o, r, a] = output.split('\nQUIRE_ENV\0')[1].split('\0')
      if (p) process.env.PATH = p + ':' + process.env.PATH
      process.env.GEMINI_API_KEY ||= g
      process.env.OPENAI_API_KEY ||= o
      if (r) process.env.OPENROUTER_API_KEY ||= r
      if (a) process.env.ABLITERATION_API_KEY ||= a
    } catch {}
  }
}
function stopShare() {
  reader?.server.closeAllConnections()
  reader?.server.close()
  reader = null
}
function stop() {
  for (const job of jobs.values()) job.abort()
  stopShare()
}
async function pdf(b, cover) {
  const print = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
  })
  const file = join(root, randomUUID() + '.html')
  try {
    atomic(file, printHTML(b, cover))
    await print.loadFile(file)
    return await print.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })
  } finally {
    print.destroy()
    if (existsSync(file)) unlinkSync(file)
  }
}
const api = {
  init() {
    const books = list()
    const id = existsSync(first) ? readFileSync(first, 'utf8') : null
    const book = books.length ? api.open(books.find((b) => b.id === id)?.id || books[0].id) : null
    const recovery = book && path(book.id, 'partial')
    const partial = recovery && existsSync(recovery) ? read(recovery) : null
    return {
      books,
      book,
      settings: settings(),
      partial:
        partial?.text && partial.index === book?.chapters.length
          ? { ...partial, interrupted: true }
          : null,
    }
  },
  partial({ id, draft }) {
    const target = path(id, 'partial')
    if (draft) atomic(target, JSON.stringify(draft))
    else if (existsSync(target)) unlinkSync(target)
  },
  save(b) {
    save(b)
    atomic(first, b.id)
    return true
  },
  open(id) {
    const b = read(path(id))
    stopShare()
    atomic(first, id)
    return b
  },
  list,
  async importBook() {
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Manuscript', extensions: ['md', 'txt'] }],
    })
    if (result.canceled) return
    return fromMD(readFileSync(result.filePaths[0], 'utf8'))
  },
  async abliterationModels(override) {
    const key =
      override === null ? process.env.ABLITERATION_API_KEY : override || readKey('abliterationKey')
    return listAbliterationModels(key)
  },
  config(data) {
    const next = { ...config }
    for (const k of ['writing', 'editing', 'image', 'imageProvider'])
      if (data[k] !== undefined) next[k] = data[k]
    if (!['openai', 'openrouter', 'compatible'].includes(next.imageProvider))
      throw Error('Unsupported image provider.')
    next.connections = { ...config.connections }
    for (const role of roles) {
      const provider = role === 'image' ? next.imageProvider : next[role].provider
      if (provider !== 'compatible') continue
      const stored = next.connections[role] || {}
      const input = data.connections?.[role] || {}
      const baseURL = normalizeBaseURL(input.baseURL ?? stored.baseURL)
      const model = (role === 'image' ? next.image : next[role].model)?.trim()
      if (!model) throw Error('Enter a model ID for ' + role + '.')
      let encryptedKey = baseURL === stored.baseURL ? stored.encryptedKey : undefined
      if (input.apiKey === null) encryptedKey = undefined
      else if (input.apiKey?.trim()) encryptedKey = encryptKey(input.apiKey.trim())
      next.connections[role] = { baseURL, model, encryptedKey }
    }
    for (const k of keyNames) {
      if (data[k] === null) delete next[k]
      else if (data[k]) {
        next[k] = encryptKey(data[k])
      }
    }
    atomic(prefs, JSON.stringify(next))
    Object.assign(config, next)
    for (const k of keyNames) if (!next[k]) delete config[k]
    return settings()
  },
  async generate({ id, prompt, mode, streamProse = true }) {
    const controller = new AbortController()
    jobs.set(id, controller)
    try {
      const role = mode === 'writing' ? 'writing' : 'editing'
      const cfg = { ...config[role], baseURL: config.connections?.[role]?.baseURL }
      return await generate(cfg, prompt, {
        signal: controller.signal,
        key: providerKey(cfg.provider, role),
        onActivity: (activity) => win?.webContents.send('stream', { id, activity }),
        onText: (text) =>
          win?.webContents.send(
            'stream',
            streamProse
              ? { id, text }
              : { id, activity: { phase: 'Receiving text', chars: text.length } },
          ),
      })
    } finally {
      jobs.delete(id)
    }
  },
  cancel() {
    for (const job of jobs.values()) job.abort()
  },
  cover(id) {
    return 'data:image/jpeg;base64,' + readFileSync(path(id, 'jpg')).toString('base64')
  },
  store(data) {
    return storeCover(Buffer.from(data.split(',')[1], 'base64'))
  },
  async images({ prompt, ids, count, id = randomUUID() }) {
    const controller = new AbortController()
    jobs.set(id, controller)
    try {
      const buffers = await imageRequest(
        {
          prompt,
          model: config.image,
          provider: config.imageProvider,
          baseURL: config.connections?.image?.baseURL,
          assets: ids.map((a) => readFileSync(path(a, 'jpg'))),
          count: Math.min(4, Math.max(1, count)),
        },
        providerKey(config.imageProvider, 'image'),
        controller.signal,
        (activity) => win?.webContents.send('stream', { id, activity }),
      )
      return buffers.map(storeCover)
    } finally {
      jobs.delete(id)
    }
  },
  async export({ book, format, variant }) {
    const extension = { epub: 'epub', docx: 'docx', pdf: 'pdf', md: 'md', jpg: 'jpg' }[format]
    if (!extension) throw Error('Choose a format.')
    const name =
      book.title.replace(/[\\/:*?"<>|]/g, '-') +
      (format === 'epub' ? ' - ' + variant : '') +
      '.' +
      extension
    const result = await dialog.showSaveDialog(win, {
      defaultPath: join(app.getPath('documents'), name),
      filters: [{ name: format.toUpperCase(), extensions: [extension] }],
    })
    if (result.canceled) return
    const cover = book.cover && readFileSync(path(book.cover, 'jpg'))
    const content = await {
      epub: () => epub(book, cover, variant),
      md: () => markdown(book),
      docx: () => word(book, cover),
      pdf: () => pdf(book, cover),
      jpg: () => cover,
    }[format]()
    atomic(result.filePath, content)
    shell.showItemInFolder(result.filePath)
    return basename(result.filePath)
  },
  async share(id) {
    stopShare()
    if (!id) return null
    reader = await share(
      () => read(path(id)),
      (chapterId, note) => win?.webContents.send('annotation', { id, chapterId, note }),
    )
    return { url: reader.url, qr: reader.qr }
  },
}
function create() {
  win = new BrowserWindow({
    width: 1460,
    height: 940,
    minWidth: 850,
    minHeight: 630,
    backgroundColor: '#fcfbf8',
    title: 'Quire',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => {
    stop()
    win = null
  })
  win.loadFile(join(__dirname, '../dist/index.html'))
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!win) create()
    else win.focus()
  })
  app.whenReady().then(() => {
    loadEnvironment()
    if (!app.isPackaged && process.argv.some((x) => x.startsWith('--seed='))) {
      require(join(__dirname, '../scripts/seed.cjs'))({
        fromMD,
        storeCover,
        list,
        save,
        first,
        atomic,
        proposals,
      })
      if (process.argv.includes('--init-only')) return app.quit()
    }
    for (const [name, fn] of Object.entries(api)) ipcMain.handle(name, (_, arg) => fn(arg))
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' },
      ]),
    )
    create()
    app.on('activate', () => {
      if (!win) create()
    })
  })
  app.on('window-all-closed', () => app.quit())
}
