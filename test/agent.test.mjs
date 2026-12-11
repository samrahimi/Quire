import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as id } from 'node:crypto'
import { newBook, chapter, applyEdits, checkpoint } from '../skill/quire-novel/workflow.mjs'
import {
  mergeOutline,
  performAndSync,
  markOutline,
  restoreChapter,
} from '../skill/quire-novel/story.mjs'
import { runAgent, validateEffect } from '../skill/quire-novel/agent.mjs'
import { changes, historyRows } from '../src/history.mjs'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
function fixture() {
  return {
    ...newBook(id(), 'Harbor'),
    synopsis: 'Lina takes a ferry.',
    characters: [{ id: 'A', name: 'Lina', role: 'Lead', details: 'The courier.' }],
    beats: [{ id: 'B', title: 'Leaving', details: 'Lina leaves.' }],
    chapters: [
      chapter('one', 'One', 'Lina waits.'),
      { ...chapter('two', 'Two', 'Lina boards.'), covered: ['B'] },
    ],
  }
}
const parse = (p) => JSON.parse(p.split('\n\n').at(-1))
const rename = { tool: 'revise_outline', target: 'A', direction: 'Rename Lina to Eva.' }
const run = {
  id,
  json: async (mode, p) => {
    const data = parse(p)
    if (p.includes('You are Quire,'))
      return {
        message: 'Changing the name.',
        tools: [rename, { tool: 'replace', before: 'Lina', after: 'Eva', all: true }],
      }
    if (p.includes('Revise the outline'))
      return {
        characters: [{ id: 'A', name: 'Eva' }],
        synopsis: 'Eva takes a ferry.',
        beats: [{ id: 'B', details: 'Eva leaves.' }],
      }
    assert.equal(data.oldOutline.characters[0].name, 'Lina')
    if (data.number === 2) assert.equal(data.previousEnding, 'Eva waits.')
    return {
      edits: [{ before: 'Lina', after: 'Eva' }],
      summary: data.text.replace('Lina', 'Eva'),
      covered: data.number === 2 ? ['B'] : [],
    }
  },
}
test('outline patches preserve identities, accept inserts and deletes and retain the original manual baseline', () => {
  const b = fixture()
  const n = mergeOutline(
    b,
    {
      characters: [{ id: 'A', name: 'Mira' }],
      beats: [
        { id: 'B', remove: true },
        { title: 'Home', details: 'Return.' },
      ],
    },
    id,
  )
  assert.equal(n.characters[0].id, 'A')
  assert.notEqual(n.beats[0].id, 'B')
  assert.equal(markOutline(n, { synopsis: 'Next' }).outlineBase.synopsis, b.synopsis)
  assert.throws(() => mergeOutline(b, { characters: [{ id: 'alien', remove: true }] }, id))
})
test('agent rename cascades through all chapters once, even with redundant replacement', async () => {
  const b = fixture()
  const { book } = await runAgent(b, [{ role: 'user', text: 'Rename Lina' }], {}, run)
  assert.equal(b.chapters[0].text, 'Lina waits.')
  assert.deepEqual(
    book.chapters.map((c) => c.text),
    ['Eva waits.', 'Eva boards.'],
  )
  assert.deepEqual(
    book.chapters.map((c) => c.summary),
    ['Eva waits.', 'Eva boards.'],
  )
  assert.deepEqual(book.chapters[1].covered, ['B'])
  assert.equal(book.chapters[0].history.length, 1)
  assert.equal(book.outlineBase, null)
})
test('invalid late patches and cancellation leave original outline and chapters untouched', async () => {
  const b = fixture(),
    old = structuredClone(b)
  await assert.rejects(
    performAndSync(b, rename, {
      id,
      json: (m, p) =>
        parse(p).number === 2
          ? { edits: [{ before: 'missing', after: 'new' }], summary: '', covered: [] }
          : run.json(m, p),
    }),
    /ambiguous/,
  )
  assert.deepEqual(b, old)
  await assert.rejects(performAndSync(b, rename, { ...run, signal: AbortSignal.abort() }))
})
test('in-place rewrite restores prose, coverage and summary from the history entry', async () => {
  const b = fixture()
  const n = await performAndSync(
    b,
    { tool: 'rewrite', chapter: 2, direction: 'Less jargon' },
    {
      id,
      json: (m, p) => {
        assert.equal(m, 'writing')
        assert.equal(parse(p).previousEnding, 'Lina waits.')
        return { text: 'She waves.', summary: 'A wave.', covered: [] }
      },
    },
  )
  assert.equal(n.chapters.length, 2)
  assert.equal(n.chapters[1].id, b.chapters[1].id)
  assert.equal(n.chapters[0], b.chapters[0])
  const restored = restoreChapter(n.chapters[1], n.chapters[1].history[0])
  assert.equal(restored.text, 'Lina boards.')
  assert.deepEqual(restored.covered, ['B'])
  assert.equal(restored.summary, '')
})
test('agent inspects text then uses it in a second tool round and updates continuity', async () => {
  const b = fixture()
  const result = await runAgent(
    b,
    [],
    { chapter: 1 },
    {
      id,
      json: async (m, p) => {
        const { results } = parse(p)
        if (!results.length) return { message: 'Checking', tools: [{ tool: 'read', chapter: 1 }] }
        assert.equal(results[0].result.text, 'Lina waits.')
        return {
          message: 'Ready',
          tools: [
            { tool: 'edit', chapter: 1, edits: [{ before: 'waits', after: 'sleeps' }] },
            { tool: 'continuity', chapter: 1, summary: 'Sleep', covered: [] },
          ],
        }
      },
    },
  )
  assert.equal(result.book.chapters[0].text, 'Lina sleeps.')
  assert.equal(result.book.chapters[0].summary, 'Sleep')
  assert.deepEqual(result.steps, ['read · chapter 1', 'edit · chapter 1', 'continuity · chapter 1'])
})
test('manual baseline, legacy snapshots, multiple passages and subsequent shifts are mapped to current text', () => {
  const original =
    'Opening words. '.repeat(100) +
    'In the harbor, home waited. ' +
    'Distant words. '.repeat(50) +
    'Final note.'
  let c = chapter(id(), 'Demo', original)
  c = applyEdits(c, [
    { before: 'home', after: 'the village', id: '1' },
    { before: 'Final', after: 'Closing', id: '2' },
  ])
  c.history = [{ text: original, notes: [], edits: [], at: 0 }]
  c = { ...c, history: checkpoint(c), text: 'A prefix. ' + c.text }
  const spots = historyRows(c)[1].spots
  assert.equal(spots.length, 2)
  assert.equal(spots[0].old, 'home')
  assert.equal(spots[0].fresh, 'the village')
  assert.equal(spots[0].start, c.text.indexOf('the village'))
  assert.equal(spots[1].start, c.text.indexOf('Closing'))
  assert.equal(changes('Moon', 'Moon').length, 0)
  assert.ok(changes('A storm came.', 'A storm.').length)
})
test('agent cannot call external commands or supply arbitrary reference assets', async () => {
  const b = fixture()
  assert.throws(() => validateEffect(b, { tool: 'cover', reference: 'somewhere' }))
  assert.throws(() => validateEffect(b, { tool: 'view', dialog: 'untrusted' }))
  await assert.rejects(performAndSync(b, { tool: 'shell' }, run), /Unknown/)
})
test('standalone skill previews operations separately and rejects stale approvals', () => {
  const d = fs.mkdtempSync(tmpdir() + '/quire-action-'),
    book = d + '/book.json',
    op = d + '/input.json',
    preview = d + '/preview.json'
  const cli = (cmd, ...args) =>
    execFileSync(process.execPath, ['skill/quire-novel/cli.mjs', cmd, book, ...args], { stdio: 'pipe' })
  try {
    fs.writeFileSync(book, JSON.stringify(fixture()))
    fs.writeFileSync(op, JSON.stringify({ tool: 'replace', all: true, before: 'Lina', after: 'Eva' }))
    cli('propose', op, preview)
    assert.match(fs.readFileSync(book, 'utf8'), /Lina waits/)
    cli('approve', preview)
    assert.match(fs.readFileSync(book, 'utf8'), /Eva waits/)
    assert.throws(() => cli('approve', preview))
  } finally {
    fs.rmSync(d, { recursive: true })
  }
})
test('highlighted duplicate phrases target only the precise selection and reject stale offsets', async () => {
  const b = fixture()
  b.chapters[0].text = 'A Mercedes stopped. His Mercedes stalled.'
  const start = b.chapters[0].text.lastIndexOf('Mercedes')
  const focus = {
    chapter: 1,
    selection: { chapter: 1, start, before: 'Mercedes' },
    scene: { visibleText: b.chapters[0].text },
  }
  const env = {
    id,
    json: async (mode, p) => {
      const snapshot = parse(p).focus
      assert.equal(snapshot.scene.visibleText, b.chapters[0].text)
      return { message: 'Only the second driver.', tools: [{ tool: 'edit_selection', after: 'Honda' }] }
    },
  }
  const { book } = await runAgent(b, [], focus, env)
  assert.equal(book.chapters[0].text, 'A Mercedes stopped. His Honda stalled.')
  await assert.rejects(
    runAgent(b, [], { ...focus, selection: { ...focus.selection, start: start - 2 } }, env),
    /Select the passage/,
  )
})
