import { diffWordsWithSpace } from 'diff'
import { locate } from '../skill/quire-novel/workflow.mjs'

// A snapshot describes the state immediately before a change. Pair it with its successor.
export function changes(before, after) {
  if (before === after) return []
  let start = 0,
    end = 0
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++
  while (
    end < Math.min(before.length, after.length) - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  )
    end++
  const word = (ch) => ch && /[\p{L}\p{N}]/u.test(ch)
  while (start > 0 && word(before[start - 1]) && (word(before[start]) || word(after[start]))) start--
  while (
    end > 0 &&
    word(before[before.length - end]) &&
    (word(before[before.length - end - 1]) || word(after[after.length - end - 1]))
  )
    end--
  const a = before.slice(start, before.length - end),
    b = after.slice(start, after.length - end)
  const parts = diffWordsWithSpace(a, b, { maxEditLength: 650, timeout: 28 })
  if (!parts) return [{ before: a, after: b, start }]
  const list = []
  let current = null,
    pos = start
  for (const p of parts) {
    if (p.added || p.removed) {
      if (!current) {
        current = { before: '', after: '', start: pos }
        list.push(current)
      }
      current[p.added ? 'after' : 'before'] += p.value
    } else current = null
    if (!p.removed) pos += p.value.length
  }
  const groups = []
  for (const part of list) {
    const prev = groups.at(-1)
    const gap = prev && after.slice(prev.start + prev.after.length, part.start)
    if (prev && gap.length <= 20 && !gap.includes('\n')) {
      prev.before += gap + part.before
      prev.after += gap + part.after
    } else groups.push(part)
  }
  for (const g of groups) {
    while (g.before.endsWith(' ') && g.after.endsWith(' ')) {
      g.before = g.before.slice(0, -1)
      g.after = g.after.slice(0, -1)
    }
  }
  return groups
}
const excerpt = (t, n) => (t.length <= n ? t : t.slice(0, n) + '…')
function transport(pos, edits) {
  let offset = 0
  for (const e of edits) {
    const old = e.start - offset
    if (pos < old) break
    if (pos < old + e.before.length) return e.start
    offset += e.after.length - e.before.length
  }
  return pos + offset
}
export function historyRows(c) {
  const chain = [...c.history, c]
  const sequence = c.history.map((h, i) => changes(h.text, chain[i + 1].text))
  return c.history
    .map((snapshot, i) => {
      const next = chain[i + 1],
        diff = sequence[i]
      const spots = diff.map((d) => {
        const sample = next.text.slice(
          Math.max(0, d.start - 45),
          d.start + Math.min(100, d.after.length) + 60,
        )
        let start = d.start
        for (let j = i + 1; j < sequence.length; j++) start = transport(start, sequence[j])
        const anchor = locate(c.text, { start, before: d.after })
        if (anchor >= 0) start = anchor
        const left = next.text.slice(Math.max(0, d.start - 42), d.start)
        const right = next.text.slice(d.start + d.after.length, d.start + d.after.length + 52)
        return {
          ...d,
          start,
          length: Math.max(1, Math.min(160, d.after.length)),
          left,
          right,
          sample,
          old: excerpt(d.before, 95),
          fresh: excerpt(d.after, 95),
        }
      })
      if (!spots.length)
        spots.push({
          start: 0,
          length: 1,
          old: excerpt(snapshot.summary || snapshot.title || '', 75),
          fresh: excerpt(next.summary || next.title || '', 75),
          left: '',
          right: '',
        })
      return { snapshot, spots }
    })
    .reverse()
}

export function jumpTo(start, length = 1) {
  const spans = [...document.querySelectorAll('article.prose [data-pos]')]
  if (!spans.length) return
  const first = spans.find((el) => +el.dataset.pos + el.textContent.length > start) || spans.at(-1)
  const last =
    spans.find((el) => +el.dataset.pos + el.textContent.length >= start + length) || spans.at(-1)
  const range = document.createRange()
  const p = Math.min(first.textContent.length - 1, Math.max(0, start - Number(first.dataset.pos)))
  range.setStart(first.firstChild, p)
  range.setEnd(
    last.firstChild,
    Math.max(
      first === last ? p + 1 : 0,
      Math.min(last.textContent.length, start + length - Number(last.dataset.pos)),
    ),
  )
  const page = first.closest('.page'),
    rect = range.getBoundingClientRect()
  page.scrollTo({
    top: page.scrollTop + rect.top - page.getBoundingClientRect().top - page.clientHeight * 0.38,
    behavior: 'smooth',
  })
  const active = new Highlight(range)
  CSS.highlights.set('destination', active)
  setTimeout(() => {
    if (CSS.highlights.get('destination') === active) CSS.highlights.delete('destination')
  }, 3500)
}
