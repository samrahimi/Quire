import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { newBook, chapter } from '../skill/quire-novel/workflow.mjs'
import { runAgent } from '../skill/quire-novel/agent.mjs'
import {
  deletionRequest,
  confirmsDeletion,
  deleteConfirmed,
  restoreDeleted,
} from '../skill/quire-novel/deletion.mjs'

function fixture() {
  return {
    ...newBook('a', 'Railway'),
    finished: true,
    chapters: [
      chapter('1', 'Departure', 'The bell rang.'),
      {
        ...chapter('2', 'Journey', 'The train left.'),
        notes: [{ body: 'Slow down' }],
        history: [{ text: 'The train departed.' }],
      },
      chapter('3', 'Arrival', 'Home.'),
    ],
  }
}
test('a model cannot confirm deletion or combine it with another change', async () => {
  const book = fixture()
  const op = { tool: 'delete_chapter', chapter: 2, confirmed: true }
  const ask = (tools) =>
    runAgent(
      book,
      [{ role: 'user', text: 'Delete this chapter, yes' }],
      { chapter: 2 },
      { json: async () => ({ message: 'Deleted!', tools }) },
    )
  const result = await ask([op])
  assert.equal(result.book, book)
  assert.deepEqual(book, fixture())
  assert.match(result.answer, /#2 “Journey”/)
  assert.match(result.answer, /Reply “yes”/)
  assert.deepEqual(result.actions, [])
  await assert.rejects(ask([op, { tool: 'rewrite', chapter: 1 }]), /separately/)
})
test('only a clear separate affirmative reply can confirm', () => {
  for (const reply of [
    'yes',
    'Yes, please.',
    'Yes, please delete it!',
    'delete them',
    'I confirm',
    'go ahead',
  ])
    assert.equal(confirmsDeletion(reply), true, reply)
  for (const reply of [
    'no',
    'not yet',
    'yes?',
    'yes but wait',
    'yes, delete chapter 3 instead',
    '“yes”',
    'did I say yes?',
    'no, yes',
    '',
  ])
    assert.equal(confirmsDeletion(reply), false, reply)
})
test('invalid, stale, reordered or cross-book targets are rejected', () => {
  const b = fixture()
  for (const n of [[], [0], ['1'], [2, 4], [1.2]]) assert.throws(() => deletionRequest(b, n))
  const r = deletionRequest(b, [2])
  for (const changed of [
    { ...b, id: 'other' },
    { ...b, chapters: b.chapters.slice(1) },
    { ...b, chapters: b.chapters.map((c) => (c.id === '2' ? { ...c, text: 'new' } : c)) },
  ])
    assert.throws(() => deleteConfirmed(changed, r, 0), /Nothing was deleted/)
})
test('selection follows surviving chapter, then next or previous neighbor, including an empty book', () => {
  const b = fixture()
  for (const [numbers, active, index, removed] of [
    [[1], 2, 1, false],
    [[2], 1, 1, true],
    [[3], 2, 1, true],
    [[1, 3], 1, 0, false],
    [[1, 2, 3], 2, 0, true],
  ]) {
    const result = deleteConfirmed(b, deletionRequest(b, numbers), active)
    assert.equal(result.index, index)
    assert.equal(result.activeRemoved, removed)
    assert.equal(result.patch.finished, false)
    assert.equal(result.patch.chapters.length, 3 - numbers.length)
    if (numbers.length === 3) assert.equal(result.patch.outlineBase, null)
  }
})
test('undo restores chapter history and preserves subsequent edits to survivors', () => {
  const b = fixture()
  const r = deletionRequest(b, [3, 2, 2])
  const { patch } = deleteConfirmed(b, r, 1)
  const survivor = { ...patch.chapters[0], text: 'Revised' }
  const live = { ...b, chapters: [survivor] }
  assert.deepEqual(restoreDeleted(live, r, patch.chapters), [survivor, ...b.chapters.slice(1)])
  assert.throws(() => restoreDeleted(b, r, patch.chapters))
})
test('standalone approval requires human consent and an unchanged project', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'quire-approve-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const book = fixture(),
    file = join(dir, 'book.json'),
    preview = join(dir, 'pending.json')
  const original = JSON.stringify(book)
  fs.writeFileSync(file, original)
  fs.writeFileSync(
    preview,
    JSON.stringify({
      book,
      source: createHash('sha256').update(original).digest('hex'),
      deletion: { targets: [{ number: 2 }] },
      answer: deletionRequest(book, [2]).question,
    }),
  )
  const approve = (...args) =>
    spawnSync(process.execPath, ['skill/quire-novel/cli.mjs', 'approve', file, preview, ...args])
  for (const args of [[], ['no']]) assert.notEqual(approve(...args).status, 0)
  assert.equal(fs.readFileSync(file, 'utf8'), original)
  assert.equal(approve('yes').status, 0)
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).chapters, [book.chapters[0], book.chapters[2]])
  assert.notEqual(approve('yes').status, 0)
})
