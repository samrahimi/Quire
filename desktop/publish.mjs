import JSZip from 'jszip'
import MarkdownIt from 'markdown-it'
import { Document, Paragraph, TextRun, ImageRun, HeadingLevel, AlignmentType, Packer } from 'docx'
import { createHash } from 'node:crypto'

const md = new MarkdownIt({ html: false, xhtmlOut: true, typographer: false })
md.disable(['image', 'link', 'autolink', 'linkify', 'reference'])
export const escape = (s) => md.utils.escapeHtml(String(s))
export const render = (s) => md.render(s)
const rights = (b) => b.rights || '© ' + b.year + ' ' + b.author + '. All rights reserved.'
export function markdown(b) {
  return (
    [`# ${b.title}`, b.author, ...b.chapters.map((c) => '## ' + c.title + '\n\n' + c.text)].join(
      '\n\n',
    ) + '\n'
  )
}
export const css = `body {margin:0 4%} h1,h2,.title{text-align:center;font-weight:normal}
h1,h2{margin:2em 0 1.6em;break-after:avoid}p{margin:0;line-height:1.48;orphans:2;widows:2}
p + p{text-indent:1.4em} .title{margin:25% auto 0}.title p{letter-spacing:.12em}
hr{width:12%;margin:1.6em auto;border:0;border-top:1px solid}
code,pre{font-size:.88em;white-space:pre-wrap;overflow-wrap:anywhere}ol li{margin:.75em 0}
img{max-width:100%}`
const page = (title, html, style = css) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><title>${escape(title)}</title><style>${style}</style></head><body>${html}</body></html>`
const front = (b) =>
  `<section class="title" epub:type="titlepage"><h1>${escape(b.title)}</h1><p>${escape(b.author)}</p></section>`
const coverHTML = (src) =>
  `<img alt="Book cover" src="${src}" style="display:block;width:100%;height:95vh;object-fit:contain" />`
export async function epub(b, cover, variant) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  )
  const files = zip.folder('EPUB')
  const manifest = [],
    spine = []
  function add(id, title, html, style) {
    manifest.push(
      `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"${id === 'nav' ? ' properties="nav"' : ''}/>`,
    )
    spine.push(`<itemref idref="${id}"/>`)
    files.file(id + '.xhtml', page(title, html, style))
  }
  const showCover = cover && variant !== 'kindle'
  if (cover) {
    files.file('cover.jpg', cover, { compression: 'STORE' })
    manifest.push('<item id="art" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>')
    if (showCover)
      add(
        'cover',
        'Cover',
        '<section epub:type="cover">' + coverHTML('cover.jpg') + '</section>',
        'body{margin:0}',
      )
  }
  add('title', b.title, front(b))
  add(
    'rights',
    'Copyright',
    `<section epub:type="copyright-page"><h1>Copyright</h1><p>${escape(rights(b))}</p></section>`,
  )
  const toc = b.chapters.map((c, i) => `<li><a href="c${i}.xhtml">${escape(c.title)}</a></li>`).join('')
  add(
    'nav',
    'Contents',
    `<nav epub:type="toc"><h1>Contents</h1><ol>${toc}</ol></nav>
  <nav epub:type="landmarks" hidden="hidden"><h2>Landmarks</h2><ol>
  ${showCover ? '<li><a epub:type="cover" href="cover.xhtml">Cover</a></li>' : ''}
  <li><a epub:type="toc" href="nav.xhtml">Contents</a></li><li><a epub:type="bodymatter" href="c0.xhtml">Start reading</a></li></ol></nav>`,
  )
  b.chapters.forEach((c, i) =>
    add(
      'c' + i,
      c.title,
      `<section epub:type="chapter"><h1>${escape(c.title)}</h1>${render(c.text)}</section>`,
    ),
  )
  const uid = createHash('sha256')
    .update(b.id + variant)
    .digest('hex')
  files.file(
    'package.opf',
    `<?xml version="1.0" encoding="utf-8"?>
  <package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:identifier id="book">quire-${uid}</dc:identifier>
  <dc:title>${escape(b.title)}</dc:title><dc:creator>${escape(b.author)}</dc:creator>
  <dc:language>en</dc:language><dc:rights>${escape(rights(b))}</dc:rights>
  ${cover ? '<meta name="cover" content="art"/>' : ''}
  <meta property="dcterms:modified">${new Date().toISOString().split('.')[0]}Z</meta>
  </metadata><manifest>${manifest.join('')}</manifest><spine>${spine.join('')}</spine></package>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

export function printHTML(b, cover) {
  return page(
    b.title,
    (cover
      ? '<section class="art">' +
        coverHTML('data:image/jpeg;base64,' + cover.toString('base64')) +
        '</section>'
      : '') +
      front(b) +
      '<section><h1>Copyright</h1><p>' +
      escape(rights(b)) +
      '</p></section>' +
      b.chapters
        .map((c) => '<section><h1>' + escape(c.title) + '</h1>' + render(c.text) + '</section>')
        .join(''),
    css +
      ' @page{size:6in 9in;margin:.72in .65in} body{margin:0;font:11pt Georgia,serif}section+section{break-before:page}.art{page:cover} @page cover{margin:0}.art img{height:8.95in!important}.title{margin-top:2.3in}h1{font-size:21pt}',
  )
}

function docParagraphs(text) {
  return md.parse(text, {}).flatMap((token) => {
    if (token.type === 'hr')
      return [new Paragraph({ text: '*   *   *', alignment: AlignmentType.CENTER })]
    if (token.type === 'fence' || token.type === 'code_block') return [new Paragraph(token.content)]
    if (token.type !== 'inline') return []
    let bold = false,
      italics = false
    const children = []
    for (const t of token.children) {
      if (t.type.startsWith('strong')) bold = t.nesting === 1
      else if (t.type.startsWith('em_')) italics = t.nesting === 1
      else if (t.type.endsWith('break')) children.push(new TextRun({ break: 1 }))
      else
        children.push(
          new TextRun({
            text: t.content,
            bold,
            italics,
            font: t.type === 'code_inline' ? 'Courier New' : 'Georgia',
            size: 23,
          }),
        )
    }
    return [new Paragraph({ children, spacing: { after: 100, line: 340 } })]
  })
}
export async function word(b, cover) {
  const centered = (text, size, pageBreakBefore = false) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      pageBreakBefore,
      spacing: { before: 1700, after: 480 },
      children: [new TextRun({ text, size, font: 'Georgia' })],
    })
  const children = []
  if (cover)
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({ type: 'jpg', data: cover, transformation: { width: 480, height: 768 } }),
        ],
      }),
    )
  children.push(centered(b.title, 52, !!cover), centered(b.author, 30), centered(rights(b), 19))
  for (const c of b.chapters) {
    children.push(
      new Paragraph({
        text: c.title,
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        pageBreakBefore: true,
        spacing: { before: 1000, after: 600 },
      }),
      ...docParagraphs(c.text),
    )
  }
  return Packer.toBuffer(new Document({ title: b.title, creator: b.author, sections: [{ children }] }))
}
