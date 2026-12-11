import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Activity,
  Check,
  ChevronDown,
  Clock3,
  Image,
  BookOpen,
  PenLine,
  Search,
  LoaderCircle,
  AlertCircle,
  Wrench,
} from 'lucide-react'

const icons = { writing: PenLine, editing: BookOpen, image: Image, search: Search, read: BookOpen }
const elapsed = (ms) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')
export function Timer({ start, end }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (end) return
    const timer = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(timer)
  }, [start, end])
  return <time>{elapsed((end || Date.now()) - start)}</time>
}

// Activity is transient, separate from the manuscript and the conversation sent to models.
export function useActivity() {
  const [trace, render] = useState(null)
  const active = useRef(null),
    frame = useRef()
  function paint() {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      const run = active.current
      render(run ? { ...run, rows: run.rows.slice() } : null)
    })
  }
  function begin(label) {
    active.current = { label, start: Date.now(), rows: [] }
    paint()
  }
  function row(label, kind = 'step', meta = {}) {
    const run = active.current
    if (!run || run.end) return () => {}
    const item = { label, kind, start: Date.now(), ...meta }
    run.rows.push(item)
    if (run.rows.length > 150) run.rows.shift()
    paint()
    return (data) => {
      if (run !== active.current || run.end || item.end) return
      if (data.summary) {
        data = { ...data, summary: ((item.summary || '') + data.summary).slice(-3600) }
      }
      Object.assign(item, data)
      paint()
    }
  }
  function step(label) {
    row(label)({ end: Date.now() })
  }
  function finish(status) {
    const run = active.current
    if (!run) return
    run.end = Date.now()
    run.status = status
    for (const item of run.rows)
      if (!item.end) {
        item.end = run.end
        item.status = status
      }
    paint()
  }
  function clear() {
    active.current = null
    render(null)
  }
  return { trace, begin, row, step, finish, clear }
}

function clean(summary) {
  return summary
    ?.replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/^\s*(?:[$>#]|bash\b|zsh\b|\/bin\/|curl\b|npm\b|node\b|python3?\b).*$/gim, '')
    .replace(/\*\*/g, '')
    .trim()
}

function Row({ item }) {
  const Icon = icons[item.kind] || Wrench
  const summary = clean(item.summary)
  const failed = ['Stopped', 'Failed'].includes(item.status)
  const context = [
    item.model,
    item.effort && item.effort !== 'default' ? item.effort + ' effort' : '',
  ].filter(Boolean)
  const stats = [
    item.phase,
    item.tokens ? item.tokens.toLocaleString() + ' reasoning tokens' : '',
    item.chars ? item.chars.toLocaleString() + ' characters' : '',
    item.detail,
  ].filter(Boolean)
  return (
    <div className={'traceRow' + (!item.end ? ' running' : '')}>
      <div className="traceSymbol">
        {failed ? (
          <AlertCircle />
        ) : !item.end ? (
          <LoaderCircle className="spin" />
        ) : item.model ? (
          <Icon />
        ) : (
          <Check />
        )}
      </div>
      <div className="traceContent">
        <div className="traceName">
          <b>{item.label}</b>
          {item.model && <Timer start={item.start} end={item.end} />}
        </div>
        {!!context.length && <small>{context.join(' · ')}</small>}
        {summary && (
          <div className="traceSummary">
            <span>Reasoning summary</span>
            {summary}
          </div>
        )}
        {!!stats.length && <small className="traceStats">{stats.join(' · ')}</small>}
      </div>
    </div>
  )
}

export function ActivityCard({ run, live }) {
  const [choice, toggle] = useState(null)
  const expanded = choice ?? !run.end
  const box = useRef(),
    follow = useRef(true),
    card = useRef()
  // The card can grow below the last message. Keep it visible until the author scrolls away.
  useLayoutEffect(() => {
    if (!expanded) return
    const el = card.current,
      outer = el.parentElement
    let pinned = true
    const bottom = () => {
      if (pinned) outer.scrollTop = outer.scrollHeight
    }
    const scroll = () => {
      pinned = outer.scrollHeight - outer.scrollTop - outer.clientHeight < 48
    }
    bottom()
    outer.addEventListener('scroll', scroll)
    const resize = new ResizeObserver(bottom)
    resize.observe(el)
    return () => {
      resize.disconnect()
      outer.removeEventListener('scroll', scroll)
    }
  }, [expanded])
  useEffect(() => {
    if (expanded && !run.end && follow.current && box.current)
      box.current.scrollTop = box.current.scrollHeight
  }, [run, live, expanded])
  return (
    <section ref={card} className="activityCard" aria-label="Agent activity">
      <button className="traceHeader" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <Activity />
        <span>
          <strong>{run.label}</strong>
          <small>
            {run.status || 'In progress'} · {run.rows.length} {run.rows.length === 1 ? 'step' : 'steps'}
          </small>
        </span>
        <Clock3 />
        <Timer start={run.start} end={run.end} />
        <ChevronDown />
      </button>
      {expanded && (
        <div
          className="traceBody"
          ref={box}
          onScroll={(e) => {
            const b = e.currentTarget
            follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40
          }}
        >
          {run.rows.map((item, i) => (
            <Row key={i} item={item} />
          ))}
          {live && !run.end && <p className="tracePreview">{live}</p>}
        </div>
      )}
    </section>
  )
}
