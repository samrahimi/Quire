import { fictionInstructions } from '../skill/quire-novel/fiction.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as id } from 'node:crypto'
import {
  writeSeries,
  chapter,
  normalizeOutline,
  proposals,
  applyEdits,
  newBook,
  locate,
  finishChapter,
  prompt,
} from '../skill/quire-novel/workflow.mjs'
import { epub, word, markdown } from '../desktop/publish.mjs'
import { readingHTML } from '../src/reading.mjs'
import { share } from '../desktop/mobile.mjs'
import { generate, imageRequest } from '../skill/quire-novel/providers.mjs'
import JSZip from 'jszip'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const book = () => ({
  ...newBook(id(), 'A & B', 'A Writer'),
  beats: [
    { id: 'a', title: 'Begin' },
    { id: 'b', title: 'End' },
  ],
})
const response = (beat, finished = true) =>
  '# A title\n\nA test passage.\n%%STATE%%' +
  JSON.stringify({ summary: 'A story unfolds.', covered: [beat], finished })
test('serial writer persists chapters, injects continuity, steers only the next one and checks completion', async () => {
  const b = book(),
    requests = [],
    parts = []
  await writeSeries(
    b,
    async (text, stream) => {
      const data = JSON.parse(text.split('\n\n').at(-1))
      requests.push(data)
      const raw = response(requests.length === 1 ? 'a' : 'b')
      stream(raw)
      return raw
    },
    {
      all: true,
      steering: 'Include a scarf.',
      id,
      progress: (d) => parts.push(d.text),
      commit: (r) => {
        b.chapters.push(r.chapter)
        b.finished = r.finished
        return b
      },
    },
  )
  assert.equal(b.finished, true)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].steering, 'Include a scarf.')
  assert.equal(requests[1].steering, '')
  assert.equal(requests[1].project.chapters[0].summary, 'A story unfolds.')
  assert.deepEqual(parts, ['A test passage.', 'A test passage.'])
})
test('invalid, stalled and cancelled generations never silently complete', async () => {
  const b = book()
  assert.throws(() => finishChapter('# Hello\nHi', b, id()))
  const options = {
    all: true,
    id,
    progress: () => {},
    commit: (r) => {
      b.chapters.push(r.chapter)
      return b
    },
  }
  assert.match(await writeSeries(b, async () => response('invalid'), options), /Paused/)
  assert.equal(b.chapters.length, 3)
  const ctl = new AbortController()
  await assert.rejects(
    writeSeries(
      b,
      async () => {
        ctl.abort()
        return response('a')
      },
      { ...options, signal: ctl.signal },
    ),
  )
  assert.equal(b.chapters.length, 3)
})
test('patches reject ambiguous, stale and overlapping sources, and preserve history and notes', () => {
  const c = chapter(id(), 'One', 'A red door. A red door. A room.')
  const note = { id: id(), before: 'red', start: 14, body: 'Blue.' }
  c.notes = [note]
  assert.equal(locate(c.text, { before: 'red' }), -1)
  const edits = proposals(
    c,
    [
      { before: 'red', after: 'blue', noteId: note.id },
      { before: 'door', after: 'fish', noteId: note.id },
    ],
    [note],
  )
  assert.equal(edits.length, 1)
  const patch = proposals(c, [
    { before: 'A room.', after: 'Quiet.' },
    { before: 'room', after: 'bed' },
  ])
  assert.equal(patch.length, 1)
  const next = applyEdits(c, [...edits, ...patch])
  assert.equal(next.text, 'A red door. A blue door. Quiet.')
  assert.equal(next.notes.length, 0)
  assert.equal(next.history[0].text, c.text)
  assert.throws(() => applyEdits(next, patch))
  assert.throws(() => applyEdits(c, [...patch, ...patch]))
})
test('outline validates every field and maps manuscript input to an editable beat plan', () => {
  const b = book()
  b.chapters.push(chapter(id(), 'One', 'Old prose'))
  assert.match(prompt('outline', b), /Old prose/)
  const o = {
    synopsis: 'Full arc',
    characters: [{ name: 'Mo', role: 'Lead', details: 'Wants quiet' }],
    beats: [{ title: 'Noise', details: 'Mo leaves' }],
  }
  assert.ok(normalizeOutline(o, id).beats[0].id)
  assert.throws(() => normalizeOutline({ ...o, characters: [{}] }, id))
})
test('reader escapes untrusted HTML and maps repeated phrases by their selected position', () => {
  const c = chapter(id(), 'One', 'red *red* <script>alert(1)</script>')
  c.notes = [{ id: 'a', before: 'red', start: 5 }]
  const html = readingHTML(c)
  assert.ok(!html.includes('<script>'))
  assert.match(html, /<em><mark data-anchor="a"/)
})
test('all editions, Word and Markdown preserve text and omit private annotations', async () => {
  const b = book(),
    c = chapter(id(), 'A < B', 'A *sentence* & an ending.')
  c.notes = [{ body: 'Secret annotation' }]
  b.chapters = [c]
  for (const variant of ['standard', 'apple', 'kindle']) {
    const bytes = await epub(b, Buffer.from('fake-image'), variant)
    const zip = await JSZip.loadAsync(bytes)
    assert.equal(await zip.file('mimetype').async('string'), 'application/epub+zip')
    assert.equal(!!zip.file('EPUB/cover.xhtml'), variant !== 'kindle')
    assert.match(await zip.file('EPUB/package.opf').async('string'), /cover-image/)
    assert.match(await zip.file('EPUB/c0.xhtml').async('string'), /A <em>sentence/)
  }
  const doc = await JSZip.loadAsync(await word(b))
  assert.ok(!(await doc.file('word/document.xml').async('string')).includes('Secret annotation'))
  assert.equal(markdown(b), '# A & B\n\nA Writer\n\n## A < B\n\nA *sentence* & an ending.\n')
})
test('mobile reader rejects missing tokens and stale notes and accepts precise selections', async (t) => {
  const b = book(),
    c = chapter(id(), 'A chapter', 'A small town.')
  b.chapters = [c]
  const received = []
  let session
  try {
    session = await share(
      () => b,
      (_, n) => received.push(n),
    )
  } catch (e) {
    if (e.message.includes('shared Wi-Fi')) return t.skip(e.message)
    throw e
  }
  try {
    assert.equal((await fetch(new URL('/', session.url))).status, 400)
    assert.match(await (await fetch(session.url)).text(), /A small town/)
    for (const before of ['wrong', 'small']) {
      const r = await fetch(session.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: c.id, before, start: 2, body: 'Expand' }),
      })
      assert.equal(r.ok, before === 'small')
    }
    assert.equal(received[0].before, 'small')
  } finally {
    session.server.closeAllConnections()
    session.server.close()
  }
})
test('OpenAI multi-candidate generation and reference editing send correct request types', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options])
    return Response.json({ data: [{ b64_json: 'YQ==' }, { b64_json: 'Yg==' }] })
  })
  const args = { model: 'gpt-image-2', prompt: 'A painted lake.', count: 2 }
  const results = await imageRequest(args, 'placeholder')
  assert.equal(results.length, 2)
  assert.ok(calls[0][0].endsWith('/generations'))
  assert.equal(JSON.parse(calls[0][1].body).n, 2)
  await imageRequest({ ...args, assets: results }, 'placeholder')
  assert.ok(calls[1][0].endsWith('/edits'))
  assert.equal(calls[1][1].body.getAll('image[]').length, 2)
})
test('CLI adapters handle both event streams in isolated command fixtures', async () => {
  const cwd = fs.mkdtempSync(join(tmpdir(), 'quire-fixture-'))
  const original = process.env.PATH
  try {
    process.env.PATH = cwd + ':' + original
    for (const provider of ['codex', 'claude']) {
      const event =
        provider === 'codex'
          ? { type: 'item.completed', item: { type: 'agent_message', text: 'Hello' } }
          : { event: { delta: { type: 'text_delta', text: 'Hello' } } }
      fs.writeFileSync(
        join(cwd, provider),
        "#!/bin/sh\ncat > '" +
          join(cwd, 'stdin') +
          "'\nprintf '%s\\0' \"$@\" > '" +
          join(cwd, 'args') +
          "'\nprintf '%s\\n' '" +
          JSON.stringify(event) +
          "'\n",
        { mode: 0o700 },
      )
      const parts = []
      assert.equal(
        await generate({ provider, model: 'sample' }, 'Hello', { onText: (x) => parts.push(x) }),
        'Hello',
      )
      assert.deepEqual(parts, ['Hello'])
      assert.equal(fs.readFileSync(join(cwd, 'stdin'), 'utf8'), 'Hello')
      const args = fs.readFileSync(join(cwd, 'args'), 'utf8').split('\0')
      const flag = provider === 'codex' ? '-c' : '--append-system-prompt'
      const at = args.indexOf(flag)
      assert.ok(at >= 0)
      assert.equal(
        args[at + 1],
        provider === 'codex'
          ? 'developer_instructions=' + JSON.stringify(fictionInstructions)
          : fictionInstructions,
      )
    }
  } finally {
    process.env.PATH = original
    fs.rmSync(cwd, { recursive: true })
  }
})
test('standalone skill can plan, append, review, approve, and export without a provider', () => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'quire-cli-')),
    file = join(dir, 'book.json'),
    data = join(dir, 'data')
  const cli = (cmd, ...params) =>
    execFileSync(process.execPath, ['skill/quire-novel/cli.mjs', cmd, file, ...params], {
      encoding: 'utf8',
    })
  try {
    cli('init', 'Trial', 'Writer')
    const exported = cli('prompt', 'outline')
    assert.match(exported, /Trial/)
    assert.ok(exported.startsWith(fictionInstructions + '\n\n'))
    assert.equal(exported.split(fictionInstructions).length, 2)
    assert.equal(JSON.parse(exported.split('\n\n').at(-1)).project.title, 'Trial')
    fs.writeFileSync(data, response('a'))
    cli('ingest', 'write', data)
    fs.writeFileSync(
      data,
      JSON.stringify({ edits: [{ before: 'test passage', after: 'fine passage' }] }),
    )
    const [edit] = JSON.parse(cli('ingest', 'review', data))
    cli('accept', '1', edit.id)
    assert.match(cli('markdown'), /A fine passage/)
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
})
