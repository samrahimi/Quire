// The planner may identify targets, but only the UI or a subsequent human reply commits deletion.
export function deletionRequest(book, numbers) {
  if (!Array.isArray(numbers) || !numbers.length) throw Error('Specify the chapter to delete.')
  const targets = [...new Set(numbers)]
    .sort((a, b) => a - b)
    .map((n) => {
      const chapter = Number.isInteger(n) && book.chapters[n - 1]
      if (!chapter) throw Error('That chapter is no longer available.')
      return { number: n, chapter }
    })
  const names = targets
    .map(({ number, chapter }) => {
      const words = (chapter.text.match(/\S+/g) || []).length
      const title = chapter.title || 'Untitled chapter'
      return `#${number} “${title}” (${words.toLocaleString()} ${words === 1 ? 'word' : 'words'})`
    })
    .join(', ')
  const question =
    'Delete ' +
    names +
    '? This will also remove ' +
    (targets.length === 1 ? 'its' : 'their') +
    ' notes, suggestions and history. Reply “yes” to delete or “no” to cancel.'
  return { bookId: book.id, targets, names, question }
}

export function confirmsDeletion(reply) {
  // Never infer consent from an embedded "yes", an initial request or a model-supplied flag.
  const phrase = reply
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, '')
    .replace(/[, ]+/g, ' ')
    .trim()
  return /^(?:(?:yes|yeah|yep|confirm|i confirm|confirmed|go ahead|please do|do it)(?: please)?|(?:yes |yes please |please )?(?:go ahead and )?(?:delete|remove) (?:it|them|that chapter|the chapter|those chapters|the chapters)(?: please)?|yes (?:go ahead|do it|please do|confirm|delete|remove))$/.test(
    phrase,
  )
}

export function deleteConfirmed(book, request, active) {
  if (
    book.id !== request.bookId ||
    !request.targets.length ||
    request.targets.some((t) => book.chapters[t.number - 1] !== t.chapter)
  )
    throw Error(
      'The chapter or its position changed. Nothing was deleted. Please request deletion again.',
    )
  const removed = new Set(request.targets.map((t) => t.number - 1))
  const chapters = book.chapters.filter((_, i) => !removed.has(i))
  const surviving = chapters.indexOf(book.chapters[active])
  const preceding = book.chapters.slice(0, active).filter((_, i) => !removed.has(i)).length
  const index = surviving >= 0 ? surviving : Math.max(0, Math.min(preceding, chapters.length - 1))
  return {
    patch: { chapters, finished: false, ...(!chapters.length ? { outlineBase: null } : {}) },
    index,
    activeRemoved: surviving < 0,
  }
}

export function restoreDeleted(book, request, after) {
  if (
    request.bookId !== book.id ||
    after.length !== book.chapters.length ||
    book.chapters.some((c, i) => c.id !== after[i].id)
  )
    throw Error('The chapter order has changed. Cannot undo this deletion.')
  const chapters = book.chapters.slice()
  for (const { number, chapter } of request.targets) chapters.splice(number - 1, 0, chapter)
  return chapters
}
