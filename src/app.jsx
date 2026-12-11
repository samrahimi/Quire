import { useAssistant, Direction, Preview, Theme, SyncBanner } from './assistant'
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  X,
  Feather,
  BookOpen,
  BookOpenText,
  Layers,
  Image,
  Upload,
  Download,
  ChevronDown,
  Plus,
  Settings,
  PanelLeft,
  PanelRight,
  Check,
  Smartphone,
  PenLine,
  NotebookPen,
  Sparkles,
  Library,
  ChevronRight,
  ArrowRight,
  ListChecks,
  MessagesSquare,
  RefreshCw,
} from 'lucide-react'
import {
  Studio,
  useStudio,
  api,
  Modal,
  Field,
  Status,
  useController,
  words,
  uuid,
  useCover,
  pretty,
} from './studio'
import { chapter } from '../skill/quire-novel/workflow.mjs'
import { Plan, Preferences, Publish, Cover } from './workspace'
import { Reader, Review, RichEditor } from './manuscript'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import '@fontsource/source-serif-4/400.css'
import '@fontsource/source-serif-4/400-italic.css'
import './style.css'
import './additions.css'
import './experience.css'

const nav = [
  ['Story', NotebookPen, 'Story setup'],
  ['Outline', Layers, 'Outline'],
  ['Manuscript', BookOpen, 'Manuscript'],
  ['Cover', Image, 'Cover design'],
  ['Export', Download, 'Export'],
]
function Brand() {
  return (
    <div className="brand">
      <div className="logo">
        <Feather size={23} />
      </div>
      Quire
    </div>
  )
}
function LibraryModal() {
  const s = useStudio()
  const [create, set] = useState(!s.book || s.modal === 'new')
  const [title, name] = useState(''),
    [author, by] = useState(s.book?.author || '')
  useEffect(() => {
    api.list().then(s.setBooks)
  }, [])
  return (
    <Modal title={create ? 'New novel' : 'Your library'} close={() => s.show(null)}>
      {create ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            s.newProject(title.trim() || 'Untitled novel', author.trim())
          }}
        >
          <Field label="Working title" value={title} set={name} placeholder="Untitled novel" autoFocus />
          <Field label="Author or pen name" value={author} set={by} placeholder="Your byline" />
          <button className="primary full">
            Create novel <ArrowRight />
          </button>
        </form>
      ) : (
        s.books.map((b) => (
          <button
            className="bookrow"
            key={b.id}
            onClick={async () => s.switchBook(await api.open(b.id))}
          >
            <BookOpen />
            <span>
              {b.title}
              <small>{b.author}</small>
            </span>
            {s.book.id === b.id && <Check />}
          </button>
        ))
      )}
      <div className="actions">
        {!create && (
          <button className="primary" onClick={() => set(true)}>
            <Plus />
            New novel
          </button>
        )}
        <button className="outlinebtn" onClick={s.importBook}>
          <Upload />
          Import Markdown or text
        </button>
      </div>
    </Modal>
  )
}
function DeleteChapter() {
  const s = useStudio()
  const close = () => s.setDeleteDialog(null)
  return (
    <Modal title="Delete chapter?" close={close}>
      <p className="deletionTarget">{s.deleteDialog.names}</p>
      <p>This will also remove the chapter’s notes, suggestions and revision history.</p>
      <div className="actions">
        <button autoFocus className="outlinebtn" onClick={close}>
          Cancel
        </button>
        <button
          className="confirmDelete"
          disabled={!!s.busy || !!s.draft || !!s.pending}
          onClick={() => s.removeChapters(s.deleteDialog)}
        >
          Delete chapter
        </button>
      </div>
    </Modal>
  )
}
function Side() {
  const s = useStudio(),
    b = s.book
  const art = useCover(b.cover)
  const [search, find] = useState('')
  return (
    <aside className="side">
      <Brand />
      <button
        className="project"
        disabled={!!s.busy || !!s.draft}
        onClick={() => s.show('library')}
        title="Open library"
      >
        {art ? <img src={art} /> : <Library />}
        <span>
          {b.title || 'Untitled novel'}
          <small>{b.author || 'Add an author'}</small>
        </span>
        <ChevronDown size={15} />
      </button>
      <nav>
        {nav.map(([name, Icon, label]) => (
          <button key={name} className={s.screen === name ? 'navactive' : ''} onClick={() => s.go(name)}>
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <div className="chapLabel">
        Chapters{' '}
        <button
          title="Add a blank chapter"
          disabled={!!s.busy || !!s.draft}
          onClick={() => s.show('add')}
        >
          <Plus />
        </button>
      </div>
      {b.chapters.length > 12 && (
        <input
          className="filter"
          placeholder="Find chapter"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      )}
      <div className="chaplist">
        {b.chapters.map(
          (c, i) =>
            (b.chapters.length <= 12 || c.title.toLowerCase().includes(search.toLowerCase())) && (
              <div className="chapterRow" key={c.id}>
                <button
                  className={s.screen === 'Manuscript' && i === s.index ? 'current' : ''}
                  title={c.title}
                  onClick={() => s.openChapter(i)}
                >
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <div>{c.title}</div>
                  {!!(c.notes.length + c.edits.length) && <i />}
                </button>
                <button
                  className="deleteChapter"
                  aria-label={'Delete chapter ' + (i + 1) + ' ' + c.title}
                  title={
                    s.draft
                      ? 'Keep or discard your partial chapter first'
                      : 'Delete chapter ' + (i + 1) + ' “' + c.title + '”'
                  }
                  disabled={!!s.busy || !!s.draft || !!s.pending}
                  onClick={() => s.askDelete(i + 1)}
                >
                  <X />
                </button>
              </div>
            ),
        )}
        {s.draft && (
          <button
            className={s.index === s.draft.index ? 'current' : ''}
            onClick={() => s.openChapter(s.draft.index)}
          >
            <PenLine />
            {s.draft.title || (s.draft.interrupted ? 'Recovered chapter' : 'In progress')}
          </button>
        )}
      </div>
      <div className="sidefoot">
        <button onClick={() => s.show('settings')}>
          <Settings />
          Settings
        </button>
        <small>{b.chapters.reduce((a, c) => a + words(c.text), 0).toLocaleString()} words</small>
      </div>
    </aside>
  )
}
function Writing() {
  const s = useStudio(),
    [all, mode] = useState(false),
    [text, type] = useState(''),
    [limit, setLimit] = useState('30')
  return (
    <Modal title="Write with AI" close={() => s.show(null)}>
      {s.ch && (
        <button
          className="rewriteLink outlinebtn full"
          onClick={() => {
            s.show(null)
            s.setTask({ tool: 'rewrite', chapter: s.index + 1 })
          }}
        >
          <RefreshCw />
          Rewrite {s.ch.title}
        </button>
      )}
      <div className="selects">
        {['Next chapter', 'Rest of the book'].map((x, i) => (
          <button key={x} className={!!i === all ? 'chosen' : ''} onClick={() => mode(!!i)}>
            {x}
          </button>
        ))}
      </div>
      <p className="muted">
        {all
          ? 'Each chapter is saved as it finishes. You can read along or stop at any point.'
          : 'Choose a direction for the next chapter or let the writer follow the arc.'}
      </p>
      {s.book.finished && (
        <p className="warning">This manuscript has an ending. Continuing will append a new chapter.</p>
      )}
      <Field
        label="Steering for the next chapter"
        rows="4"
        value={text}
        set={type}
        placeholder="Where should this chapter take us?"
      />
      {all && (
        <Field
          type="number"
          min="1"
          max="100"
          label="Pause after this many chapters"
          value={limit}
          set={setLimit}
        />
      )}
      <small>
        {s.settings.writing.model} · {s.book.target.toLocaleString()} words per chapter, approximately
      </small>
      <button
        disabled={!!s.busy || (all && (!s.book.beats.length || !(+limit >= 1 && +limit <= 100)))}
        className="primary full"
        onClick={() => s.beginWriting(all, text, Math.floor(+limit))}
      >
        <Sparkles />
        {all ? 'Start automatic writing' : 'Write next chapter'}
      </button>
      {all && !s.book.beats.length && (
        <button
          className="textbtn"
          onClick={() => {
            s.go('Outline')
            s.show(null)
          }}
        >
          Add narrative beats to enable automatic writing
        </button>
      )}
    </Modal>
  )
}
function AddChapter() {
  const s = useStudio(),
    [name, set] = useState('Chapter ' + (s.book.chapters.length + 1))
  return (
    <Modal title="New chapter" close={() => s.show(null)}>
      <Field label="Title" value={name} set={set} autoFocus />
      <button
        className="primary"
        disabled={!name.trim()}
        onClick={() => {
          s.change((b) => ({ chapters: [...b.chapters, chapter(uuid(), name.trim())], finished: false }))
          s.openChapter(s.book.chapters.length)
          s.setEditing(true)
          s.show(null)
        }}
      >
        Add chapter
      </button>
    </Modal>
  )
}
function Phone() {
  const s = useStudio()
  return (
    <Modal title="Read on your phone" close={() => s.show(null)}>
      <p>
        Share this manuscript and its highlights on your local Wi-Fi. Anyone with the temporary link can
        read and add notes while Quire is open. Use a trusted network. The link uses HTTP.
      </p>
      {s.phone && (
        <center>
          <img width="208" src={s.phone.qr} />
          <p className="muted phoneurl">{s.phone.url}</p>
        </center>
      )}
      <button
        className="primary full"
        onClick={async () => {
          try {
            s.setPhone(await api.share(s.phone ? null : s.book.id))
          } catch (e) {
            s.notify(pretty(e), true)
          }
        }}
      >
        {s.phone ? 'Stop sharing' : 'Create a reading link'}
      </button>
    </Modal>
  )
}
function Continuity() {
  const s = useStudio(),
    c = s.ch
  const [summary, set] = useState(c.summary),
    [covered, mark] = useState(c.covered)
  return (
    <Modal title="Chapter continuity" close={() => s.show(null)}>
      <p className="muted">
        The writer uses this record when drafting later chapters. Update it after changing the story.
      </p>
      <Field label="Events, consequences and open threads" rows={7} value={summary} set={set} />
      {s.book.beats.length > 0 && <h3>Beats completed here</h3>}
      {s.book.beats.map((b) => (
        <label className="check" key={b.id}>
          <input
            type="checkbox"
            checked={covered.includes(b.id)}
            onChange={() =>
              mark(covered.includes(b.id) ? covered.filter((i) => i !== b.id) : [...covered, b.id])
            }
          />
          {b.title}
        </label>
      ))}
      <button
        className="primary"
        onClick={() => {
          s.update(c.id, { summary, covered })
          s.show(null)
        }}
      >
        Save record
      </button>
    </Modal>
  )
}
function Header({ hidden, hide, font, setFont }) {
  const s = useStudio(),
    reading = s.screen === 'Manuscript'
  return (
    <header className="top">
      <div className="topLeft">
        <button className="icon" title="Toggle sidebar" onClick={() => hide(!hidden)}>
          <PanelLeft />
        </button>
        <b>{s.screen === 'Story' ? 'Story setup' : s.screen}</b>
        {reading && (
          <>
            <ChevronRight size={14} />
            <span>{s.ch?.title || s.draft?.title || 'Draft'}</span>
          </>
        )}
      </div>
      {reading && s.ch && (
        <div className="segment">
          {['Read', 'Edit'].map((x, i) => (
            <button
              key={x}
              className={s.editing === !!i ? 'chosen' : ''}
              onClick={() => s.setEditing(!!i)}
            >
              {i ? <PenLine /> : <BookOpenText />}
              {x}
            </button>
          ))}
        </div>
      )}
      <div className="tools">
        <span className="saved" title={s.saved ? 'Saved locally' : 'Saving'}>
          <Check />
          {s.saved ? 'Saved' : 'Saving'}
        </span>
        <button
          className={'agentToggle ' + (s.review && s.tab === 'Agent' ? 'pressed' : '')}
          title="Open agent"
          onClick={() => (s.review && s.tab === 'Agent' ? s.setReview(false) : s.showAgent())}
        >
          <MessagesSquare />
          <span>Agent</span>
        </button>
        {!reading && (
          <button title="Reading preferences" className="icon aa" onClick={() => s.show('font')}>
            Aa
          </button>
        )}
        {reading && (
          <>
            {s.ch && (
              <button title="Chapter continuity" className="icon" onClick={() => s.show('continuity')}>
                <ListChecks />
              </button>
            )}
            <button
              className="icon"
              disabled={!s.book.chapters.length}
              title="Read on phone"
              onClick={() => s.show('phone')}
            >
              <Smartphone />
            </button>
            <button title="Reading preferences" className="icon aa" onClick={() => s.show('font')}>
              Aa
            </button>
            <button
              className={'icon ' + (s.review ? 'pressed' : '')}
              title="Toggle review panel"
              onClick={() => (s.review ? s.setReview(false) : s.ch ? s.setReview(true) : s.showAgent())}
            >
              <PanelRight />
            </button>
            <button className="primary" disabled={!!s.busy || !!s.draft} onClick={() => s.show('write')}>
              <Sparkles />
              Write <ChevronDown size={13} />
            </button>
          </>
        )}
      </div>
      {s.modal === 'font' && (
        <Modal title="Reading preferences" close={() => s.show(null)}>
          <Theme />
          <label>
            Text size · {font.size}px
            <input
              type="range"
              min="15"
              max="28"
              value={font.size}
              onChange={(e) => setFont({ ...font, size: +e.target.value })}
            />
          </label>
          <label>
            Line spacing
            <input
              type="range"
              min="1.3"
              max="2.2"
              step=".05"
              value={font.leading}
              onChange={(e) => setFont({ ...font, leading: +e.target.value })}
            />
          </label>
          <div className="selects">
            {['Serif', 'Sans', 'Classic'].map((x) => (
              <button
                key={x}
                className={font.face === x ? 'chosen' : ''}
                onClick={() => setFont({ ...font, face: x })}
              >
                {x}
              </button>
            ))}
          </div>
          <p
            style={{
              fontFamily:
                font.face === 'Sans'
                  ? 'DM Sans Variable'
                  : font.face === 'Classic'
                    ? 'Georgia'
                    : 'Source Serif 4',
              fontSize: font.size,
              lineHeight: font.leading,
            }}
          >
            The first sentence is a door into another world.
          </p>
        </Modal>
      )}
    </header>
  )
}
function Manuscript({ font }) {
  const s = useStudio()
  const draft = s.draft && s.draft.index === s.index ? s.draft : null
  return (
    <div
      className="workspace"
      style={{
        '--size': font.size + 'px',
        '--leading': font.leading,
        '--face':
          font.face === 'Sans'
            ? '"DM Sans Variable"'
            : font.face === 'Classic'
              ? 'Georgia'
              : '"Source Serif 4"',
      }}
    >
      {draft ? (
        <Reader key="draft" draft={draft} />
      ) : s.ch ? (
        s.editing ? (
          <RichEditor key={s.ch.id} />
        ) : (
          <Reader key={s.ch.id} />
        )
      ) : (
        <div className="empty">
          <BookOpen />
          <h2>{s.busy ? 'Preparing the next chapter…' : 'Start the manuscript'}</h2>
          {!s.busy && (
            <div className="actions">
              <button className="primary" onClick={() => s.show('write')}>
                Write with AI
              </button>
              <button className="outlinebtn" onClick={() => s.show('add')}>
                Blank chapter
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
function App({ initial }) {
  const controller = useController(initial)
  const [hidden, hide] = useState(false)
  const [font, setFont] = useState(
    () => JSON.parse(localStorage.font || 'null') || { size: 19, leading: 1.73, face: 'Serif' },
  )
  useEffect(() => {
    localStorage.font = JSON.stringify(font)
    document.documentElement.dataset.theme = font.theme || 'light'
  }, [font])
  const s = { ...controller, ...useAssistant(controller, font, setFont) }
  const pages = { Story: Plan, Outline: Plan, Manuscript, Export: Publish, Cover }
  const Page = pages[s.screen]
  return (
    <Studio.Provider value={s}>
      {!s.book ? (
        <main className="welcome">
          <Brand />
          <div>
            <small>LOCAL WRITING STUDIO</small>
            <h1>Begin a new story.</h1>
            <div className="actions">
              <button className="primary" onClick={() => s.show('new')}>
                <Plus />
                New novel
              </button>
              <button className="outlinebtn" onClick={s.importBook}>
                <Upload />
                Import manuscript
              </button>
            </div>
          </div>
          <button className="textbtn" onClick={() => s.show('settings')}>
            <Settings />
            Settings
          </button>
        </main>
      ) : (
        <div className={'shell ' + (hidden ? 'collapsed' : '')}>
          {!hidden && <Side key={s.book.id} />}
          <main>
            <Header {...{ hidden, hide, font, setFont }} />
            <SyncBanner />
            <div className="desk">
              <Page font={font} key={s.book.id + s.screen} />
              {s.review && (s.tab === 'Agent' || (s.ch && s.screen === 'Manuscript')) && <Review />}
            </div>
          </main>
        </div>
      )}
      {['library', 'new'].includes(s.modal) && <LibraryModal />}
      {s.modal === 'continuity' && s.ch && <Continuity />}
      {s.modal === 'settings' && <Preferences />}
      {s.modal === 'add' && <AddChapter />}
      {s.modal === 'write' && <Writing />}
      {s.modal === 'phone' && <Phone />}
      {s.deleteDialog && <DeleteChapter />}
      {s.task && <Direction />}
      {s.pending && <Preview />}
      <Status />
    </Studio.Provider>
  )
}
api
  .init()
  .then((initial) => createRoot(document.getElementById('root')).render(<App initial={initial} />))
  .catch((e) => (document.getElementById('root').textContent = pretty(e)))
