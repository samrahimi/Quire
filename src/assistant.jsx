import { ActivityCard } from './activity'
import {
  deletionRequest,
  confirmsDeletion,
  deleteConfirmed,
  restoreDeleted,
} from '../skill/quire-novel/deletion.mjs'
import { useFocus } from './focus.mjs'
import React, { useState, useRef, useEffect } from 'react'
import {
  ArrowUp,
  BookOpen,
  Check,
  Sparkles,
  Sun,
  Moon,
  Coffee,
  MessagesSquare,
  RefreshCw,
  ArrowRight,
} from 'lucide-react'
import { api, Field, Modal, useStudio, uuid, pretty, words, useCover } from './studio'
import { parseJSON, coverPrompt } from '../skill/quire-novel/workflow.mjs'
import { performAndSync, outlineOf } from '../skill/quire-novel/story.mjs'
import { runAgent } from '../skill/quire-novel/agent.mjs'
import { changes, jumpTo } from './history.mjs'

async function crop(book, op) {
  const art = new Image()
  art.src = await api.cover(book.covers[op.index - 1])
  await art.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 1600
  canvas.height = 2560
  const { zoom = 1, x = 50, y = 50 } = op
  if (
    ![x, y, zoom].every(Number.isFinite) ||
    x < 0 ||
    x > 100 ||
    y < 0 ||
    y > 100 ||
    zoom < 1 ||
    zoom > 4
  )
    throw Error('Invalid cover crop.')
  const scale = Math.max(1600 / art.width, 2560 / art.height) * zoom
  const w = art.width * scale,
    h = art.height * scale
  canvas.getContext('2d').drawImage(art, ((1600 - w) * x) / 100, ((2560 - h) * y) / 100, w, h)
  const cover = await api.store(canvas.toDataURL('image/jpeg', 0.97))
  return { ...book, covers: [...book.covers, cover], cover }
}
export function useAssistant(s, font, setFont) {
  const [pending, stage] = useState(null),
    [task, setTask] = useState(null),
    [live, track] = useState(''),
    [quote, setQuote] = useState(null)
  const [deleteDialog, setDeleteDialog] = useState(null)
  const [deletePrompt, setDeletePrompt] = useState(null)
  const [input, type] = useState('')
  const previous = useRef({ screen: s.screen, id: s.book?.id })
  const focus = useFocus(s, quote, setQuote)
  const navigate = (start, length, source = 'history', record) => {
    focus.setPoint(start, length, source, record)
    if (s.screen !== 'Manuscript') s.go('Manuscript')
    s.setEditing(false)
    if (innerWidth <= 1110) s.setReview(false)
    requestAnimationFrame(() => requestAnimationFrame(() => jumpTo(start, length)))
  }
  const chat = (role, text, extra = {}) => {
    return s.change((b) => ({ chat: [...(b.chat || []), { role, text, ...extra }].slice(-120) }))
  }
  function showAgent() {
    focus.preserve()
    s.setReview(true)
    s.setTab('Agent')
  }
  function removeChapters(request, reply) {
    if (s.busy || s.draft || pending) return
    setDeleteDialog(null)
    setDeletePrompt(null)
    const before = s.ref.current
    const transcript = (message) =>
      reply
        ? {
            chat: [
              ...(before.chat || []),
              { role: 'user', text: reply },
              { role: 'assistant', text: message },
            ].slice(-120),
          }
        : {}
    if (reply && !confirmsDeletion(reply)) {
      s.change(transcript('Nothing was deleted.'))
      return
    }
    try {
      const { patch, index, activeRemoved } = deleteConfirmed(before, request, s.index)
      const saved = s.change({ ...patch, ...transcript('Deleted ' + request.names + '.') })
      s.select(index)
      if (activeRemoved) {
        s.setEditing(false)
        setQuote(null)
      }
      const count = request.targets.length
      s.notify(count === 1 ? 'Chapter deleted' : count + ' chapters deleted', false, (currentIndex) => {
        try {
          const live = s.ref.current
          const chapters = restoreDeleted(live, request, patch.chapters)
          const active = live.chapters[currentIndex]?.id
          s.change({
            chapters,
            finished: before.finished,
            ...(!live.chapters.length ? { outlineBase: before.outlineBase } : {}),
            ...(reply && live.chat?.includes(saved.chat.at(-1))
              ? {
                  chat: [
                    ...(live.chat || []),
                    { role: 'assistant', text: 'Deletion undone. Restored ' + request.names + '.' },
                  ].slice(-120),
                }
              : {}),
          })
          s.select(
            (activeRemoved && index === currentIndex) || !active
              ? s.index
              : chapters.findIndex((c) => c.id === active),
          )
          s.notify(count === 1 ? 'Chapter restored' : 'Chapters restored')
        } catch (e) {
          s.notify(pretty(e), true)
        }
      })
    } catch (e) {
      if (reply) s.change(transcript(pretty(e)))
      else s.notify(pretty(e), true)
    }
  }
  function run(op, question) {
    if (pending || s.busy) return
    if (s.draft) return s.notify('Keep or discard your partial chapter first.', true)
    if (question && deletePrompt) {
      type('')
      setQuote(null)
      removeChapters(deletePrompt, question)
      return
    }
    const agent = !!question
    const snapshot = agent ? focus.capture() : null
    const base = agent
      ? chat('user', question, {
          quote: snapshot.selection?.before,
          location: snapshot.activeEntry?.name || snapshot.chapterTitle || snapshot.screen,
        })
      : s.ref.current
    if (agent) {
      type('')
      setQuote(null)
      showAgent()
    }
    setTask(null)
    s.show(null)
    track('')
    const heading = agent
      ? 'Agent request'
      : op.tool === 'rewrite'
        ? 'Chapter rewrite'
        : op.tool === 'cascade'
          ? 'Continuity check'
          : 'Outline revision'
    s.job(heading, async (signal) => {
      let drafted
      const env = {
        signal,
        id: uuid,
        send: s.send,
        crop,
        status: (label) => {
          s.wait(label)
          if (label.startsWith('Checking chapter') || label.startsWith('Reading '))
            s.activity.step(label)
        },
        tool: (label, kind) => s.activity.row(label, kind),
        drafted: (b) => {
          drafted = b
        },
        report: s.activity.step,
        progress: (part, i) =>
          track(
            (part.title || 'Chapter ' + (i + 1)) +
              ' · ' +
              words(part.text) +
              ' words\n' +
              part.text.slice(-450),
          ),
        async json(mode, text, label) {
          signal.throwIfAborted()
          const raw = await s.send(mode, text, null, label || heading)
          signal.throwIfAborted()
          return parseJSON(raw)
        },
      }
      try {
        const result = agent
          ? await runAgent(
              base,
              base.chat,
              {
                ...snapshot,
                reading: font,
                models: {
                  writing: s.settings.writing,
                  editing: s.settings.editing,
                  image: { model: s.settings.image, provider: s.settings.imageProvider },
                },
              },
              env,
            )
          : { book: await performAndSync(base, op, env), actions: [] }
        if (result.deletion) {
          if (s.ref.current !== base)
            throw Error('The project changed. Please ask again. Nothing was deleted.')
          chat('assistant', result.answer)
          setDeletePrompt(result.deletion)
          return
        }
        const changed = result.book !== base || result.actions.length > 0
        if (s.ref.current !== base && changed)
          throw Error(
            'The project changed while I worked. I kept the latest edits. Please run the request again.',
          )
        if (agent)
          chat(
            'assistant',
            result.answer || (changed ? 'Changes are ready to review.' : 'No changes requested.'),
            { steps: result.steps },
          )
        if (changed) stage({ ...result, base, version: s.ref.current, heading, agent, op })
      } catch (e) {
        if (agent && drafted && s.ref.current === base) {
          const answer =
            'The run stopped. Review the ' +
            (drafted.chapters.length - base.chapters.length) +
            ' completed chapter(s) before applying.'
          chat('assistant', answer)
          stage({ base, version: s.ref.current, heading, agent, actions: [], book: drafted, answer })
          return
        }
        if (agent)
          chat('assistant', signal.aborted ? 'Stopped. No staged changes were applied.' : pretty(e))
        throw e
      } finally {
        track('')
      }
    })
  }
  function discard() {
    if (pending.agent) chat('assistant', 'Proposal discarded. No changes applied.')
    stage(null)
  }
  function accept() {
    const { version, book, agent, actions, op } = pending
    if (version !== s.ref.current) {
      s.notify('The project changed. Discard and run this request again.', true)
      return
    }
    stage(null)
    const saved = s.change({ ...book, chat: version.chat })
    if (agent) chat('assistant', 'Approved the proposal.', { steps: actions.map((a) => a.tool) })
    if (op?.tool === 'rewrite') {
      s.openChapter(op.chapter - 1)
      s.setReview(true)
      s.setTab('History')
    }
    if (op?.tool === 'outline') s.go('Outline')
    if (agent && saved.chapters.length > version.chapters.length) s.openChapter(version.chapters.length)
    if (!actions.length) {
      s.notify('Changes applied')
      return
    }
    s.job('Finishing actions', async (signal) => {
      let settings = s.settings
      for (const a of actions) {
        signal.throwIfAborted()
        s.activity.step(
          {
            view: 'Opening workspace',
            models: 'Updating model settings',
            appearance: 'Updating appearance',
            cover: 'Preparing cover design',
            export: 'Preparing export',
          }[a.tool],
        )
        if (a.tool === 'view') {
          if (a.chapter) s.openChapter(a.chapter - 1)
          if (a.screen) s.go(a.screen)
          if (a.tab) {
            s.setReview(true)
            s.setTab(a.tab)
          }
          if (a.edit !== undefined) s.setEditing(!!a.edit)
          if (a.dialog) s.show(a.dialog)
        } else if (a.tool === 'models') {
          const prev = settings[a.role]
          const next =
            a.role === 'image'
              ? a.model
              : {
                  provider: a.provider || prev.provider,
                  reasoning:
                    a.reasoning ||
                    (a.provider && a.provider !== prev.provider ? 'default' : prev.reasoning),
                  model: a.model,
                }
          settings = await api.config({
            [a.role]: next,
            ...(a.role === 'image' && a.provider ? { imageProvider: a.provider } : {}),
          })
          s.setSettings(settings)
        } else if (a.tool === 'appearance') {
          setFont((prev) => ({
            ...prev,
            ...Object.fromEntries(
              ['theme', 'size', 'face', 'leading'].filter((k) => a[k] != null).map((k) => [k, a[k]]),
            ),
          }))
        } else if (a.tool === 'cover') {
          const ids = a.reference ? [saved.covers[a.reference - 1]] : []
          const result = await s.images(
            {
              ids,
              count: a.count || 1,
              prompt: coverPrompt(saved, a.direction || '', !!ids.length),
            },
            settings,
          )
          signal.throwIfAborted()
          s.change((b) => ({ covers: [...b.covers, ...result] }))
          s.go('Cover')
          chat('assistant', 'Added ' + result.length + ' design(s) to cover history.')
        } else if (a.tool === 'export') {
          const file = await api.export({
            book: s.ref.current,
            format: a.format,
            variant: a.variant || 'standard',
          })
          chat('assistant', file ? 'Saved ' + file : 'Export cancelled.')
        }
      }
    })
  }
  useEffect(() => {
    const last = previous.current
    previous.current = { screen: s.screen, id: s.book?.id }
    if (
      last.id === s.book?.id &&
      last.screen === 'Outline' &&
      s.screen !== 'Outline' &&
      s.book?.outlineBase &&
      !s.busy &&
      !pending &&
      !s.draft
    )
      run({ tool: 'cascade' })
  }, [s.screen, s.book?.id])
  useEffect(() => {
    type('')
    setQuote(null)
    setDeleteDialog(null)
    setDeletePrompt(null)
    setTask(null)
    stage(null)
  }, [s.book?.id])
  return {
    deleteDialog,
    setDeleteDialog,
    deletePrompt,
    clearConversation() {
      if (s.busy || pending || !s.ref.current.chat?.length) return
      setDeletePrompt(null)
      track('')
      s.activity.clear()
      s.change({ chat: [] })
    },
    askDelete: (n) => setDeleteDialog(deletionRequest(s.ref.current, [n])),
    removeChapters,
    task,
    setTask,
    run,
    discard,
    accept,
    pending,
    live,
    input,
    type,
    showAgent,
    navigate,
    ...focus,
    quote,
    setQuote,
    font,
    setFont,
  }
}

