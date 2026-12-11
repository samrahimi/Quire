import {
  abliterationModels,
  abliterationDefaults,
  abliterationEfforts,
} from '../skill/quire-novel/abliteration.mjs'
import { Tags, Choice } from './choices'
import { genres, influences } from './catalog.mjs'
import { routerDefaults, textModels, imageModels } from '../skill/quire-novel/router.mjs'
import { normalizeOutline, coverPrompt } from '../skill/quire-novel/workflow.mjs'
import React, { useEffect, useRef, useState } from 'react'
import {
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Sparkles,
  Trash2,
  Upload,
  Download,
  BookOpen,
  Check,
  Image,
  Settings,
  PenLine,
} from 'lucide-react'
import { Field, Modal, useStudio, uuid, useCover, api, pretty, words } from './studio'

export function Plan() {
  const s = useStudio(),
    b = s.book,
    setup = s.screen === 'Story'
  const [section, set] = useState('Synopsis')
  const [confirm, ask] = useState(false)
  const field = (key, label, rows, placeholder) => (
    <Field {...{ label, rows, placeholder }} value={b[key]} set={(x) => s.change({ [key]: x })} />
  )
  function makeOutline() {
    ask(false)
    if (b.chapters.some((c) => c.text.trim())) return s.run({ tool: 'outline' })
    s.job('Planning story', async () => {
      const data = await s.structured('outline', {}, 'writing')
      if (['synopsis', 'characters', 'beats'].some((k) => s.ref.current[k] !== b[k]))
        throw Error('You edited the outline during generation. Your version was kept.')
      s.change(normalizeOutline(data, uuid))
      s.go('Outline')
      set('Synopsis')
    })
  }
  const generate = (
    <button
      className="primary"
      disabled={!!s.busy}
      onClick={() => (b.synopsis || b.characters.length || b.beats.length ? ask(true) : makeOutline())}
    >
      <Sparkles />
      {b.synopsis
        ? 'Regenerate outline'
        : b.chapters.length
          ? 'Outline from manuscript'
          : 'Generate outline'}
    </button>
  )
  const isCast = section === 'Characters',
    key = isCast ? 'characters' : 'beats',
    items = b[key]
  function patch(i, up) {
    s.change({ [key]: items.map((x, j) => (i === j ? { ...x, ...up } : x)) })
  }
  function move(i, j) {
    const next = [...items]
    next.splice(j, 0, ...next.splice(i, 1))
    s.change({ [key]: next })
  }
  function loglines() {
    s.job('Finding ideas', async () => {
      const result = await s.structured('loglines', { avoid: b.loglines }, 'writing')
      if (
        !Array.isArray(result.loglines) ||
        !result.loglines.length ||
        !result.loglines.every((x) => typeof x === 'string')
      )
        throw Error('No usable loglines returned.')
      s.change({ loglines: [...new Set(result.loglines)] })
    })
  }
  return (
    <div className="scroller">
      <div className="formpage">
        <div className="sectiontitle">
          <h1>{setup ? 'Story setup' : 'Story outline'}</h1>
          {!setup && generate}
        </div>
        {setup ? (
          <>
            <div className="two">
              {field('title', 'Book title')}
              {field('author', 'Author or pen name')}
            </div>
            <Tags
              label="Genres"
              options={genres}
              items={b.genres}
              set={(x) => s.change({ genres: x })}
            />
            <Tags
              label="Author influences"
              options={influences}
              limit={30}
              items={b.influences}
              set={(x) => s.change({ influences: x })}
            />
            <details open={!!b.sample || undefined}>
              <summary>Writing sample</summary>
              {field('sample', 'Paste a sample of your own prose', 6)}
            </details>
            {field('style', 'Voice and direction', 2, 'Point of view, tense, audience, style…')}
            <div className="fieldAction">
              <b>Premise</b>
              <button className="textbtn" onClick={loglines} disabled={!!s.busy}>
                <Sparkles />
                {b.loglines.length ? 'More ideas' : 'Generate loglines'}
              </button>
            </div>
            {b.loglines.map((l, i) => (
              <button
                key={i}
                className={'pitch ' + (b.idea === l ? 'active' : '')}
                onClick={() => s.change({ idea: l })}
              >
                {l}
                <ArrowRight />
              </button>
            ))}
            <textarea
              aria-label="Premise"
              rows="5"
              placeholder="Describe the story you want to tell, or choose an idea above."
              value={b.idea}
              onChange={(e) => s.change({ idea: e.target.value })}
            />
            <div className="actions bottom">
              {generate}
              <button className="outlinebtn" onClick={() => s.go('Outline')}>
                Edit outline manually
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="reviseBar">
              <button
                className="soft"
                disabled={!!s.busy}
                onClick={() => s.setTask({ tool: 'revise_outline', target: section, name: section })}
              >
                <Sparkles />
                Edit {section.toLowerCase()} with AI
              </button>
              <button
                className="textbtn"
                disabled={!!s.busy}
                onClick={() =>
                  s.setTask({ tool: 'revise_outline', target: 'whole outline', name: 'Whole outline' })
                }
              >
                Revise whole outline
              </button>
            </div>
            <div className="tabs planTabs">
              {['Synopsis', 'Characters', 'Narrative beats'].map((x, i) => (
                <button
                  key={x}
                  data-section={x}
                  className={x === section ? 'on' : ''}
                  onClick={() => set(x)}
                >
                  {x} {!!i && <span>{i === 1 ? b.characters.length : b.beats.length}</span>}
                </button>
              ))}
            </div>
            {section === 'Synopsis' ? (
              field('synopsis', 'Detailed synopsis', 15, 'Trace the conflict all the way to the ending…')
            ) : (
              <>
                {items.map((x, i) => (
                  <div key={x.id} className="outlinecard" data-outline-id={x.id} data-kind={key}>
                    <div className="row">
                      <small>
                        {isCast ? 'Character' : 'Beat'} {i + 1}
                        {!isCast && b.chapters.some((c) => c.covered.includes(x.id)) ? ' · Covered' : ''}
                      </small>
                      <button
                        className="soft"
                        disabled={!!s.busy}
                        onClick={() =>
                          s.setTask({
                            tool: 'revise_outline',
                            target: { kind: key, id: x.id },
                            name: x.name || x.title || section,
                          })
                        }
                      >
                        <Sparkles />
                        Edit with AI
                      </button>
                      <button
                        title="Move up"
                        className="icon"
                        disabled={!i}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="icon"
                        title="Move down"
                        disabled={i === items.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown />
                      </button>
                      <button
                        className="icon"
                        title="Remove"
                        onClick={() => {
                          if (confirmRemoval()) s.change({ [key]: items.filter((y) => y.id !== x.id) })
                        }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                    {isCast ? (
                      <div className="two">
                        <Field label="Name" value={x.name} set={(name) => patch(i, { name })} />
                        <Field label="Role" value={x.role} set={(role) => patch(i, { role })} />
                      </div>
                    ) : (
                      <Field
                        label="Turning point"
                        value={x.title}
                        set={(title) => patch(i, { title })}
                      />
                    )}
                    <Field
                      label={isCast ? 'Character sheet' : 'Action and consequences'}
                      rows={isCast ? 7 : 4}
                      value={x.details}
                      set={(details) => patch(i, { details })}
                    />
                  </div>
                ))}
                <button
                  className="outlinebtn"
                  onClick={() =>
                    s.change({
                      [key]: [
                        ...items,
                        {
                          id: uuid(),
                          details: '',
                          ...(isCast ? { name: '', role: '' } : { title: '' }),
                        },
                      ],
                    })
                  }
                >
                  <Plus />
                  Add {isCast ? 'character' : 'beat'}
                </button>
              </>
            )}
            <div className="actions bottom">
              <button
                className="primary"
                disabled={!!s.busy || !!s.draft}
                onClick={() => s.show('write')}
              >
                <PenLine />
                Start writing
              </button>
              <button className="outlinebtn" onClick={() => s.go('Manuscript')}>
                Open manuscript
              </button>
            </div>
          </>
        )}
        {confirm && (
          <Modal title="Replace this outline?" close={() => ask(false)}>
            <p>
              The generated synopsis, characters and beats will replace the current outline. You can
              review any changes to written chapters before applying them.
            </p>
            <button className="primary" onClick={makeOutline}>
              Generate replacement
            </button>
          </Modal>
        )}
      </div>
    </div>
  )
}
const confirmRemoval = () => window.confirm('Remove this outline entry?')
const defaults = {
  openrouter: textModels,
  openai: ['gpt-image-2', 'gpt-image-1.5'],
  gemini: ['gemini-4-neon', 'gemini-3.8-flash'],
  codex: ['gpt-6.2-astra', 'gpt-6.2-sol'],
  claude: ['opus', 'sonnet'],
}
export function Preferences() {
  const s = useStudio(),
    [draft, set] = useState(s.settings),
    [target, size] = useState(s.book?.target || 3000)
  const patch = (data) => set((d) => ({ ...d, ...data }))
  const usingAbliteration = [draft.writing, draft.editing].some((c) => c.provider === 'abliteration')
  const [catalog, setCatalog] = useState(abliterationModels)
  const [catalogStatus, setCatalogStatus] = useState('')
  const [reload, refresh] = useState(0)
  // Look up this project's models on selection and explicit refresh, never on password keystrokes.
  useEffect(() => {
    if (!usingAbliteration) return
    let current = true
    setCatalogStatus('Loading models…')
    api
      .abliterationModels(draft.abliterationKey)
      .then((ids) => {
        if (!current) return
        setCatalog(ids)
        setCatalogStatus(ids.length + (ids.length === 1 ? ' text model' : ' text models'))
      })
      .catch(() => {
        if (!current) return
        setCatalog(abliterationModels)
        setCatalogStatus('Using bundled models. Check your key or connection.')
      })
    return () => {
      current = false
    }
  }, [usingAbliteration, reload])

  async function save() {
    try {
      const data = await api.config(draft)
      s.setSettings(data)
      if (s.book && +target !== s.book.target)
        s.change({ target: Math.min(30000, Math.max(150, +target || 3000)) })
      s.show(null)
      s.notify('Preferences saved')
    } catch (e) {
      s.notify(pretty(e), true)
    }
  }
  return (
    <Modal title="Settings" wide close={() => s.show(null)}>
      <div className="routerBanner">
        <div>
          <b>OpenRouter</b>
          <small>Gemini 4 Neon for text · GPT Image 2.5 Sunburst for covers</small>
        </div>
        <button className="outlinebtn" onClick={() => patch(routerDefaults)}>
          Use OpenRouter defaults
        </button>
      </div>
      {['writing', 'editing', 'image'].map((k, i) => {
        const image = k === 'image'
        const cfg = image ? { provider: draft.imageProvider, model: draft.image } : draft[k]
        const compatible = cfg.provider === 'compatible'
        const connection = draft.connections?.[k] || {}
        const updateConnection = (values) =>
          set((d) => ({
            ...d,
            connections: { ...d.connections, [k]: { ...d.connections?.[k], ...values } },
          }))
        const stored = s.settings.connections?.[k]
        const hasSavedKey =
          stored?.hasKey &&
          connection.apiKey !== null &&
          stored.baseURL.replace(/\/+$/, '') === connection.baseURL?.trim().replace(/\/+$/, '')
        const change = (data) =>
          image
            ? patch({ image: data.model, ...(data.provider ? { imageProvider: data.provider } : {}) })
            : patch({ [k]: { ...cfg, ...data } })
        const options =
          cfg.provider === 'abliteration'
            ? catalog
            : image && cfg.provider === 'openrouter'
              ? imageModels
              : defaults[cfg.provider] || []
        const efforts =
          cfg.provider === 'abliteration'
            ? abliterationEfforts(cfg.model)
            : ['default', 'low', 'medium', 'high']
        const name = ['Planning and writing', 'Editing and review', 'Cover artwork'][i]
        return (
          <div key={k} className="pref">
            <b>{name}</b>
            <div className="modelgrid">
              <label>
                Provider
                <select
                  aria-label={name + ' provider'}
                  value={cfg.provider}
                  onChange={(e) => {
                    const provider = e.target.value
                    if (provider === 'compatible')
                      change({ provider, model: connection.model || '', reasoning: 'default' })
                    else if (provider === 'openrouter')
                      change(image ? { model: routerDefaults.image, provider } : routerDefaults[k])
                    else if (provider === 'abliteration') {
                      const model = catalog.includes(abliterationDefaults[k])
                        ? abliterationDefaults[k]
                        : catalog[0]
                      const level = i ? 'low' : 'high'
                      change({
                        provider,
                        model,
                        reasoning: abliterationEfforts(model).includes(level) ? level : 'default',
                      })
                    } else
                      change({
                        provider,
                        model: defaults[provider][image ? 0 : i],
                        reasoning: i ? 'low' : 'high',
                      })
                  }}
                >
                  <option value="openrouter">OpenRouter</option>
                  <option value="compatible">Generic OpenAI-Compatible</option>
                  {image ? (
                    <option value="openai">OpenAI API</option>
                  ) : (
                    <>
                      <option value="abliteration">Abliteration.ai</option>
                      <option value="gemini">Gemini API</option>
                      <option value="codex">Codex CLI</option>
                      <option value="claude">Claude CLI</option>
                    </>
                  )}
                </select>
              </label>
              {compatible ? (
                <div className="modelField imageModel">
                  <Field
                    label="Model ID"
                    aria-label={name + ' model'}
                    value={cfg.model}
                    placeholder="Enter the server’s model ID"
                    spellCheck={false}
                    set={(model) => {
                      change({ model })
                      updateConnection({ model })
                    }}
                  />
                </div>
              ) : (
                <div className={'field modelField' + (image ? ' imageModel' : '')}>
                  Model
                  <Choice
                    model
                    label={name + ' model'}
                    options={options}
                    value={cfg.model}
                    set={(model) =>
                      change({
                        model,
                        ...(cfg.provider === 'abliteration' &&
                        !abliterationEfforts(model).includes(cfg.reasoning)
                          ? { reasoning: 'default' }
                          : {}),
                      })
                    }
                    placeholder="Enter a model ID"
                  />
                </div>
              )}
              {!image && !compatible && (
                <label>
                  Reasoning
                  <select
                    value={efforts.includes(cfg.reasoning) ? cfg.reasoning : 'default'}
                    onChange={(e) => change({ reasoning: e.target.value })}
                  >
                    {efforts.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {compatible && (
              <div className="apiKeys compatibleFields">
                <Field
                  label="API base URL"
                  aria-label={name + ' API base URL'}
                  type="url"
                  value={connection.baseURL}
                  placeholder="https://api.example.com/v1"
                  spellCheck={false}
                  set={(baseURL) => updateConnection({ baseURL })}
                />
                <div>
                  <Field
                    label="API key"
                    aria-label={name + ' API key'}
                    type="password"
                    autoComplete="off"
                    value={connection.apiKey || ''}
                    placeholder={hasSavedKey ? 'Saved key' : 'Optional for local servers'}
                    set={(apiKey) => updateConnection({ apiKey })}
                  />
                  {hasSavedKey && (
                    <button className="textbtn" onClick={() => updateConnection({ apiKey: null })}>
                      Remove saved key
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}
      {usingAbliteration && (
        <div className="catalogStatus">
          <span role="status">Abliteration.ai · {catalogStatus}</span>
          <button className="textbtn" onClick={() => refresh((n) => n + 1)}>
            Refresh models
          </button>
        </div>
      )}
      {s.book && <Field label="Target words per chapter" type="number" value={target} set={size} />}
      <div className="apiKeys">
        {[
          ['openrouterKey', 'OpenRouter', 'hasOpenRouter'],
          ['abliterationKey', 'Abliteration.ai', 'hasAbliteration'],
          ['geminiKey', 'Gemini', 'hasGemini'],
          ['openaiKey', 'OpenAI', 'hasOpenAI'],
        ].map(([key, name, flag]) => (
          <div key={key} data-credential={key}>
            <Field
              type="password"
              autoComplete="off"
              label={name + ' API key'}
              value={draft[key] || ''}
              set={(v) => patch({ [key]: v })}
              placeholder={
                draft[key] === null ? 'Use environment' : draft[flag] ? 'Configured' : 'Enter API key'
              }
            />
            <button
              className="textbtn"
              onClick={() => {
                patch({ [key]: null })
                if (key === 'abliterationKey') refresh((n) => n + 1)
              }}
            >
              {draft[key] === null ? 'Using environment' : 'Use environment key'}
            </button>
          </div>
        ))}
      </div>
      <p className="muted settingsHelp">
        Leave configured keys blank to keep them. Overrides use system encryption. Quire reads
        OPENROUTER_API_KEY, ABLITERATION_API_KEY, GEMINI_API_KEY and OPENAI_API_KEY. Codex and Claude use
        local CLI sign-ins. Each request sends relevant material to the selected provider.
      </p>
      <button
        className="primary"
        onClick={save}
        disabled={
          !!s.busy || ![draft.writing.model, draft.editing.model, draft.image].every((x) => x.trim())
        }
      >
        Save settings
      </button>
    </Modal>
  )
}

function Thumb({ id, onClick, active }) {
  const src = useCover(id)
  return (
    <button className={'thumb ' + (active ? 'active' : '')} onClick={onClick}>
      <img src={src || undefined} />
    </button>
  )
}
export function Cover() {
  const s = useStudio(),
    b = s.book
  const providerName = {
    openai: 'OpenAI',
    openrouter: 'OpenRouter',
    compatible: 'Generic OpenAI-Compatible',
  }[s.settings.imageProvider]
  const connected = {
    openai: s.settings.hasOpenAI,
    openrouter: s.settings.hasOpenRouter,
    compatible: s.settings.connections?.image?.baseURL,
  }[s.settings.imageProvider]
  const [id, choose] = useState(b.cover),
    src = useCover(id)
  const [text, type] = useState(''),
    [include, toggle] = useState(!!b.cover),
    [count, setCount] = useState(3),
    [assets, refs] = useState([])
  const [crop, setCrop] = useState({ x: 50, y: 50, zoom: 1 })
  const canvas = useRef(),
    file = useRef(),
    reference = useRef()
  const [ready, loaded] = useState(false)
  function pick(x) {
    choose(x)
    toggle(true)
    setCrop({ x: 50, y: 50, zoom: 1 })
  }
  useEffect(() => {
    loaded(false)
    if (!src) return
    const img = new window.Image()
    img.onload = () => {
      const ctx = canvas.current?.getContext('2d')
      if (!ctx) return
      const scale = Math.max(1600 / img.width, 2560 / img.height) * crop.zoom
      const w = img.width * scale,
        h = img.height * scale
      ctx.drawImage(img, ((1600 - w) * crop.x) / 100, ((2560 - h) * crop.y) / 100, w, h)
      loaded(true)
    }
    img.src = src
    return () => {
      img.onload = null
    }
  }, [src, crop])
  useEffect(() => {
    if (b.cover) pick(b.cover)
  }, [b.cover])
  const current = () => api.store(canvas.current.toDataURL('image/jpeg', 0.97))
  async function upload(e, asReference) {
    const f = e.target.files[0]
    if (!f) return
    e.target.value = ''
    try {
      const raw = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = reject
        reader.readAsDataURL(f)
      })
      const next = await api.store(raw)
      if (asReference) refs([...assets, next])
      else {
        pick(next)
        s.change({ covers: [...b.covers, next] })
      }
    } catch (err) {
      s.notify(pretty(err), true)
    }
  }
  function generate() {
    s.job('Designing covers', async (signal) => {
      const ids = include && ready ? [await current(), ...assets] : assets
      const prompt = coverPrompt(b, text, include && ready)
      const result = await s.images({ prompt, ids, count })
      signal.throwIfAborted()
      s.change((live) => ({ covers: [...live.covers, ...result] }))
      pick(result[0])
      s.notify('Choose a design and use it as your cover.')
    })
  }
  return (
    <div className="scroller">
      <div className="formpage widepage">
        <h1>Cover design</h1>
        <div
          className="covergrid"
          data-work-state={JSON.stringify({
            displayedCover: b.covers.indexOf(id) + 1,
            crop,
            artDirection: text,
            referenceCount: assets.length,
            include,
            count,
          })}
        >
          <div>
            <div className="canvasbox">
              {!src && (
                <button onClick={() => file.current.click()}>
                  <Upload />
                  Choose artwork
                </button>
              )}
              <canvas hidden={!src} ref={canvas} width="1600" height="2560" />
            </div>
            {src && (
              <div className="crop">
                {['zoom', 'x', 'y'].map((k) => (
                  <label key={k}>
                    {k === 'zoom' ? 'Zoom' : k === 'x' ? 'Horizontal' : 'Vertical'}
                    <input
                      type="range"
                      min={k === 'zoom' ? 1 : 0}
                      max={k === 'zoom' ? 4 : 100}
                      step={k === 'zoom' ? 0.01 : 1}
                      value={crop[k]}
                      onChange={(e) => setCrop({ ...crop, [k]: +e.target.value })}
                    />
                  </label>
                ))}
                <button
                  className="primary full"
                  disabled={!ready}
                  onClick={async () => {
                    const cover = await current()
                    s.change((live) => ({ cover, covers: [...live.covers, cover] }))
                    pick(cover)
                    s.notify('Cover saved at 1600 × 2560')
                  }}
                >
                  <Check />
                  Use this cover
                </button>
              </div>
            )}
          </div>
          <div>
            <input
              hidden
              ref={file}
              type="file"
              accept="image/jpeg,image/png"
              onChange={(e) => upload(e, false)}
            />
            <button className="outlinebtn" onClick={() => file.current.click()}>
              <Upload />
              Upload artwork
            </button>
            <h3>Design with {providerName}</h3>
            <Field
              label="Art direction"
              rows={5}
              value={text}
              set={type}
              placeholder="Leave blank for a design based on your story, or describe changes…"
            />
            {src && (
              <label className="check">
                <input type="checkbox" checked={include} onChange={() => toggle(!include)} />
                Use the displayed design as the starting point
              </label>
            )}
            <input
              hidden
              ref={reference}
              type="file"
              accept="image/jpeg,image/png"
              onChange={(e) => upload(e, true)}
            />
            <div className="thumbs">
              {assets.map((a, i) => (
                <Thumb key={i} id={a} onClick={() => refs(assets.filter((x) => x !== a))} />
              ))}
            </div>
            <button
              disabled={assets.length >= 4}
              className="textbtn"
              onClick={() => reference.current.click()}
            >
              <Plus />
              Add reference image
            </button>
            <div className="actions">
              <select value={count} onChange={(e) => setCount(+e.target.value)}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} design{n === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
              <button className="primary" onClick={generate} disabled={!!s.busy}>
                <Sparkles />
                Generate
              </button>
            </div>
            {!connected && (
              <button className="textbtn" onClick={() => s.show('settings')}>
                <Settings />
                Connect {providerName} in Settings
              </button>
            )}
            {!!b.covers.length && (
              <>
                <h3>Cover history</h3>
                <div className="thumbs">
                  {[...b.covers].reverse().map((a) => (
                    <Thumb key={a} id={a} active={a === id} onClick={() => pick(a)} />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
export function Publish() {
  const s = useStudio(),
    b = s.book,
    cover = useCover(b.cover)
  const [format, choose] = useState('epub'),
    [variant, opt] = useState('kindle'),
    [pending, set] = useState(false)
  async function download() {
    set(true)
    try {
      const f = await api.export({ book: b, format, variant })
      if (f) s.notify('Saved ' + f)
    } catch (e) {
      s.notify(pretty(e), true)
    } finally {
      set(false)
    }
  }
  const blocked =
    !b.title.trim() ||
    (!b.author.trim() && ['epub', 'docx', 'pdf'].includes(format)) ||
    (format === 'jpg' ? !b.cover : !b.chapters.length)
  return (
    <div className="scroller">
      <div className="formpage">
        <h1>Export</h1>
        <div
          className="exportSummary"
          data-work-state={JSON.stringify({ format, variant, rights: b.rights })}
        >
          {cover ? <img src={cover} /> : <BookOpen />}
          <div>
            <h2>{b.title}</h2>
            <small>
              {b.chapters.length} chapters ·{' '}
              {b.chapters.reduce((n, c) => n + words(c.text), 0).toLocaleString()} words
            </small>
            <p>Exports include the current manuscript. Pending suggestions and notes stay in Quire.</p>
          </div>
        </div>
        <div className="two">
          <Field label="Title" value={b.title} set={(title) => s.change({ title })} />
          <Field label="Author" value={b.author} set={(author) => s.change({ author })} />
        </div>
        <Field
          label="Copyright notice"
          value={b.rights}
          set={(rights) => s.change({ rights })}
          placeholder={'© ' + b.year + ' ' + b.author + '. All rights reserved.'}
        />
        <h3>File format</h3>
        <div className="selects">
          {Object.entries({
            epub: 'EPUB',
            pdf: 'PDF',
            docx: 'Word',
            md: 'Markdown',
            jpg: 'Cover JPEG',
          }).map(([k, v]) => (
            <button key={k} className={format === k ? 'chosen' : ''} onClick={() => choose(k)}>
              {v}
            </button>
          ))}
        </div>
        {format === 'epub' && (
          <label className="field">
            Edition
            <select value={variant} onChange={(e) => opt(e.target.value)}>
              <option value="kindle">Kindle · embedded cover</option>
              <option value="apple">Apple Books · visible cover page</option>
              <option value="standard">Standard EPUB 3</option>
            </select>
          </label>
        )}
        {blocked && (
          <p className="warning">
            Check your title, byline and manuscript or select a cover for image export.
          </p>
        )}
        <button className="primary" disabled={blocked || pending} onClick={download}>
          <Download />
          Save {format.toUpperCase()}
        </button>
      </div>
    </div>
  )
}
