import MarkdownIt from 'markdown-it'
import { locate } from '../skill/quire-novel/workflow.mjs'
const md = new MarkdownIt({ html: false }).disable(['image', 'link', 'autolink', 'reference'])
const escape = md.utils.escapeHtml
function span(tokens, i, options, env) {
  const value = tokens[i].content
  const begin = env.source.indexOf(value, env.cursor)
  if (begin < 0) return escape(value)
  const end = begin + value.length
  env.cursor = end
  let pos = begin,
    html = ''
  const add = (to, id, cls) => {
    if (to <= pos) return
    const content = escape(env.source.slice(pos, to))
    const node = `<span data-pos="${pos}">${content}</span>`
    html += id ? `<mark data-anchor="${escape(id)}" class="${cls}">${node}</mark>` : node
    pos = to
  }
  for (const a of env.anchors) {
    if (a.start >= end || a.end <= pos) continue
    add(a.start)
    add(Math.min(a.end, end), a.id, a.kind)
  }
  add(end)
  return html
}
md.renderer.rules.text = span
md.renderer.rules.code_inline = (...args) => '<code>' + span(...args) + '</code>'
export function readingHTML(ch) {
  const anchors = [
    ...ch.notes.map((n) => ({ ...n, kind: 'note' })),
    ...ch.edits.map((n) => ({ ...n, kind: 'edit' })),
  ]
    .map((n) => ({ ...n, start: locate(ch.text, n) }))
    .filter((n) => n.start >= 0)
    .map((n) => ({ ...n, end: n.start + n.before.length }))
    .sort((a, b) => a.start - b.start)
  return md.render(ch.text, { source: ch.text, cursor: 0, anchors })
}
export function selectedRange(root, text) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const r = selection.getRangeAt(0)
  if (!root.contains(r.commonAncestorContainer)) return
  const offset = (node, p) => {
    const el = (node.nodeType === 3 ? node.parentElement : node).closest('[data-pos]')
    if (!el) return -1
    return +el.dataset.pos + (node.nodeType === 3 ? p : p ? el.textContent.length : 0)
  }
  let start = offset(r.startContainer, r.startOffset),
    end = offset(r.endContainer, r.endOffset)
  if (start < 0 || end <= start) {
    const quote = selection.toString().trim()
    start = text.indexOf(quote)
    if (!quote || start < 0 || start !== text.lastIndexOf(quote)) return
    end = start + quote.length
  }
  return { start, before: text.slice(start, end), rect: r.getBoundingClientRect() }
}
