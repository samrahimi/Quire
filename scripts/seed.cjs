const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
module.exports = ({ fromMD, storeCover, list, save, first, atomic, proposals }) => {
  const folder = process.argv.find((s) => s.startsWith('--seed='))?.slice(7)
  if (!folder || list().length) return
  const b = fromMD(readFileSync(join(folder, 'The Clarity Protocol.md'), 'utf8'))
  b.cover = storeCover(readFileSync(join(folder, 'The Clarity Protocol - Cover.jpg')))
  b.covers = [b.cover]
  b.genres = ['Medical thriller', 'Political thriller']
  b.idea =
    'A neurogeneticist and a Senate investigator discover that a breakthrough Alzheimer’s treatment has given one company leverage over the American presidency.'
  b.rights = '© 2026 Sam Rahimi. All rights reserved in the human-authored material.'
  b.finished = true
  b.chapters[0].edits = proposals(
    b.chapters[0],
    [
      {
        before: 'her thumb resting against the dead screen of her government iPhone',
        after: 'her thumb on the dark screen of her government iPhone',
        reason: 'Tighten the opening gesture and keep the focus on Sharon.',
      },
      {
        before: 'his heels hovered two inches above the retractable metal step',
        after: 'his heels dangled just above the metal step',
        reason: 'A simpler image makes Whitaker’s frailty more immediate.',
      },
    ],
    [],
    randomUUID,
  )
  save(b)
  atomic(first, b.id)
}
