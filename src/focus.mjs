// Only inspect Quire's document surface. No screenshots, OS clipboard or other windows.
import { useEffect, useRef, useState } from 'react'

const visible = (el, viewport) => {
  if (!el?.isConnected || !viewport) return false
  const a = el.getBoundingClientRect(),
    b = viewport.getBoundingClientRect()
  return a.height > 0 && a.bottom > b.top && a.top < b.bottom
}
function clipped(node, bounds) {
  const box = node.getBoundingClientRect()
  if (box.top >= bounds.top && box.bottom <= bounds.bottom) return node.textContent
  // Binary-search visible lines, including long paragraphs taller than the reader.
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let out = '',
    t
  while ((t = walker.nextNode())) {
    if (!t.length) continue
    range.selectNodeContents(t)
    const rect = range.getBoundingClientRect()
    if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue
    function boundary(y, side) {
      let a = 0,
        b = t.length
      while (a < b) {
        const mid = (a + b) >> 1
        range.setStart(t, mid)
        range.setEnd(t, mid + 1)
        if (range.getBoundingClientRect()[side] < y) a = mid + 1
        else b = mid
      }
      return a
    }
    out += t.data.slice(
      rect.top < bounds.top ? boundary(bounds.top, 'bottom') : 0,
      rect.bottom > bounds.bottom ? boundary(bounds.bottom, 'top') : t.length,
    )
  }
  return out
}
function scene(root, page, text) {
  const bounds = page.getBoundingClientRect()
  if (page.querySelector('.editorTools')) bounds.y += page.querySelector('.editorTools').offsetHeight
  const blocks = [...root.querySelectorAll('p,h1,h2,h3,h4,pre,li:not(:has(p))')]
  const seen = blocks.filter((el) => visible(el, page))
  const middle = (bounds.top + bounds.bottom) / 2
  const distance = (el) => {
    const r = el.getBoundingClientRect()
    return Math.max(0, r.top - middle, middle - r.bottom)
  }
  const center = seen.slice().sort((a, b) => distance(a) - distance(b))[0]
  const shown = seen
    .map((el) => clipped(el, bounds))
    .filter(Boolean)
    .join('\n\n')
  const first = blocks.indexOf(seen[0]),
    last = blocks.indexOf(seen.at(-1))
  const nearby = (items) => items.map((el) => el.textContent).join('\n\n')
  const offset = Number(seen[0]?.querySelector('[data-pos]')?.dataset.pos)
  return {
    visibleText: shown.slice(0, 7000),
    centerParagraph: center ? clipped(center, bounds).slice(0, 1600) : '',
    previous: nearby(blocks.slice(Math.max(0, first - 6), Math.max(0, first))).slice(-1600),
    following: nearby(blocks.slice(last + 1, last + 4)).slice(0, 850),
    firstParagraphOffset: Number.isFinite(offset) ? offset : undefined,
    progress: Math.round((page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight)) * 100),
  }
}
function adjacent(text, pos, len) {
  return {
    prefix: text.slice(Math.max(0, pos - 1450), pos),
    suffix: text.slice(pos + len, pos + len + 850),
  }
}
function focusedField(el) {
  const start = el.selectionStart,
    end = el.selectionEnd
  const label =
    el.getAttribute('aria-label') ||
    el.closest('label,.field')?.firstChild?.textContent ||
    el.placeholder
  if (start == null) return { label, value: el.value.slice(0, 300) }
  return {
    label,
    selectedText: el.value.slice(start, end).slice(0, 2800),
    cursor: start,
    ...adjacent(el.value, start, end - start),
  }
}
export function useFocus(s, quote, setQuote) {
  const field = useRef(null),
    editor = useRef(null),
    point = useRef(null)
  const [caption, setCaption] = useState('')
  const key = [s.book?.id, s.screen, s.index, s.ch?.id, s.editing].join('|')
  useEffect(() => {
    field.current = null
    point.current = null
    setQuote(null)
    const work = document.querySelector('.desk')
    if (!work) return
    function refresh() {
      const scroller = work.querySelector('.scroller')
      const el = field.current
      const row = el?.closest?.('[data-outline-id]')
      const title = visible(row, scroller) ? row.querySelector('input')?.value : null
      setCaption(title || work.querySelector('.planTabs .on')?.dataset.section || '')
    }
    function remember(e) {
      const el = e.target
      if (!el.closest('.scroller,.paper')) return
      if (el.closest('.scroller') || el.matches('.chapterInput')) {
        field.current = el.closest('textarea,input:not([type=password]),select,[data-outline-id]')
        refresh()
      }
      if (el.closest('article.prose') && e.type === 'pointerdown') {
        setQuote(null)
        point.current = null
      }
    }
    let frame
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(refresh)
    }
    work.addEventListener('focusin', remember)
    work.addEventListener('input', remember)
    work.addEventListener('select', remember, true)
    work.addEventListener('pointerdown', remember)
    work.addEventListener('scroll', schedule, true)
    work.addEventListener('click', schedule)
    refresh()
    return () => {
      cancelAnimationFrame(frame)
      work.removeEventListener('focusin', remember)
      work.removeEventListener('input', remember)
      work.removeEventListener('select', remember, true)
      work.removeEventListener('pointerdown', remember)
      work.removeEventListener('scroll', schedule, true)
      work.removeEventListener('click', schedule)
    }
  }, [key])
  function setPoint(start, length, source, record) {
    setQuote(null)
    point.current = { start, length, source, record }
  }
  function capture() {
    const page = document.querySelector('.desk .page'),
      scroller = document.querySelector('.desk .scroller')
    const active = field.current,
      viewport = page || scroller
    const focus = { screen: s.screen, chapter: s.ch ? s.index + 1 : null, chapterTitle: s.ch?.title }
    const row = active?.closest?.('[data-outline-id]')
    if (visible(active, viewport) && active.matches('input:not([type=password]),textarea,select'))
      focus.field = focusedField(active)
    if (s.screen === 'Manuscript' && page && s.ch) {
      const root = page.querySelector(s.editing ? '.tiptap' : 'article.prose')
      focus.mode = s.editing ? 'editing' : 'reading'
      if (root) focus.scene = scene(root, page, s.ch.text)
      if (quote && quote.chapter === s.index + 1) {
        const { start, before } = quote
        if (Number.isInteger(start) && s.ch.text.slice(start, start + before.length) === before)
          focus.selection = { ...quote, ...adjacent(s.ch.text, start, before.length) }
        else if (s.editing) focus.selection = quote
      }
      if (s.editing && editor.current && !editor.current.isDestroyed) {
        const ed = editor.current
        const { from, to } = ed.state.selection,
          doc = ed.state.doc
        const box = page.getBoundingClientRect(),
          pos = ed.view.coordsAtPos(from)
        if ((pos.bottom >= box.top && pos.top <= box.bottom) || focus.selection) {
          focus.cursor = {
            prefix: doc.textBetween(Math.max(0, from - 1600), from, '\n'),
            suffix: doc.textBetween(to, Math.min(doc.content.size, to + 850), '\n'),
          }
        }
      } else if (point.current) {
        const { start, length, source, record } = point.current
        const anchor = [...root.querySelectorAll('[data-pos]')].find(
          (e) => +e.dataset.pos + e.textContent.length > start,
        )
        if (visible(anchor, page))
          focus.lastInteraction = {
            source,
            record,
            passage: s.ch.text.slice(start, start + length).slice(0, 1400),
            ...adjacent(s.ch.text, start, length),
          }
      }
    } else if (s.screen === 'Outline') {
      focus.section = scroller?.querySelector('.planTabs .on')?.dataset.section
      const rows = [...document.querySelectorAll('.outlinecard')].filter((x) => visible(x, scroller))
      focus.visibleEntries = rows.map((x) => x.dataset.outlineId)
      const picked = visible(row, scroller) ? row : rows.length === 1 ? rows[0] : null
      if (picked)
        focus.activeEntry = {
          id: picked.dataset.outlineId,
          kind: picked.dataset.kind,
          name: picked.querySelector('input')?.value,
        }
    } else if (s.screen === 'Story') {
      focus.selectedPremise = s.book.idea
    } else if (s.screen === 'Cover' || s.screen === 'Export') {
      const spec = scroller?.querySelector('[data-work-state]')?.dataset.workState
      if (spec) focus.options = JSON.parse(spec)
    }
    return focus
  }
  function preserve() {
    const el = document.activeElement
    if (
      el?.closest('.desk .scroller,.desk .paper') &&
      el.matches('input:not([type=password]),textarea,select')
    )
      field.current = el
  }
  return { capture, preserve, editorRef: editor, setPoint, focusCaption: caption }
}
