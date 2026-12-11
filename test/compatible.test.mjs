import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { generate, imageRequest, normalizeBaseURL } from '../skill/quire-novel/providers.mjs'
import { fictionInstructions } from '../skill/quire-novel/fiction.mjs'

test('a compatible server receives streamed text and image requests under its configured prefix', async (t) => {
  const calls = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    calls.push({ path: req.url, key: req.headers.authorization, body: Buffer.concat(chunks).toString() })
    if (req.url.endsWith('/chat/completions')) {
      res.setHeader('Content-Type', 'text/event-stream')
      for (const [content, finish_reason] of [
        ['One', null],
        [' page', 'stop'],
      ]) {
        res.write(
          'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason }] }) + '\n\n',
        )
      }
      res.end('data: [DONE]\n\n')
    } else if (req.url.endsWith('/edits')) {
      res.end(JSON.stringify({ data: [{ b64_json: Buffer.from('edit').toString('base64') }] }))
    } else if (req.url.endsWith('/generations')) {
      res.end(JSON.stringify({ data: [{ url: '/art.png' }] }))
    } else res.end('cover')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((done) => server.close(done)))
  const config = {
    provider: 'compatible',
    model: 'my-model:8b',
    baseURL: 'http://127.0.0.1:' + server.address().port + '/custom/v1//',
  }
  const parts = []
  assert.equal(
    await generate(config, 'Begin', { key: 'test-key', onText: (s) => parts.push(s) }),
    'One page',
  )
  assert.deepEqual(parts, ['One', 'One page'])
  assert.equal(calls[0].path, '/custom/v1/chat/completions')
  assert.equal(calls[0].key, 'Bearer test-key')
  assert.deepEqual(JSON.parse(calls[0].body), {
    model: config.model,
    messages: [
      { role: 'system', content: fictionInstructions },
      { role: 'user', content: 'Begin' },
    ],
    stream: true,
  })
  const [cover] = await imageRequest({ ...config, prompt: 'A shore' }, 'image-key')
  assert.equal(cover.toString(), 'cover')
  assert.equal(calls[1].path, '/custom/v1/images/generations')
  assert.equal(calls[1].key, 'Bearer image-key')
  assert.equal(calls[2].key, undefined)
  const [edit] = await imageRequest({ ...config, prompt: 'At night', assets: [cover] })
  assert.equal(edit.toString(), 'edit')
  assert.equal(calls[3].path, '/custom/v1/images/edits')
  assert.equal(calls[3].key, undefined)
  assert.match(calls[3].body, /name="image"; filename="art0.jpg"/)
})

test('base URLs accept local servers and exclude embedded credentials and ambiguous suffixes', () => {
  assert.equal(normalizeBaseURL(' http://localhost:1234/v1 '), 'http://localhost:1234/v1/')
  for (const value of [
    '',
    'localhost:1234',
    'file:///path',
    'https://key@host',
    'https://host/?token=123',
    'https://host/#fragment',
  ])
    assert.throws(() => normalizeBaseURL(value), /base URL/)
})
