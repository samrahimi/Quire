#!/usr/bin/env node
import fs from 'node:fs'
import { fictionInstructions } from './fiction.mjs'
import { abliterationDefaults } from './abliteration.mjs'
import { routerDefaults } from './router.mjs'
import { confirmsDeletion, deletionRequest, deleteConfirmed } from './deletion.mjs'
import { performAndSync } from './story.mjs'
import { runAgent } from './agent.mjs'
import { createHash, randomUUID as id } from 'node:crypto'
import {
  newBook,
  prompt,
  parseJSON,
  normalizeOutline,
  writeSeries,
  models,
  finishChapter,
  proposals,
  applyEdits,
  locate,
} from './workflow.mjs'
import { generate } from './providers.mjs'

const [cmd, file, task, param, options] = process.argv.slice(2)
const read = (f) => fs.readFileSync(f, 'utf8')
const print = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2))
const keyFor = (provider) =>
  provider === 'compatible'
    ? process.env.QUIRE_API_KEY
    : provider === 'abliteration'
      ? process.env.ABLITERATION_API_KEY
      : provider === 'openrouter'
        ? process.env.OPENROUTER_API_KEY
        : provider === 'gemini'
          ? process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
          : undefined
const providerFor = (role) =>
  process.env.QUIRE_PROVIDER || (process.env.OPENROUTER_API_KEY ? 'openrouter' : models[role].provider)
const modelFor = (provider, role) =>
  process.env['QUIRE_' + role.toUpperCase() + '_MODEL'] ||
  process.env.QUIRE_MODEL ||
  (provider === 'abliteration'
    ? abliterationDefaults[role]
    : provider === 'openrouter'
      ? routerDefaults[role].model
      : provider === 'gemini'
        ? models[role].model
        : null)
