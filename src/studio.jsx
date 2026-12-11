import { useActivity, Timer } from './activity'
import { markOutline } from '../skill/quire-novel/story.mjs'
import React, { useState, useRef, useEffect, createContext, useContext } from 'react'
import { createPortal } from 'react-dom'
import { X, LoaderCircle, Check, AlertCircle } from 'lucide-react'
import {
  newBook,
  prompt,
  parseJSON,
  writeSeries,
  chapter,
  proposals,
  applyEdits,
  locate,
} from '../skill/quire-novel/workflow.mjs'

export const api = window.quire
export const uuid = () => crypto.randomUUID()
export const words = (text) => (text.match(/\S+/g) || []).length
export const Studio = createContext(null)
export const useStudio = () => useContext(Studio)
export const pretty = (e) =>
  String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
export function Modal({ title, children, close, wide = false }) {
  useEffect(() => {
    function escape(e) {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [close])
  return createPortal(
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className={'modal ' + (wide ? 'wide' : '')} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button title="Close" className="icon" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  )
}
export function Field({ label, value, set, rows, placeholder, ...other }) {
  const Tag = rows ? 'textarea' : 'input'
  return (
    <label className="field">
      {label}
      <Tag
        value={value ?? ''}
        rows={rows}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        {...other}
      />
    </label>
  )
}
export function useCover(id) {
  const [src, set] = useState(null)
  useEffect(() => {
    let live = true
    set(null)
    if (id)
      api.cover(id).then((s) => {
        if (live) set(s)
      })
    return () => {
      live = false
    }
  }, [id])
  return src
}
export function useController(initial) {
  const [books, setBooks] = useState(initial.books)
  const [book, setBook] = useState(initial.book)
  const ref = useRef(book)
  const [settings, setSettings] = useState(initial.settings)
  const [screen, go] = useState(initial.partial || book?.chapters.length ? 'Manuscript' : 'Story')
  const [modal, show] = useState(null)
  const [index, select] = useState(
    initial.partial?.index ??
      Math.min(
        Math.max(0, (book?.chapters.length || 1) - 1),
        Number(localStorage['chapter-' + book?.id]) || 0,
      ),
  )
  useEffect(() => {
    if (book) localStorage['chapter-' + book.id] = index
  }, [index, book?.id])
  const [review, setReview] = useState(innerWidth > 1110)
  const [tab, setTab] = useState('Edits')
  const [editing, setEditing] = useState(false)
  const activity = useActivity()
  const [busy, wait] = useState('')
  const [toast, say] = useState(null)
  const [draft, setDraft] = useState(initial.partial || null)
  const [saved, setSaved] = useState(true)
  const [phone, setPhone] = useState(null)
  const lastSave = useRef(),
    lock = useRef(null),
    seq = useRef(0),
    timer = useRef()
  const notify = (message, error = false, undo) => {
    clearTimeout(timer.current)
    say({ message, error, undo })
    timer.current = setTimeout(() => say(null), error || undo ? 12000 : 4200)
  }
  const save = (b) => {
    const version = ++seq.current
    setSaved(false)
    lastSave.current = api.save(b)
    lastSave.current
      .then(() => {
        if (seq.current === version) setSaved(true)
      })
      .catch((e) => notify('Save failed. ' + pretty(e), true))
  }
  function change(data) {
    const delta = typeof data === 'function' ? data(ref.current) : data
    const next =
      ['synopsis', 'characters', 'beats'].some((k) => k in delta) && !('outlineBase' in delta)
        ? markOutline(ref.current, delta)
        : { ...ref.current, ...delta }
    ref.current = next
    setBook(next)
    save(next)
    return next
  }
  function update(id, patch) {
    return change((b) => ({
      chapters: b.chapters.map((c) =>
        c.id === id ? { ...c, ...(typeof patch === 'function' ? patch(c) : patch) } : c,
      ),
    }))
  }
  function current(id) {
    return ref.current.chapters.find((c) => c.id === id)
  }
  useEffect(
    () =>
      api.annotation(({ id, chapterId, note }) => {
        if (id === ref.current?.id) {
          update(chapterId, (c) => ({ notes: [...c.notes, note] }))
          notify('Note received from your phone')
        }
      }),
    [],
  )
  async function switchBook(b) {
    if (lock.current) return
    await api.share(null)
    setPhone(null)
    await api.save(b)
    say(null)
    activity.clear()
    ref.current = b
    setBook(b)
    setBooks(await api.list())
    setDraft(null)
    setTab('Edits')
    select(0)
    setEditing(false)
    go(b.chapters.length ? 'Manuscript' : 'Story')
    show(null)
  }
  function openChapter(i) {
    go('Manuscript')
    select(i)
    setEditing(false)
  }
  function job(label, fn) {
    if (lock.current) return
    const ac = new AbortController()
    lock.current = ac
    wait(label)
    activity.begin(label)
    // Reveal activity for slow UI tasks. Do not reopen a panel the writer just closed.
    const timer = setTimeout(() => {
      if (innerWidth > 1110 && !ac.signal.aborted) {
        setReview(true)
        setTab('Agent')
      }
    }, 1300)
    const keepView = () => clearTimeout(timer)
    window.addEventListener('pointerdown', keepView, { once: true })
    return Promise.resolve()
      .then(() => fn(ac.signal))
      .then(() => activity.finish(ac.signal.aborted ? 'Stopped' : 'Complete'))
      .catch((e) => {
        activity.finish(ac.signal.aborted ? 'Stopped' : 'Failed')
        notify(ac.signal.aborted ? 'Stopped. Completed work is saved.' : pretty(e), !ac.signal.aborted)
      })
      .finally(() => {
        keepView()
        window.removeEventListener('pointerdown', keepView)
        wait('')
        lock.current = null
      })
  }
  async function request(mode, payload, onText, label, config = settings) {
    lock.current?.signal.throwIfAborted()
    const id = uuid(),
      image = mode === 'image'
    const cfg = image ? { model: config.image } : config[mode]
    const update = activity.row(label, mode, {
      model: cfg.model,
      effort: cfg.reasoning,
      phase: image ? 'Preparing artwork' : 'Waiting for response',
    })
    const off = api.stream((msg) => {
      if (msg.id !== id) return
      if (msg.activity) {
        update({ ...msg.activity, ...(msg.activity.summary ? { phase: 'Reasoning' } : {}) })
      } else if (typeof msg.text === 'string') {
        update({ phase: 'Receiving text', chars: msg.text.length })
        onText?.(msg.text)
      }
    })
    try {
      const result = await (image
        ? api.images({ ...payload, id })
        : api.generate({ id, mode, prompt: payload, streamProse: !!onText }))
      update({
        end: Date.now(),
        phase: image
          ? result.length + (result.length === 1 ? ' design returned' : ' designs returned')
          : 'Response received',
        ...(!image ? { chars: result.length } : {}),
      })
      return result
    } catch (error) {
      const status = lock.current?.signal.aborted ? 'Stopped' : 'Failed'
      update({ end: Date.now(), status, phase: status })
      throw error
    } finally {
      off()
    }
  }
  const send = (mode, text, onText, label) =>
    request(mode, text, onText, label || (mode === 'writing' ? 'Writing' : 'Editing'))
  const images = (data, config) =>
    request('image', data, null, data.ids.length ? 'Revising cover art' : 'Creating cover art', config)
  async function structured(task, data = {}, mode = 'editing') {
    const labels = {
      outline: 'Building synopsis, cast and beats',
      loglines: 'Exploring story ideas',
      notes: 'Applying reader notes',
      review: 'Reviewing prose',
      expand: 'Expanding a passage',
      complete: 'Suggesting a continuation',
    }
    const result = await send(mode, prompt(task, ref.current, data), null, labels[task])
    lock.current?.signal.throwIfAborted()
    return parseJSON(result)
  }
  function beginWriting(all, steering, limit) {
    if (draft?.text) return notify('Keep or discard the interrupted draft first.', true)
    let partial = null,
      lastSnapshot = 0
    const snapshot = (draft) =>
      api
        .partial({ id: ref.current.id, draft })
        .catch((e) => notify('Draft recovery failed. ' + pretty(e), true))
    const start = ref.current.chapters.length
    show(null)
    openChapter(start)
    setDraft({ index: start, text: '' })
    job('Writing', async (signal) => {
      try {
        const message = await writeSeries(
          ref.current,
          (text, stream) =>
            send('writing', text, stream, 'Drafting chapter ' + (ref.current.chapters.length + 1)),
          {
            all,
            steering,
            limit,
            id: uuid,
            signal,
            progress(part, i) {
              const current = { title: part.title, text: part.text, index: i }
              partial = part.text ? current : null
              if (partial && Date.now() - lastSnapshot > 1000) {
                snapshot(partial)
                lastSnapshot = Date.now()
              }
              setDraft(current)
            },
            async commit(result, previous) {
              const next = change((b) => ({
                chapters: [...b.chapters, result.chapter],
                finished: result.finished,
              }))
              await lastSave.current
              activity.step(
                'Saved chapter ' +
                  next.chapters.length +
                  ' · ' +
                  words(result.chapter.text).toLocaleString() +
                  ' words',
              )
              partial = null
              lastSnapshot = 0
              await snapshot(null)
              setDraft(null)
              if (all && !result.finished) select((i) => (i === previous.chapters.length ? i + 1 : i))
              return next
            },
          },
        )
        notify(message || (ref.current.finished ? 'Final chapter saved' : 'Chapter saved'))
      } finally {
        if (partial) await snapshot(partial)
        setDraft(partial ? { ...partial, interrupted: true } : null)
        select((i) => Math.max(0, Math.min(i, ref.current.chapters.length - (partial ? 0 : 1))))
      }
    })
  }
  function keepDraft(keep) {
    const i = ref.current.chapters.length
    if (keep)
      change((b) => ({
        finished: false,
        chapters: [...b.chapters, chapter(uuid(), draft.title || 'Chapter ' + (i + 1), draft.text)],
      }))
    api.partial({ id: ref.current.id, draft: null }).catch((e) => notify(pretty(e), true))
    setDraft(null)
    select(keep ? i : Math.max(0, i - 1))
  }
  function reviewChapters({ all, auto, notes, guidance = '', onlyId }) {
    const targets = ref.current.chapters.filter(
      (c, i) => (all || i === index) && c.text.trim() && (!notes || c.notes.length),
    )
    if (!targets.length) return notify('No passages in this scope.')
    show(null)
    setReview(true)
    setEditing(false)
    setTab('Edits')
    job('Reviewing', async (signal) => {
      let count = 0,
        skipped = 0
      for (const [n, target] of targets.entries()) {
        signal.throwIfAborted()
        wait('Reviewing ' + (n + 1) + ' of ' + targets.length)
        const c = current(target.id)
        activity.step('Chapter ' + (n + 1) + ' of ' + targets.length + ' · ' + c.title)
        const sourceNotes = notes
          ? c.notes.filter((x) => (!onlyId || x.id === onlyId) && locate(c.text, x) >= 0)
          : []
        if (notes && !sourceNotes.length) {
          skipped++
          continue
        }
        const r = await structured(notes ? 'notes' : 'review', {
          guidance,
          chapter: c.title,
          text: c.text,
          notes: sourceNotes,
        })
        const live = current(c.id)
        if (live.text !== c.text) {
          skipped++
          continue
        }
        const edits = proposals(live, r.edits, sourceNotes).filter(
          (e) =>
            !live.edits.some((x) => x.start === e.start && x.before === e.before && x.after === e.after),
        )
        skipped += r.edits.length - edits.length
        if (edits.length)
          update(c.id, auto ? applyEdits(live, edits) : { edits: [...live.edits, ...edits] })
        activity.step(edits.length + (auto ? ' edits applied' : ' edits proposed'))
        count += edits.length
      }
      notify(
        `${count} edit${count === 1 ? '' : 's'} ${auto ? 'applied' : 'proposed'}${skipped ? ' · ' + skipped + ' stale, duplicate or ambiguous items skipped' : ''}`,
      )
    })
  }
  const ch = book?.chapters[index]
  return {
    books,
    setBooks,
    book,
    ref,
    change,
    update,
    current,
    settings,
    setSettings,
    screen,
    go,
    modal,
    show,
    index,
    select,
    ch,
    review,
    setReview,
    tab,
    setTab,
    editing,
    setEditing,
    busy,
    wait,
    toast,
    say,
    notify,
    draft,
    saved,
    phone,
    setPhone,
    job,
    activity,
    images,
    send,
    structured,
    beginWriting,
    openChapter,
    reviewChapters,
    keepDraft,
    switchBook,
    cancel() {
      lock.current?.abort()
      api.cancel()
    },
    newProject: (title, author) => switchBook(newBook(uuid(), title, author)),
    async importBook() {
      try {
        const b = await api.importBook()
        if (b) await switchBook(b)
      } catch (e) {
        notify(pretty(e), true)
      }
    },
  }
}
export function Status() {
  const { busy, toast, cancel, say, draft, pending, index, activity, showAgent } = useStudio()
  return (
    <>
      {busy && (
        <div className="progress">
          <LoaderCircle className="spin" />
          <button className="openActivity" title="Show agent activity" onClick={showAgent}>
            <span>{busy}</span>
            {activity.trace && <Timer start={activity.trace.start} end={activity.trace.end} />}
          </button>
          <button onClick={cancel}>Stop</button>
        </div>
      )}
      {toast?.undo ? (
        <div role="status" className="toast">
          <Check />
          {toast.message}
          <button
            className="undoDelete"
            disabled={!!busy || !!draft || !!pending}
            onClick={() => {
              say(null)
              toast.undo(index)
            }}
          >
            Undo
          </button>
          <button aria-label="Dismiss" onClick={() => say(null)}>
            <X />
          </button>
        </div>
      ) : (
        toast && (
          <button onClick={() => say(null)} className={'toast ' + (toast.error ? 'error' : '')}>
            {toast.error ? <AlertCircle /> : <Check />}
            {toast.message}
            <X />
          </button>
        )
      )}
    </>
  )
}