export function Theme() {
  const { font, setFont } = useStudio()
  return (
    <div className="selects themes">
      {[
        ['light', Sun],
        ['dark', Moon],
        ['sepia', Coffee],
      ].map(([theme, Icon]) => (
        <button
          key={theme}
          aria-pressed={(font.theme || 'light') === theme}
          className={(font.theme || 'light') === theme ? 'chosen' : ''}
          onClick={() => setFont({ ...font, theme })}
        >
          <Icon />
          {theme}
        </button>
      ))}
    </div>
  )
}
export function Agent() {
  const s = useStudio(),
    messages = s.book.chat || [],
    end = useRef()
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [s.book.chat, s.busy, s.activity.trace?.start])
  const examples = s.ch
    ? [
        'Rewrite this chapter with less jargon.',
        'Check the timeline across the book.',
        'Update this chapter’s summary and beats.',
      ]
    : ['Pitch five original loglines.', 'Build the synopsis, cast and beats from my premise.']
  function submit() {
    if (s.input.trim() && !s.busy && !s.pending && !s.draft) s.run(null, s.input.trim())
  }
  return (
    <>
      <div className="cards conversation">
        {!messages.length && !s.busy && (
          <div className="agentIntro">
            <MessagesSquare />
            <h3>Work on your story</h3>
            <p>
              Ask a question, plan a scene or change something across the book. You’ll see proposed
              changes before they’re applied.
            </p>
            {examples.map((x) => (
              <button key={x} onClick={() => s.type(x)}>
                {x}
                <ArrowRight />
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={'bubble ' + m.role}>
            {m.quote && <blockquote>{m.quote}</blockquote>}
            {m.text}
            {m.steps?.length > 0 && <small>{m.steps.join(' · ')}</small>}
          </div>
        ))}
        {s.activity.trace && (
          <ActivityCard key={s.activity.trace.start} run={s.activity.trace} live={s.live} />
        )}
        <div ref={end} />
      </div>
      <div className="composer">
        <div
          className="contextLabel"
          title="Quire uses the visible passage, selection and active field when you send a message."
        >
          <BookOpen />
          <span>
            {s.screen === 'Manuscript' ? s.ch?.title || 'Manuscript' : s.focusCaption || s.screen}
          </span>
        </div>
        {s.quote && (
          <button className="quoted" onClick={() => s.setQuote(null)}>
            “{s.quote.before.slice(0, 75)}” ×
          </button>
        )}
        <textarea
          aria-label="Message the agent"
          placeholder={s.deletePrompt ? 'Reply yes to delete or no to cancel…' : 'Ask Quire to help…'}
          rows={3}
          value={s.input}
          onChange={(e) => s.type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="row">
          <small>{s.draft ? 'Resolve draft to continue' : s.settings.editing.model}</small>
          <button
            className="primary"
            title="Send message"
            disabled={!!s.busy || !!s.draft || !s.input.trim()}
            onClick={submit}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
    </>
  )
}
export function Direction() {
  const s = useStudio(),
    op = s.task,
    rewrite = op.tool === 'rewrite'
  const [text, type] = useState(''),
    [mode, set] = useState('update')
  const name = rewrite ? s.book.chapters[op.chapter - 1].title : op.name
  return (
    <Modal title={rewrite ? 'Rewrite chapter' : 'Edit with AI'} close={() => s.setTask(null)}>
      <h3>{name}</h3>
      {!rewrite && (
        <div className="selects">
          {['update', 'regenerate'].map((x) => (
            <button key={x} className={mode === x ? 'chosen' : ''} onClick={() => set(x)}>
              {x === 'update' ? 'Update' : 'Regenerate'}
            </button>
          ))}
        </div>
      )}
      <Field
        label="Direction"
        rows={5}
        autoFocus
        value={text}
        set={type}
        placeholder={
          rewrite
            ? 'Use less medical jargon. Keep the discovery and ending intact.'
            : 'Describe the change and what to preserve…'
        }
      />
      <p className="muted">
        {rewrite
          ? 'Review the new draft alongside the original. The previous version will remain in History.'
          : 'Quire will adjust related outline entries and check all written chapters. Review the changes together before applying.'}
      </p>
      <button
        className="primary full"
        disabled={!!s.busy || (!text.trim() && (rewrite || mode === 'update'))}
        onClick={() =>
          s.run({ ...op, mode, direction: text.trim() || 'Generate a fresh version of ' + name + '.' })
        }
      >
        <Sparkles />
        {rewrite ? 'Generate rewrite' : 'Preview changes'}
      </button>
    </Modal>
  )
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
function Pair({ before, after }) {
  return (
    <div className="pair">
      {before && <del>{before}</del>}
      {after && <ins>{after}</ins>}
    </div>
  )
}
function OutlineDelta({ a, b }) {
  return (
    <>
      {a.synopsis !== b.synopsis && (
        <details open>
          <summary>Synopsis</summary>
          <Pair before={a.synopsis} after={b.synopsis} />
        </details>
      )}
      {['characters', 'beats'].map((k) =>
        [...new Set([...a[k], ...b[k]].map((x) => x.id))].map((id) => {
          const old = a[k].find((x) => x.id === id),
            next = b[k].find((x) => x.id === id)
          const format = (x) => x && [x.name || x.title, x.role, x.details].filter(Boolean).join(' · ')
          if (same(old, next) && a[k].indexOf(old) === b[k].indexOf(next)) return null
          const row = next || old
          return (
            <details key={id} open={!same(old, next)}>
              <summary>
                {!old
                  ? 'Add'
                  : !next
                    ? 'Remove'
                    : same(old, next)
                      ? 'Move to ' + (b[k].indexOf(next) + 1)
                      : 'Update'}{' '}
                · {row.name || row.title}
              </summary>
              <Pair before={format(old)} after={format(next)} />
            </details>
          )
        }),
      )}
    </>
  )
}
function ChapterDelta({ old, c, full, beats }) {
  const [expanded, set] = useState(full)
  const rewrite = full || !old || (c.history.at(-1)?.label === 'Chapter rewrite' && old?.text !== c.text)
  return (
    <details open={expanded} onToggle={(e) => set(e.currentTarget.open)}>
      <summary>
        {c.title} ·{' '}
        {old?.text === c.text ? 'Records and annotations' : words(c.text).toLocaleString() + ' words'}
      </summary>
      {expanded && (
        <>
          {old && old.title !== c.title && <Pair before={old.title} after={c.title} />}
          {old?.text !== c.text &&
            (rewrite ? (
              <div className="comparison">
                {old && (
                  <section>
                    <b>Original</b>
                    <p>{old.text}</p>
                  </section>
                )}
                <section>
                  <b>New draft</b>
                  <p>{c.text}</p>
                </section>
              </div>
            ) : (
              changes(old.text, c.text).map((d, i) => (
                <div key={i} className="patch">
                  <span>{c.text.slice(Math.max(0, d.start - 48), d.start)}</span>
                  <del>{d.before}</del> <ins>{d.after}</ins>
                  <span>{c.text.slice(d.start + d.after.length, d.start + d.after.length + 48)}</span>
                </div>
              ))
            ))}
          {old?.summary !== c.summary && (
            <>
              <b>Continuity</b>
              <Pair before={old?.summary} after={c.summary} />
            </>
          )}
          {!same(old?.covered, c.covered) && (
            <p>
              Completed beats ·{' '}
              {c.covered.map((id) => beats.find((x) => x.id === id)?.title || id).join(', ') || 'None'}
            </p>
          )}
          {['notes', 'edits'].map(
            (k) =>
              !same(old?.[k], c[k]) && (
                <div key={k}>
                  <b>
                    {k === 'notes' ? 'Notes' : 'Suggestions'} · {c[k].length}
                  </b>
                  {c[k].map((item) => (
                    <Pair key={item.id} before={item.before} after={item.after || item.body} />
                  ))}
                </div>
              ),
          )}
        </>
      )}
    </details>
  )
}
function CoverPreview({ id }) {
  const url = useCover(id)
  return (
    <div>
      <p>Use this cover</p>
      {url && <img width="180" src={url} />}
    </div>
  )
}
export function Preview() {
  const s = useStudio(),
    { base: a, book: b, heading, actions, op, answer } = s.pending
  const changed = b.chapters.filter((c, i) => c !== a.chapters[i] && !same(c, a.chapters[i]))
  const prior = b.outlineBase ? outlineOf(a) : a.outlineBase || outlineOf(a)
  return (
    <Modal
      title={heading}
      wide
      close={() => {
        if (window.confirm('Discard this proposal? Your saved manuscript will stay unchanged.'))
          s.discard()
      }}
    >
      <div className="proposal">
        {answer && <p>{answer}</p>}
        {[
          'title',
          'author',
          'idea',
          'style',
          'sample',
          'genres',
          'influences',
          'loglines',
          'rights',
          'target',
        ].map(
          (k) =>
            !same(a[k], b[k]) && (
              <details open key={k}>
                <summary>{k === 'idea' ? 'Premise' : k[0].toUpperCase() + k.slice(1)}</summary>
                <Pair
                  before={String(a[k])}
                  after={Array.isArray(b[k]) ? b[k].join('\n\n') : String(b[k])}
                />
              </details>
            ),
        )}
        {!same(prior, outlineOf(b)) && <OutlineDelta a={prior} b={b} />}
        {!!changed.length && (
          <h3>
            {changed.length} chapter{changed.length === 1 ? '' : 's'} affected
          </h3>
        )}
        {changed.map((c) => (
          <ChapterDelta
            key={c.id}
            c={c}
            beats={b.beats}
            old={a.chapters.find((x) => x.id === c.id)}
            full={
              op?.tool === 'rewrite' ||
              (changed.length === 1 && c.history.at(-1)?.label === 'Chapter rewrite')
            }
          />
        ))}
        {!changed.length && op?.tool === 'cascade' && (
          <p>Checked every chapter. No further changes were needed.</p>
        )}
        {b.cover !== a.cover && <CoverPreview id={b.cover} />}
        {actions.map((act, i) => (
          <p key={i}>
            {act.tool === 'cover'
              ? 'Generate ' +
                (act.count || 1) +
                ' cover design(s) using your selected image provider. ' +
                (act.direction || '')
              : act.tool + ' · ' + Object.values(act).slice(1).join(' · ')}
          </p>
        ))}
      </div>
      <div className="actions">
        <button className="primary" onClick={s.accept}>
          <Check />
          Apply changes
        </button>
        <button className="outlinebtn" onClick={s.discard}>
          Discard proposal
        </button>
      </div>
    </Modal>
  )
}
export function SyncBanner() {
  const s = useStudio()
  if (!s.book.outlineBase) return null
  return (
    <div className="sync">
      <RefreshCw />{' '}
      <span>
        Outline changed.{' '}
        {s.screen === 'Outline'
          ? 'Chapters will be checked when you leave the outline.'
          : 'Check existing chapters against the new outline.'}
      </span>
      <button className="soft" disabled={!!s.busy} onClick={() => s.run({ tool: 'cascade' })}>
        Check chapters
      </button>
    </div>
  )
}
