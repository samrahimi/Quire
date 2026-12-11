import http from 'node:http'
import os from 'node:os'
import crypto from 'node:crypto'
import QRCode from 'qrcode'
import { readingHTML, selectedRange } from '../src/reading.mjs'
import { escape } from './publish.mjs'

export async function share(book, saveNote) {
  const addresses = Object.entries(os.networkInterfaces()).flatMap(([name, list]) =>
    list.filter((x) => x.family === 'IPv4' && !x.internal).map((x) => ({ name, ip: x.address })),
  )
  const addr = addresses.find((x) => x.name === 'en0') || addresses[0]
  if (!addr) throw Error('Connect to a shared Wi-Fi network first.')
  const token = crypto.randomBytes(24).toString('hex')
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    )
    const fail = () => {
      res.writeHead(400)
      res.end('This link or passage is no longer available.')
    }
    let url
    try {
      url = new URL(req.url, 'http://localhost')
    } catch {
      return fail()
    }
    if (url.pathname !== '/' + token) return fail()
    try {
      const b = book()
      const i = Number(url.searchParams.get('c') || 0)
      const c = b.chapters[i]
      if (!c) return fail()
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/json') return fail()
        let raw = ''
        req.setEncoding('utf8')
        for await (const part of req) {
          raw += part
          if (raw.length > 50000) return fail()
        }
        const { before, start, body, id } = JSON.parse(raw)
        if (
          c.id !== id ||
          typeof before !== 'string' ||
          !before.trim() ||
          !Number.isInteger(start) ||
          start < 0 ||
          c.text.slice(start, start + before.length) !== before ||
          typeof body !== 'string' ||
          !body.trim()
        )
          return fail()
        saveNote(c.id, { before, start, body: body.slice(0, 5000), id: crypto.randomUUID() })
        res.end('OK')
        return
      }
      const spec = JSON.stringify({ text: c.text, id: c.id }).replaceAll('<', '\\u003c')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(`<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(b.title)}</title>
      <style>body{max-width:38em;margin:auto;padding:18px 22px 120px;color:#252e2a;background:#fffefa;font:19px/1.75 Georgia,serif}nav{display:flex;gap:10px;position:sticky;top:0;padding:12px 0;background:#fffefa}select,button{padding:10px;border-radius:9px;font:15px system-ui;max-width:70%}button{background:#214f45;border:none;color:white}h1{font-size:1.7em;font-weight:400}mark{background:#ffebba}footer{position:fixed;bottom:0;background:#fffefa;width:100%;padding:16px 0;font:14px system-ui}code{overflow-wrap:anywhere}body.sepia{color:#483721;background:#f7eedb}body.dark{color:#e4e9e4;background:#202523;color-scheme:dark}nav,footer{background:inherit}nav select:first-child{flex:1;min-width:0}nav select,nav button{padding:8px}mark{color:#272310}</style>
      <nav><select onchange="location.search='?c='+this.value">${b.chapters.map((x, n) => `<option value="${n}" ${i === n ? 'selected' : ''}>${escape(x.title)}</option>`).join('')}</select><select aria-label="Theme" id="theme"><option value="light">Light</option><option value="dark">Dark</option><option value="sepia">Sepia</option></select><button onclick="location.reload()">Refresh</button></nav>
      <h1>${escape(c.title)}</h1><article>${readingHTML(c)}</article>
      <footer><button id="add">Add note</button> <span id="msg">Select text to annotate.</span></footer>
      <script>const ch=${spec},read=${selectedRange.toString()};let sel;
      const theme=document.getElementById('theme');theme.value=localStorage.quireTheme||'light';document.body.className=theme.value;theme.onchange=()=>{document.body.className=localStorage.quireTheme=theme.value}
      document.addEventListener('selectionchange',()=>{const s=read(document.querySelector('article'),ch.text);if(s){sel=s;msg.textContent=s.before.slice(0,26)+'…'}})
      add.onclick=async()=>{if(!sel)return;const body=prompt('What should change?');if(!body)return;try{const r=await fetch(location.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...sel,id:ch.id,body})});if(!r.ok)throw Error();msg.textContent='Note added';sel=null;getSelection().removeAllRanges()}catch{msg.textContent='Could not save. Refresh and retry.'}}</script>`)
    } catch {
      fail()
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, addr.ip, resolve))
  const url = `http://${addr.ip}:${server.address().port}/${token}`
  return { server, url, qr: await QRCode.toDataURL(url, { margin: 2, width: 280 }) }
}