const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
async function main() {
  if (!cmd || cmd === 'help' || !file)
    return print(`Use Node 22 or newer. Commands:
init path.json "Title" "Author"
prompt path.json TASK [input.json]
ingest path.json TASK response.txt [input.json]
run path.json TASK [input.json]
accept|reject path.json CHAPTER_NUMBER EDIT_ID
markdown path.json
propose path.json operation.json preview.json
agent path.json "Request" preview.json
approve path.json preview.json [affirmative reply for deletion only]
TASK is loglines, outline, write, review, notes, complete or expand. See SKILL.md.`)
  if (cmd === 'init') {
    fs.writeFileSync(file, JSON.stringify(newBook(id(), task, param), null, 2), {
      flag: 'wx',
      mode: 0o600,
    })
    return
  }
  let original = read(file)
  const b = JSON.parse(original)
  const save = () => {
    if (read(file) !== original) throw Error('Project changed on disk. Kept the newer copy.')
    const tmp = file + '.' + id() + '.tmp'
    const content = JSON.stringify(b, null, 2)
    fs.writeFileSync(tmp, content, { mode: 0o600, flush: true })
    fs.copyFileSync(file, file + '.prev')
    fs.renameSync(tmp, file)
    original = content
  }
  const hash = createHash('sha256').update(original).digest('hex')
  if (cmd === 'approve') {
    const preview = JSON.parse(read(task))
    if (preview.source !== hash || preview.book.id !== b.id)
      throw Error('Project changed. Generate a fresh proposal.')
    if (preview.deletion) {
      if (!confirmsDeletion(param || ''))
        throw Error('Chapter deletion requires a separate affirmative reply. Nothing was deleted.')
      const request = deletionRequest(
        b,
        preview.deletion.targets.map((t) => t.number),
      )
      if (request.question !== preview.answer) throw Error('Deletion targets changed. Ask again.')
      Object.assign(b, deleteConfirmed(b, request, 0).patch)
      b.chat = [
        ...(preview.book.chat || []),
        { role: 'user', text: param },
        { role: 'assistant', text: 'Deleted ' + request.names + '.' },
      ].slice(-120)
    } else Object.assign(b, preview.book)
    save()
    return
  }
  if (cmd === 'propose' || cmd === 'agent') {
    if (!param || fs.existsSync(param)) throw Error('Specify a new preview filename.')
    const send = (mode, text, onText) => {
      const provider = providerFor(mode)
      const model = modelFor(provider, mode)
      return generate(
        {
          provider,
          model,
          baseURL: process.env.QUIRE_BASE_URL,
          reasoning: process.env.QUIRE_REASONING || models[mode].reasoning,
        },
        text,
        {
          key: keyFor(provider),
          signal: controller.signal,
          onText,
        },
      )
    }
    const env = {
      id,
      signal: controller.signal,
      send,
      json: async (m, t) => parseJSON(await send(m, t)),
      status: console.error,
      crop: () => {
        throw Error('Cover cropping needs the desktop app.')
      },
    }
    const chat = [...(b.chat || []), { role: 'user', text: task }]
    const result =
      cmd === 'agent'
        ? await runAgent(b, chat, { chapter: b.chapters.length || null }, env)
        : { book: await performAndSync(b, JSON.parse(read(task)), env) }
    if (result.actions?.length) throw Error('Use Quire desktop to perform interface actions.')
    if (cmd === 'agent')
      result.book = {
        ...result.book,
        chat: [...chat, { role: 'assistant', text: result.answer }].slice(-120),
      }
    if (result.deletion)
      result.deletion = { targets: result.deletion.targets.map(({ number }) => ({ number })) }
    fs.writeFileSync(param, JSON.stringify({ ...result, source: hash }, null, 2), {
      mode: 0o600,
      flag: 'wx',
    })
    print(result.answer || 'Review ' + param + ' before applying.')
    return
  }
  if (cmd === 'markdown')
    return print(
      ['# ' + b.title, b.author, ...b.chapters.map((c) => '## ' + c.title + '\n\n' + c.text)].join(
        '\n\n',
      ),
    )
  if (['accept', 'reject'].includes(cmd)) {
    const c = b.chapters[Number(task) - 1]
    const edit = c?.edits.find((e) => e.id === param)
    if (!edit) throw Error('Unknown chapter or edit ID.')
    if (cmd === 'accept') Object.assign(c, applyEdits(c, [edit]))
    else c.edits = c.edits.filter((e) => e.id !== param)
    return save()
  }
  if (!['prompt', 'run', 'ingest'].includes(cmd)) throw Error('Unknown command. Use help.')
  const opt = cmd === 'ingest' ? options : param
  const input = opt ? JSON.parse(read(opt)) : {}
  const c = b.chapters[(input.chapterNumber || 1) - 1]
  const selection = ['review', 'notes'].includes(task)
  if (selection && !c) throw Error('Choose an existing chapter.')
  const notes = task === 'notes' ? c.notes.filter((n) => locate(c.text, n) >= 0) : []
  if (task === 'notes' && !notes.length) throw Error('No current notes on this chapter.')
  const args = selection
    ? { chapter: c.title, text: c.text, notes, guidance: input.guidance || '' }
    : task === 'write'
      ? { steering: input.steering || '', nextChapter: b.chapters.length + 1 }
      : task === 'loglines'
        ? { avoid: b.loglines }
        : input
  const request = prompt(task, b, args)
  if (cmd === 'prompt') return print([fictionInstructions, request].join('\n\n'))
  const editing = ['notes', 'review', 'expand', 'complete'].includes(task)
  const role = editing ? 'editing' : 'writing'
  const provider = providerFor(role),
    model = modelFor(provider, role),
    reasoning = process.env.QUIRE_REASONING || models[role].reasoning
  if (cmd === 'run' && !model) throw Error('Set QUIRE_MODEL to the model ID for your provider.')
  const ask = (text, onText) =>
    generate({ provider, model, baseURL: process.env.QUIRE_BASE_URL, reasoning }, text, {
      key: keyFor(provider),
      signal: controller.signal,
      onText,
    })
  const append = (result) => {
    b.chapters.push(result.chapter)
    b.finished = result.finished
    save()
    console.error('Saved ' + result.chapter.title)
    return b
  }
  if (task === 'write' && cmd === 'run') {
    if (input.all && !b.beats.length) throw Error('Define beats before automatic writing.')
    const limit = input.limit ?? 30
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw Error('Set limit between 1 and 100.')
    let offset = 0
    const message = await writeSeries(b, ask, {
      id,
      signal: controller.signal,
      all: input.all === true,
      steering: args.steering,
      limit,
      progress(d) {
        if (d.text.length > offset) {
          process.stdout.write(d.text.slice(offset))
          offset = d.text.length
        }
      },
      commit(result) {
        offset = 0
        console.log()
        return append(result)
      },
    })
    if (message) console.error(message)
    return
  }
  const raw = cmd === 'ingest' ? read(param) : await ask(request)
  if (task === 'write') return append(finishChapter(raw, b, id()))
  const data = parseJSON(raw)
  if (task === 'outline') Object.assign(b, normalizeOutline(data, id))
  else if (task === 'loglines') {
    if (
      !Array.isArray(data.loglines) ||
      !data.loglines.length ||
      !data.loglines.every((x) => typeof x === 'string')
    )
      throw Error('Expected loglines.')
    b.loglines = [...new Set(data.loglines)]
  } else if (selection) {
    const edits = proposals(c, data.edits, notes, id).filter(
      (n) => !c.edits.some((x) => x.before === n.before && x.after === n.after && x.start === n.start),
    )
    if (input.auto === true) Object.assign(c, applyEdits(c, edits))
    else c.edits.push(...edits)
    save()
    return print(edits)
  } else return print(data)
  save()
  print(data)
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
