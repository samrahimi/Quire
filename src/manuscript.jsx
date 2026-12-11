import { Agent } from './assistant'
import { historyRows } from './history.mjs'
import { restoreChapter } from '../skill/quire-novel/story.mjs'
import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  Check,
  Sparkles,
  X,
  PenLine,
  ArrowRight,
  ArrowLeft,
  History,
  RefreshCw,
  MessagesSquare,
  Highlighter,
  MessageSquarePlus,
  SlidersHorizontal,
  Trash2,
  Bold,
  Italic,
  Undo2,
  Redo2,
  Expand,
  MessageSquare,
} from 'lucide-react'
import { diffWords } from 'diff'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Field, Modal, useStudio, uuid, words } from './studio'
import { readingHTML, selectedRange } from './reading.mjs'
import { applyEdits, checkpoint, locate } from '../skill/quire-novel/workflow.mjs'

export function Reader({ draft }) {
  const s = useStudio()
  const c = draft
    ? {
        title: draft.title || (draft.interrupted ? 'Recovered chapter' : 'Writing…'),
        text: draft.text,
        notes: [],
        edits: [],
      }
    : s.ch
  const root = useRef()
  const [sel, setSel] = useState(null),
    [action, setAction] = useState(null),
    [body, setBody] = useState('')
  const html = useMemo(() => readingHTML(c), [c])
  function selection(e) {
    if (draft) return
    const item = selectedRange(root.current, c.text)
    setSel(item || null)
    s.setQuote(item ? { chapter: s.index + 1, before: item.before, start: item.start } : null)
    if (!item) {
      const span = e.target.closest('[data-pos]')
      if (span) s.setPoint(+span.dataset.pos, span.textContent.length, 'clicked paragraph')
    }
  }
  useEffect(() => {
    if (draft) return
    const dismiss = (e) => {
      if (e.target.closest('.composer,.reviewTabs,.agentToggle')) setSel(null)
    }
    document.addEventListener('pointerdown', dismiss)
    const parent = root.current.parentElement
    const key = 'read-' + c.id
    parent.scrollTop = Number(localStorage.getItem(key) || 0)
    const track = () => {
      localStorage.setItem(key, parent.scrollTop)
      setSel(null)
    }
    parent.addEventListener('scroll', track)
    return () => {
      parent.removeEventListener('scroll', track)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [])
  function reset(keep = false) {
    if (keep !== true) s.setQuote(null)
    setAction(null)
    setSel(null)
    setBody('')
    window.getSelection().removeAllRanges()
  }
  function note(apply) {
    const n = { id: uuid(), before: sel.before, start: sel.start, body }
    if (action === 'manual') {
      const edit = { ...n, after: body, reason: 'Your revision' }
      s.update(c.id, applyEdits(c, [edit]))
    } else {
      s.update(c.id, { notes: [...c.notes, n] })
      s.setReview(true)
      s.setTab('Notes')
      if (apply) s.reviewChapters({ notes: true, auto: true, onlyId: n.id })
    }
    reset()
  }
  function expand() {
    const { start, before } = sel
    reset()
    s.job('Expanding passage', async () => {
      const data = await s.structured('expand', { text: c.text, before, start })
      if (typeof data.after !== 'string' || !data.after.trim()) throw Error('No expansion returned.')
      s.update(c.id, (live) => ({
        edits: [
          ...live.edits,
          { id: uuid(), before, start, after: data.after, reason: 'Expanded passage' },
        ],
      }))
      s.setTab('Edits')
      s.setReview(true)
    })
  }
  return (
    <div className="page">
      <div className="paper">
        <header className="chaptertitle">
          <div className="eyebrow">
            {draft
              ? draft.interrupted
                ? 'Partial draft'
                : 'Live draft'
              : words(c.text).toLocaleString() +
                ' words · ' +
                Math.max(1, Math.ceil(words(c.text) / 240)) +
                ' min read'}
          </div>
          <h1>{c.title}</h1>
          <div className="ornament">
            <i />✦<i />
          </div>
        </header>
        <article
          ref={root}
          className={/^[A-Za-z]{2}/.test(c.text) ? 'prose dropcap' : 'prose'}
          onMouseUp={selection}
          onKeyUp={selection}
          onClick={(e) => {
            const id = e.target.closest('mark')?.dataset.anchor
            if (id && window.getSelection().isCollapsed) {
              const note = c.notes.find((n) => n.id === id),
                item = note || c.edits.find((x) => x.id === id)
              if (item)
                s.setPoint(locate(c.text, item), item.before.length, note ? 'note' : 'suggestion', item)
              s.setReview(true)
              s.setTab(c.notes.some((n) => n.id === id) ? 'Notes' : 'Edits')
              setTimeout(
                () => document.getElementById('item-' + id)?.scrollIntoView({ block: 'center' }),
                50,
              )
            }
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {draft?.interrupted && (
          <div className="actions">
            <button className="primary" onClick={() => s.keepDraft(true)}>
              Keep partial chapter
            </button>
            <button className="outlinebtn" onClick={() => s.keepDraft(false)}>
              Discard partial
            </button>
          </div>
        )}
        {!draft && (
          <footer className="pageturn">
            <button disabled={!s.index} onClick={() => s.openChapter(s.index - 1)}>
              <ArrowLeft />
              Previous
            </button>
            <button
              disabled={!s.book.chapters[s.index + 1] && !s.draft}
              onClick={() => s.openChapter(s.index + 1)}
            >
              Next chapter <ArrowRight />
            </button>
          </footer>
        )}
      </div>
      {sel && !action && (
        <div
          className="selection"
          onMouseDown={(e) => e.preventDefault()}
          style={{
            top: Math.max(60, sel.rect.top - 49),
            left: Math.max(10, Math.min(innerWidth - 387, sel.rect.left)),
          }}
        >
          <button onClick={() => setAction('note')}>
            <MessageSquarePlus />
            Note
          </button>
          <button
            onClick={() => {
              setBody(sel.before)
              setAction('manual')
            }}
          >
            <PenLine />
            Edit
          </button>
          <button disabled={!!s.busy} onClick={expand}>
            <Sparkles />
            Expand
          </button>
          <button
            disabled={!!s.busy}
            onClick={() => {
              s.setQuote({ before: sel.before, start: sel.start, chapter: s.index + 1 })
              s.showAgent()
              reset(true)
            }}
          >
            <MessagesSquare />
            Ask
          </button>
          <button onClick={reset}>
            <X />
          </button>
        </div>
      )}
      {action && sel && (
        <Modal title={action === 'note' ? 'Add a note' : 'Edit passage'} close={reset}>
          <blockquote>{sel.before}</blockquote>
          <Field
            label={action === 'note' ? 'What should change?' : 'Replacement'}
            value={body}
            set={setBody}
            rows="5"
            autoFocus
          />
          <div className="actions">
            <button
              className="primary"
              disabled={action === 'note' && !body.trim()}
              onClick={() => note(false)}
            >
              {action === 'note' ? 'Save note' : 'Apply edit'}
            </button>
            {action === 'note' && (
              <button
                className="outlinebtn"
                disabled={!body.trim() || !!s.busy}
                onClick={() => note(true)}
              >
                <Sparkles />
                Apply with AI
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

function Diff({ item }) {
  return (
    <p className="diff">
      {diffWords(item.before, item.after).map(({ added, removed, value }, i) =>
        added ? (
          <ins key={i}>{value}</ins>
        ) : removed ? (
          <del key={i}>{value}</del>
        ) : (
          <React.Fragment key={i}>{value}</React.Fragment>
        ),
      )}
    </p>
  )
}
function Revision({ item, note }) {
  const s = useStudio(),
    c = s.ch
  const [manual, set] = useState(false),
    [text, type] = useState(note ? item.body : item.after)
  const offset = locate(c.text, item),
    stale = offset < 0
  const jump = () => {
    if (!stale) s.navigate(offset, item.before.length, note ? 'note' : 'suggestion', item)
    else s.notify('The original passage is no longer in this chapter.')
  }
  function remove() {
    s.update(
      c.id,
      note
        ? {
            notes: c.notes.filter((x) => x.id !== item.id),
            edits: c.edits.filter((x) => x.noteId !== item.id),
          }
        : { edits: c.edits.filter((x) => x.id !== item.id) },
    )
  }
  function apply() {
    if (note) {
      s.update(c.id, {
        notes: c.notes.map((n) => (n.id === item.id ? { ...n, body: text } : n)),
        edits: c.edits.filter((e) => e.noteId !== item.id),
      })
      set(false)
    } else {
      try {
        s.update(c.id, applyEdits(c, [{ ...item, after: text }]))
      } catch (e) {
        s.notify(e.message, true)
      }
    }
  }
  return (
    <section
      className="revision"
      id={'item-' + item.id}
      onClick={(e) => {
        if (!e.target.closest('button,textarea,input,label,footer')) jump()
      }}
    >
      <button className="reason" onClick={jump}>
        {note ? <MessageSquare /> : <Sparkles />}
        {note ? 'Your note' : item.reason}
      </button>
      {note ? (
        <>
          <blockquote>{item.before}</blockquote>
          {!manual && <p>{item.body}</p>}
        </>
      ) : (
        <Diff item={{ ...item, after: text }} />
      )}
      {stale && <p className="warning">This passage changed. Select it again.</p>}
      {manual && <Field rows="4" label={note ? 'Note' : 'Replacement'} value={text} set={type} />}
      <footer>
        {note && !manual ? (
          <button
            className="soft"
            disabled={stale || !!s.busy}
            onClick={() => s.reviewChapters({ notes: true, onlyId: item.id })}
          >
            <Sparkles />
            Suggest edit
          </button>
        ) : (
          <button disabled={stale && !note} className="soft" onClick={apply}>
            <Check />
            {note ? 'Save' : 'Accept'}
          </button>
        )}
        <button
          className="icon"
          title={manual ? 'Cancel changes' : 'Edit'}
          onClick={() => {
            type(note ? item.body : item.after)
            set(!manual)
          }}
        >
          {manual ? <Undo2 /> : <PenLine />}
        </button>
        <button className="icon" title={note ? 'Delete note' : 'Reject'} onClick={remove}>
          {note ? <Trash2 /> : <X />}
        </button>
      </footer>
    </section>
  )
}
function Versions() {
  const s = useStudio(),
    c = s.ch
  const versions = useMemo(() => historyRows(c), [c])
  return (
    <div className="cards">
      {!versions.length && (
        <div className="hint">
          <History />
          <b>No revisions yet</b>
          <p>Changes to this chapter will appear here.</p>
        </div>
      )}
      {versions.map(({ snapshot: h, spots }, i) => (
        <section
          key={h.at + '-' + i}
          className="version revision"
          onClick={(e) => {
            if (!e.target.closest('button')) s.navigate(spots[0].start, spots[0].length)
          }}
        >
          <small>{new Date(h.at).toLocaleString()}</small>
          <b>{h.label || 'Text edit'}</b>
          {spots.map((p, j) => (
            <button
              key={j}
              className="historySnippet"
              onClick={() =>
                s.navigate(p.start, p.length, 'history', {
                  version: i + 1,
                  before: p.old,
                  after: p.fresh,
                })
              }
            >
              <span>
                {p.left}
                <del>{p.old}</del> <ins>{p.fresh}</ins>
                {p.right}
              </span>
            </button>
          ))}
          <button
            className="outlinebtn restore"
            onClick={() => {
              s.setEditing(false)
              s.update(c.id, restoreChapter(c, h))
              s.navigate(spots[0].start, spots[0].length)
            }}
          >
            Restore version
          </button>
        </section>
      ))}
    </div>
  )
}
export function Review() {
  const s = useStudio(),
    c = s.ch
  const [dialog, open] = useState(null)
  const [auto, setAuto] = useState(false),
    [all, setAll] = useState(false),
    [guidance, type] = useState('')

  const agent = s.tab === 'Agent',
    history = s.tab === 'History',
    notes = s.tab === 'Notes'
  const items = c ? (notes ? c.notes : c.edits) : []
  const canClear = !!s.book.chat?.length && !s.busy && !s.pending
  return (
    <aside className={'review ' + (agent ? 'agentPanel' : '')}>
      <header>
        <h2>
          {agent ? 'Quire agent' : history ? 'Chapter history' : notes ? 'Chapter notes' : 'Review'}
        </h2>
        {c && (
          <button
            className="icon"
            title="Rewrite chapter"
            disabled={!!s.busy}
            onClick={() => s.setTask({ tool: 'rewrite', chapter: s.index + 1 })}
          >
            <RefreshCw />
          </button>
        )}
        {agent && (
          <button
            className="icon"
            title="Clear conversation"
            aria-label="Clear conversation"
            disabled={!canClear}
            onClick={() => open('clearChat')}
          >
            <Trash2 />
          </button>
        )}
        <button className="icon" title="Close panel" onClick={() => s.setReview(false)}>
          <X />
        </button>
      </header>
      <div className="tabs reviewTabs">
        {['Edits', 'Notes', 'History', 'Agent'].map((x) => (
          <button
            key={x}
            disabled={!c && x !== 'Agent'}
            title={x === 'History' ? 'Chapter history' : x}
            className={s.tab === x ? 'on' : ''}
            onClick={() => {
              if (x !== 'Agent' && s.screen !== 'Manuscript') s.go('Manuscript')
              s.setTab(x)
            }}
          >
            {x}
            {(x === 'Edits' || x === 'Notes') && !!c?.[x.toLowerCase()].length && (
              <span>{c[x.toLowerCase()].length}</span>
            )}
          </button>
        ))}
      </div>
      {agent ? (
        <Agent />
      ) : history ? (
        <Versions key={c.id} />
      ) : (
        <>
          <div className="cards" key={c.id + s.tab}>
            {items.map((n) => (
              <Revision key={n.id} note={notes} item={n} />
            ))}
            {!items.length && (
              <div className="hint">
                {notes ? <Highlighter /> : <Sparkles />}
                <b>{notes ? 'Highlight a passage' : 'No pending edits'}</b>
                <p>
                  {notes
                    ? 'Select text as you read to add a note.'
                    : 'Ask for a review or select a passage to suggest a change.'}
                </p>
              </div>
            )}
          </div>
          <div className="reviewBottom">
            {notes && !!items.length && (
              <button
                className="primary full"
                disabled={!!s.busy}
                onClick={() => s.reviewChapters({ notes: true, auto: true })}
              >
                Apply chapter notes
              </button>
            )}
            <button
              className="outlinebtn full"
              disabled={!!s.busy}
              onClick={() => {
                setAuto(false)
                open('review')
              }}
            >
              <Sparkles />
              AI review
              <SlidersHorizontal />
            </button>
          </div>
        </>
      )}
      {dialog === 'clearChat' && (
        <Modal title="Clear conversation?" close={() => open(null)}>
          <p>
            This removes all chat messages for this book. Your manuscript, notes and revision history
            will stay as they are.
          </p>
          {s.deletePrompt && <p>The pending request to delete chapters will also be canceled.</p>}
          <div className="actions">
            <button autoFocus className="outlinebtn" onClick={() => open(null)}>
              Cancel
            </button>
            <button
              className="confirmDelete"
              disabled={!canClear}
              onClick={() => {
                s.clearConversation()
                open(null)
              }}
            >
              Clear conversation
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'review' && (
        <Modal title="AI review" close={() => open(null)}>
          <div className="selects">
            {['This chapter', 'Whole manuscript'].map((x, i) => (
              <button key={x} className={all === !!i ? 'chosen' : ''} onClick={() => setAll(!!i)}>
                {x}
              </button>
            ))}
          </div>
          <Field
            label="Editorial direction"
            rows="4"
            placeholder="Check the timeline, simplify the action…"
            value={guidance}
            set={type}
          />
          <label className="check">
            <input type="checkbox" checked={auto} onChange={() => setAuto(!auto)} />
            Apply edits automatically
          </label>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                open(null)
                s.reviewChapters({ auto, all, guidance })
              }}
            >
              {auto ? 'Review and apply' : 'Propose edits'}
            </button>
            <button
              className="outlinebtn"
              onClick={() => {
                open(null)
                s.reviewChapters({ auto, all, guidance, notes: true })
              }}
            >
              Use notes only
            </button>
          </div>
        </Modal>
      )}
    </aside>
  )
}

export function RichEditor() {
  const s = useStudio(),
    c = s.ch
  const first = useRef(true),
    latest = useRef(s),
    last = useRef(c.text)
  latest.current = s
  const [suggestion, set] = useState(null)
  function cursor({ editor: ed }) {
    const state = latest.current
    state.editorRef.current = ed
    const { from, to } = ed.state.selection,
      doc = ed.state.doc
    if (from === to) {
      state.setQuote(null)
      return
    }
    const before = doc.textBetween(from, to, '\n')
    if (!before) return
    const raw = state.current(c.id).text
    const prefix = doc.textBetween(0, from, '\n')
    const order = prefix.split(before).length - 1
    let start = -1
    for (let n = 0; n <= order; n++) {
      start = raw.indexOf(before, start + 1)
      if (start < 0) break
    }
    state.setQuote({
      before,
      chapter: state.index + 1,
      start: start >= 0 ? start : undefined,
      source: 'editor',
    })
  }
  const editor = useEditor({
    onSelectionUpdate: cursor,
    onFocus: cursor,
    extensions: [
      StarterKit.configure({ link: false }),
      Markdown,
      Placeholder.configure({ placeholder: 'Start writing…' }),
    ],
    content: c.text,
    contentType: 'markdown',
    onUpdate({ editor }) {
      const text = editor.getMarkdown()
      last.current = text
      const now = Date.now(),
        checkpointNeeded = first.current === true || now - first.current > 20000
      latest.current.update(c.id, (old) => ({
        text,
        ...(checkpointNeeded ? { history: checkpoint(old) } : {}),
      }))
      first.current = now
      cursor({ editor })
    },
  })
  useEffect(() => {
    if (editor && last.current !== c.text) {
      last.current = c.text
      editor.commands.setContent(c.text, { contentType: 'markdown', emitUpdate: false })
      first.current = true
    }
  }, [c.text, editor])
  useEffect(() => {
    s.editorRef.current = editor
    return () => {
      if (s.editorRef.current === editor) s.editorRef.current = null
    }
  }, [editor, s.editorRef])
  if (!editor) return null
  const assist = () => {
    const { from, to } = editor.state.selection,
      doc = editor.state.doc
    const before = doc.textBetween(from, to, '\n')
    s.job(before ? 'Expanding' : 'Completing', async () => {
      const data = await s.structured(before ? 'expand' : 'complete', {
        before,
        prefix: doc.textBetween(0, from, '\n').slice(-8000),
        suffix: doc.textBetween(to, doc.content.size, '\n').slice(0, 4000),
      })
      if (editor.isDestroyed || editor.state.doc !== doc)
        throw Error('Text changed. Ask again at the new cursor position.')
      if (typeof data.after !== 'string') throw Error('No suggestion returned.')
      set({ after: data.after, from, to, doc, before })
    })
  }
  return (
    <div
      className="page editorPage"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          if (!s.busy) assist()
        }
      }}
    >
      <div className="editorTools">
        {[
          ['Bold', Bold, 'toggleBold'],
          ['Italic', Italic, 'toggleItalic'],
          ['Undo', Undo2, 'undo'],
          ['Redo', Redo2, 'redo'],
        ].map(([label, Icon, action]) => (
          <button
            className="icon"
            key={label}
            title={label}
            onClick={() => editor.chain().focus()[action]().run()}
          >
            <Icon />
          </button>
        ))}
        <button
          className="soft"
          onClick={assist}
          disabled={!!s.busy}
          title="Select a phrase to expand, or leave the cursor in place to complete. ⌘ Enter"
        >
          <Sparkles />
          Complete / expand
        </button>
      </div>
      <div className="paper">
        <input
          className="chapterInput"
          aria-label="Chapter title"
          value={c.title}
          onChange={(e) => s.update(c.id, { title: e.target.value })}
        />
        <EditorContent className="prose" editor={editor} />
      </div>
      {suggestion && (
        <Modal
          title={suggestion.before ? 'Expand selection' : 'Continue writing'}
          close={() => set(null)}
        >
          <Field
            label="Suggestion"
            rows={6}
            value={suggestion.after}
            set={(after) => set({ ...suggestion, after })}
          />
          <button
            className="primary"
            onClick={() => {
              if (editor.state.doc === suggestion.doc)
                editor
                  .chain()
                  .focus()
                  .insertContentAt(
                    { from: suggestion.from, to: suggestion.to },
                    { type: 'text', text: suggestion.after },
                  )
                  .run()
              else s.notify('Text changed. Try again.', true)
              set(null)
            }}
          >
            Insert
          </button>
        </Modal>
      )}
    </div>
  )
}
