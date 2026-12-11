const { app, dialog, shell, safeStorage } = require('electron')
const { join } = require('node:path')
const fs = require('node:fs')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const root = fs.mkdtempSync(join(tmpdir(), 'quire-check-'))
process.env.QUIRE_TEST_DIR = root
process.env.GEMINI_API_KEY = 'fixture'
process.env.OPENROUTER_API_KEY = 'router-fixture'
process.env.ABLITERATION_API_KEY = 'abliteration-fixture'
const abliterationIDs = [
  'abliterated-model',
  'abliterated-model-large',
  'abliterated-model-large-v2',
  'abliterated-model-large-flash',
  'new-catalog-entry',
]
let abliterationKey = 'abliteration-fixture'
let slow = false
let expectedKey = 'router-fixture'
// Exercise the encrypted override and environment fallback without touching the user's keychain.
safeStorage.isEncryptionAvailable = () => true
safeStorage.encryptString = (value) => Buffer.from('fixture:' + value)
safeStorage.decryptString = (value) => value.toString().slice(8)
let expectFreshChat = false
let calls = 0,
  captured = null
global.fetch = async (url, { body, headers }) => {
  if (url.startsWith('http://fixture.local/')) {
    const mode = JSON.parse(body).messages[1].content
    assert.equal(JSON.parse(body).model, mode + '-custom')
    assert.equal(
      headers.Authorization,
      mode === 'writing' && url.includes('/writing/') ? 'Bearer custom-fixture' : undefined,
    )
    return new Response(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: mode }, finish_reason: 'stop' }] }) +
        '\n\n',
    )
  }
  if (url.startsWith('https://api.abliteration.ai/v1/')) {
    assert.equal(headers.Authorization, 'Bearer ' + abliterationKey)
    if (url.endsWith('/models'))
      return Response.json({ data: abliterationIDs.map((id) => ({ id, output_modalities: ['text'] })) })
    assert.equal(url, 'https://api.abliteration.ai/v1/chat/completions')
    const req = JSON.parse(body)
    assert.match(req.messages[0].content, /artistic freedom/)
    assert.equal(req.messages[0].role, 'system')
    const mode = req.messages[1].content
    assert.equal(
      req.model,
      mode === 'writing' ? 'abliterated-model-large-v2' : 'abliterated-model-large-flash',
    )
    assert.equal(req.reasoning_effort, mode === 'writing' ? 'high' : 'low')
    assert.equal(req.reasoning, undefined)
    return new Response(
      'data: ' +
        JSON.stringify({
          choices: [{ delta: { content: 'Received ' + mode }, finish_reason: 'stop' }],
        }) +
        '\n\ndata: [DONE]\n\n',
    )
  }
  const data = JSON.parse(body)
  assert.equal(headers.Authorization, 'Bearer ' + expectedKey)
  if (url === 'https://openrouter.ai/api/v1/images') {
    assert.equal(data.model, 'openai/gpt-image-2.5-sunburst')
    assert.equal(data.input_references.length, 1)
    const jpeg = data.input_references[0].image_url.url.split(',')[1]
    return Response.json({ data: [{ b64_json: jpeg }] })
  }
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(data.model, 'google/gemini-4-neon')
  assert.deepEqual(
    data.messages.map((m) => m.role),
    ['system', 'user'],
  )
  assert.match(data.messages[0].content, /three smells/)
  assert.match(data.messages[0].content, /artistic freedom/)
  const prompt = data.messages[1].content
  const request = JSON.parse(prompt.split('\n\n').at(-1))
  let reply = ''
  if (request.conversation?.at(-1)?.text === 'Context probe') {
    captured = request.focus
    if (expectFreshChat) {
      assert.deepEqual(
        request.conversation.map((m) => m.text),
        ['Context probe'],
      )
      expectFreshChat = false
    }
    reply = JSON.stringify({ message: 'Context captured', tools: [] })
  } else if (prompt.includes('Invent five'))
    reply = JSON.stringify({ loglines: ['A railway mystery.', 'A sea journey.'] })
  else if (prompt.includes('Develop a detailed'))
    reply = JSON.stringify({
      synopsis: 'The journey home.',
      characters: [{ name: 'Anne', role: 'Hero', details: 'A traveller.' }],
      beats: [
        { title: 'Start', details: 'Anne leaves.' },
        { title: 'Finish', details: 'Anne arrives.' },
      ],
    })
  else if (prompt.includes('Write exactly one')) {
    calls++
    const part = request.project.beats[calls - 1]
    if (calls === 2) assert.match(request.project.previousText, /She boarded/)
    reply =
      '# Chapter ' +
      calls +
      '\n\n' +
      (calls === 1 ? 'She boarded the train.' : 'She was home.') +
      '\n%%STATE%%' +
      JSON.stringify({ summary: 'A journey', covered: [part.id], finished: calls === 2 })
  } else if (prompt.includes('Review the supplied'))
    reply = JSON.stringify({
      edits: [{ before: 'She was home.', after: 'Home at last.', reason: 'Test' }],
    })
  else if (prompt.includes('Reconcile this chapter')) {
    const edits = request.text.includes('She boarded')
      ? [{ before: 'She boarded', after: 'Anna boarded', reason: 'Use her new name' }]
      : []
    reply = JSON.stringify({ edits, summary: 'A trip home', covered: [] })
  } else if (prompt.includes('Revise the outline according')) {
    reply = JSON.stringify({
      characters: [{ id: request.project.characters[0].id, name: 'Anna' }],
      synopsis: 'Anna travels home.',
    })
  } else if (prompt.includes('Regenerate only this chapter')) {
    assert.match(request.direction, /lyrical/)
    reply = JSON.stringify({
      text: 'Beneath the singing rails, home waited.',
      summary: 'She arrives.',
      covered: [],
    })
  } else if (request.conversation?.at(-1)?.text === 'Delete this chapter') {
    reply = JSON.stringify({
      message: 'Already confirmed',
      tools: [{ tool: 'delete_chapter', chapter: request.focus.chapter, confirmed: true }],
    })
  } else if (prompt.includes('You are Quire,')) {
    reply = JSON.stringify(
      request.results.length
        ? {
            message: 'I found her arrival and proposed a change.',
            tools: [
              {
                tool: 'edit',
                chapter: 3,
                edits: [{ before: 'home waited', after: 'the village waited', reason: 'More specific' }],
              },
              { tool: 'continuity', chapter: 3, summary: 'Return to the village.', covered: [] },
            ],
          }
        : { message: 'Checking.', tools: [{ tool: 'read', chapter: 3 }], more: true },
    )
  } else throw Error('Unexpected task')
  const line = (text, finishReason) =>
    'data: ' +
    JSON.stringify({
      choices: [{ delta: { content: text }, finish_reason: finishReason ? 'stop' : null }],
    }) +
    '\n\n'
  const parts = reply.split('%%STATE%%')
  return new Response(
    new ReadableStream({
      async start(stream) {
        const emit = (text) => stream.enqueue(new TextEncoder().encode(text))
        emit(
          'data: ' +
            JSON.stringify({
              choices: [
                {
                  delta: {
                    reasoning_details: [
                      {
                        type: 'reasoning.summary',
                        summary:
                          'Checking the premise against the chosen genres and looking for distinct stakes.',
                      },
                    ],
                  },
                },
              ],
            }) +
            '\n\n',
        )
        if (slow) await wait(2900)
        if (parts.length === 2) {
          emit(line(parts[0]))
          await wait(500)
          emit(line('%%STATE%%' + parts[1], 'STOP'))
        } else emit(line(reply, 'STOP'))
        stream.close()
      },
    }),
  )
}
console.log(root)
dialog.showSaveDialog = async (_, opts) => ({
  filePath: join(root, 'proof.' + opts.filters[0].extensions[0]),
})
shell.showItemInFolder = () => {}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
app.once('browser-window-created', (_, win) => {
  const web = win.webContents
  web.setBackgroundThrottling(false)
  web.on('console-message', (_, d) => {
    if (d.level === 'error' || d.level === 'warning') console.log(d.message)
  })
  const js = (code) => web.executeJavaScript(code, true)
  const capture = async () => {
    try {
      return await web.capturePage()
    } catch (e) {
      if (e.message !== 'UnknownVizError') throw e
      await wait(150)
      return web.capturePage()
    }
  }
  const snap = async (name) =>
    fs.writeFileSync(join(root, name + '.png'), (await capture()).resize({ width: 1150 }).toPNG())
  const click = async (selector) => {
    if (!(await js(`!!document.querySelector(${JSON.stringify(selector)})`)))
      throw Error('Missing click target ' + selector)
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`)
    await wait(150)
  }
  const check = async (selector) => {
    if (!(await js(`!!document.querySelector(${JSON.stringify(selector)})`)))
      throw Error('Missing ' + selector)
  }
  web.once('did-finish-load', async () => {
    try {
      await wait(1100)
      console.log(await js('document.body.innerText.slice(0,340)'))
      const fill = async (sel, value) => {
        await js(
          `(()=>{const el=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`,
        )
        await wait(75)
      }
      const probe = async () => {
        captured = null
        await js("document.querySelector('.composer textarea').focus()")
        await fill('.composer textarea', 'Context probe')
        await click('.composer button.primary')
        assert.ok(captured, 'Agent should receive UI focus')
        return captured
      }
      await snap('reader')
      await click('button[title="Open agent"]')
      const top = await probe()
      assert.match(top.scene.visibleText, /third floor/)
      await js("document.querySelector('.page').scrollTop=5900")
      await wait(160)
      const lower = await probe()
      assert.notEqual(lower.scene.centerParagraph, top.scene.centerParagraph)
      assert.ok(!lower.scene.visibleText.includes('third floor of Building 19'))
      await js("document.querySelector('.page').scrollTop=0")
      await wait(120)
      await js(
        `(()=>{const t=document.querySelector('article span').firstChild,r=document.createRange();r.setStart(t,3);r.setEnd(t,18);getSelection().removeAllRanges();getSelection().addRange(r);t.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))})()`,
      )
      await wait(80)
      await check('.quoted')
      const highlight = await probe()
      assert.equal(highlight.selection.start, 3)
      assert.match(highlight.selection.before, /third/)
      await click('.chaplist .chapterRow:nth-child(2) > button:first-child')
      const moved = await probe()
      assert.equal(moved.selection, undefined)
      assert.equal(moved.chapter, 2)
      await click('.chaplist button:first-child')
      await click('.reviewTabs button:first-child')
      await check('.prose mark')
      await js(
        `(function(){let el=document.querySelector('article span').firstChild,r=document.createRange();r.setStart(el,3);r.setEnd(el,19);getSelection().removeAllRanges();getSelection().addRange(r);el.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))})()`,
      )
      await wait(150)
      await click('.selection button')
      await js(
        `(function(){const el=document.querySelector('textarea');Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set.call(el,'Clarify this.');el.dispatchEvent(new Event('input',{bubbles:true}))})()`,
      )
      await wait(80)
      await click('.modal .primary')
      await check('mark.note')
      await js("document.querySelector('.page').scrollTop=2800")
      await click('.revision blockquote')
      await wait(1150)
      assert.ok(
        await js("document.querySelector('.page').scrollTop<500 && CSS.highlights.has('destination')"),
      )
      await click('.review .tabs button')
      await click('.revision footer button')
      assert.equal(await js('document.querySelectorAll(".revision").length'), 1)
      await click('.segment button:nth-child(2)')
      await check('.tiptap')
      await js(
        "document.querySelector('.tiptap').focus();document.execCommand('insertText',false,'Smoke test. ')",
      )
      await wait(200)
      await click('.segment button')
      assert.ok(await js("document.querySelector('article').innerText.includes('Smoke test.')"))
      await click('button[title="Chapter history"]')
      await check('.historySnippet')
      await click('.historySnippet')
      assert.ok(await js("CSS.highlights.has('destination')"))
      await click('.version .restore')
      assert.ok(!(await js("document.querySelector('article').innerText.includes('Smoke test.')")))
      await click('.side nav button')
      await check('.tagbox')
      await click('.side nav button:nth-child(2)')
      await click('.planTabs button:nth-child(3)')
      await click('.formpage>.outlinebtn')
      await check('.outlinecard')

      await click('.side nav button:nth-child(4)')
      await wait(300)
      if (await js("!!document.querySelector('.proposal')")) await click('.modal .primary')
      await wait(500)
      await snap('cover')
      await check('.crop')
      await click('.side nav button:nth-child(5)')
      await check('.exportSummary')
      await click('.sidefoot button')
      await check('.modelgrid')
      const settings = () => js('window.quire.init().then(x=>x.settings)')
      assert.equal((await settings()).hasOpenRouter, true)
      assert.equal(JSON.stringify(await settings()).includes('router-fixture'), false)
      assert.equal(await js("document.querySelectorAll('.modelgrid').length"), 3)
      await snap('settings')
      assert.equal((await settings()).hasAbliteration, true)
      assert.equal(JSON.stringify(await settings()).includes('abliteration-fixture'), false)
      assert.equal(
        await js(
          'document.querySelectorAll(\'select[aria-label="Cover artwork provider"] option[value=abliteration]\').length',
        ),
        0,
      )
      for (const [index, role] of ['Planning and writing', 'Editing and review'].entries()) {
        await fill('select[aria-label="' + role + ' provider"]', 'abliteration')
        await wait(120)
        await js("document.querySelectorAll('.modelField .choicesToggle')[" + index + '].click()')
        await wait(180)
        assert.deepEqual(
          await js("Array.from(document.querySelectorAll('.suggestions button'),el=>el.textContent)"),
          abliterationIDs,
        )
        if (index === 0) await snap('abliteration')
        await js("document.querySelectorAll('.modelField input')[" + index + '].blur()')
      }
      await click('.modal .primary')
      const abSettings = await settings()
      assert.equal(abSettings.imageProvider, 'openrouter')
      assert.equal(abSettings.editing.provider, 'abliteration')
      assert.equal(abSettings.writing.provider, 'abliteration')
      const abGenerate = (mode) =>
        js(`window.quire.generate({id:'ab-'+Date.now(),mode:'${mode}',prompt:'${mode}'})`)
      assert.equal(await abGenerate('writing'), 'Received writing')
      await click('.sidefoot button')
      await fill('[data-credential=abliterationKey] input', 'ab-override')
      await click('.modal .primary')
      abliterationKey = 'ab-override'
      assert.equal(await abGenerate('editing'), 'Received editing')
      assert.ok(!JSON.stringify(await settings()).includes('ab-override'))
      assert.ok(!fs.readFileSync(join(root, 'preferences.json'), 'utf8').includes('ab-override'))
      await click('.sidefoot button')
      abliterationKey = 'abliteration-fixture'
      await click('[data-credential=abliterationKey] .textbtn')
      await click('.modal .primary')
      assert.equal(await abGenerate('editing'), 'Received editing')
      await click('.sidefoot button')
      for (const [role, label] of [
        ['writing', 'Planning and writing'],
        ['editing', 'Editing and review'],
        ['image', 'Cover artwork'],
      ]) {
        await fill('select[aria-label="' + label + ' provider"]', 'compatible')
        await fill('input[aria-label="' + label + ' model"]', role + '-custom')
        await fill(
          'input[aria-label="' + label + ' API base URL"]',
          'http://fixture.local/' + role + '/v1',
        )
      }
      await fill('input[aria-label="Planning and writing API key"]', 'custom-fixture')
      await click('.modal .primary')
      const generic = await settings()
      assert.equal(generic.connections.writing.hasKey, true)
      assert.equal(generic.connections.editing.hasKey, false)
      assert.equal(generic.imageProvider, 'compatible')
      assert.ok(!JSON.stringify(generic).includes('custom-fixture'))
      assert.ok(!fs.readFileSync(join(root, 'preferences.json'), 'utf8').includes('custom-fixture'))
      assert.equal(await abGenerate('writing'), 'writing')
      assert.equal(await abGenerate('editing'), 'editing')
      await click('.sidefoot button')
      await fill(
        'input[aria-label="Planning and writing API base URL"]',
        'http://fixture.local/second/v1',
      )
      await click('.modal .primary')
      assert.equal((await settings()).connections.writing.hasKey, false)
      assert.equal(await abGenerate('writing'), 'writing')
      await click('.sidefoot button')
      await click('.routerBanner button')

      for (const [i, model] of [
        'google/gemini-4-neon',
        'google/gemini-4-neon',
        'openai/gpt-image-2.5-sunburst',
      ].entries()) {
        await js("document.querySelectorAll('.modelField .choicesToggle')[" + i + '].click()')
        await wait(170)
        await check('.suggestions')
        assert.ok(await js("document.querySelectorAll('.suggestions button').length>10"))
        assert.equal(await js("document.querySelectorAll('.modelField input')[" + i + '].value'), model)
        if (!i) await snap('models')
      }
      await fill('.modelField input', 'custom/provider-model:free')
      await click('.modal .primary')
      assert.equal((await settings()).writing.model, 'custom/provider-model:free')
      await click('.sidefoot button')
      await click('.routerBanner button')
      await click('.modal .primary')
      const config = await settings()
      assert.equal(config.writing.model, 'google/gemini-4-neon')
      await click('.sidefoot button')
      await fill('.apiKeys input', 'fake-override')
      await click('.modal .primary')
      assert.ok(!JSON.stringify(await settings()).includes('fake-override'))
      assert.ok(!fs.readFileSync(join(root, 'preferences.json'), 'utf8').includes('fake-override'))
      expectedKey = 'fake-override'
      const generated = await js(
        "window.quire.init().then(({book})=>window.quire.images({prompt:'Test cover',ids:[book.cover],count:1}))",
      )
      assert.equal(generated.length, 1)
      await click('.sidefoot button')
      await click('.apiKeys .textbtn')
      await click('.modal .primary')
      expectedKey = 'router-fixture'
      assert.ok(
        !Object.hasOwn(JSON.parse(fs.readFileSync(join(root, 'preferences.json'))), 'openrouterKey'),
      )
      for (const format of ['epub', 'pdf', 'docx', 'md', 'jpg']) {
        console.log(
          await js(
            `window.quire.init().then(({book})=>window.quire.export({book,format:'${format}',variant:'apple'}))`,
          ),
        )
        assert.ok(fs.statSync(join(root, 'proof.' + format)).size > 100)
      }
      await click('.project')
      await click('.modal .primary')
      await click('.modal form button')
      await check('.tagbox')
      await click('.chapLabel button')
      await click('.modal .primary')
      await check('.tiptap')
      await click('.side nav button')
      const author = 'input[aria-label="Author influences"]'
      await click('button[aria-label="Show Author influences options"]')
      await wait(140)
      assert.equal(await js("document.querySelectorAll('.suggestions button').length"), 30)
      await fill(author, 'sosEki')
      await check('.suggestions button')
      await click('.suggestions button')
      assert.match(await js("document.querySelector('.tagbox .tag').innerText"), /Sōseki/)
      await fill('input[aria-label="Genres"]', 'cyberpunk')
      await click('.suggestions button')
      await snap('genres')
      slow = true
      await click('.fieldAction button')
      await wait(1550)
      await check('.activityCard .traceSummary')
      assert.match(await js("document.querySelector('.traceSummary').innerText"), /chosen genres/)
      await snap('activity')
      slow = false
      await wait(1480)
      await check('.pitch')
      await click('button[title="Close panel"]')
      await click('.pitch')
      await click('.bottom .primary')
      await check('.planTabs')
      await click('.bottom .primary')
      await click('.modal .selects button:nth-child(2)')
      await click('.modal .primary')
      await check('article')
      assert.match(await js('document.body.innerText'), /She boarded/)
      await wait(600)
      await click('.chaplist .chapterRow:nth-child(2) > button:first-child')
      await wait(550)
      assert.match(await js('document.querySelector("article").innerText'), /She boarded/)
      await click('.chaplist .chapterRow:nth-child(3) > button:first-child')
      assert.match(await js('document.querySelector("article").innerText'), /She was home/)
      if (!(await js("!!document.querySelector('.review')")))
        await click('button[title="Toggle review panel"]')
      await click('.reviewTabs button:first-child')
      await click('.reviewBottom button')
      await click('.modal .primary')
      await check('.revision')
      await click('.revision .soft')
      assert.match(await js('document.querySelector("article").innerText'), /Home at last/)
      assert.equal(calls, 2)
      await click('.side nav button:nth-child(2)')
      await click('.planTabs button:nth-child(2)')
      await js(
        "document.querySelector('.outlinecard textarea').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));document.querySelector('.outlinecard textarea').focus()",
      )
      await click('button[title="Open agent"]')
      const card = await probe()
      assert.equal(card.activeEntry.name, 'Anne')
      assert.equal(card.section, 'Characters')
      assert.equal(card.field.label, 'Character sheet')
      await click('button[title="Open agent"]')
      await click('.outlinecard .row .soft')
      await fill('.modal textarea', 'Rename Anne to Anna')
      await click('.modal .primary')
      await check('.proposal')
      await snap('outlineReview')
      await click('.modal .primary')
      assert.equal(await js("document.querySelector('.outlinecard input').value"), 'Anna')
      await click('.chaplist .chapterRow:nth-child(2) > button:first-child')
      assert.match(await js("document.querySelector('article').innerText"), /Anna boarded/)
      await click('.chaplist .chapterRow:nth-child(3) > button:first-child')
      await click('button[title="Toggle review panel"]')
      await click('button[title="Rewrite chapter"]')
      await fill('.modal textarea', 'More lyrical')
      await click('.modal .primary')
      await check('.comparison')
      await click('.modal .primary')
      await check('.historySnippet')
      assert.match(await js("document.querySelector('article').innerText"), /home waited/)
      await click('button[title="Open agent"]')
      await click('.segment button:nth-child(2)')
      await js("const editorArea=document.querySelector('.tiptap');editorArea.focus()")
      await wait(120)
      const editing = await probe()
      assert.match(editing.cursor.suffix, /singing rails/)
      await click('.segment button:first-child')
      await fill('.composer textarea', 'Specify the village and update the record.')
      await click('.composer button.primary')
      await check('.proposal')
      await click('.modal .primary')
      assert.match(await js("document.querySelector('article').innerText"), /village waited/)
      await click('.activityCard .traceHeader')
      const tools = await js("document.querySelector('.traceBody').innerText")
      assert.match(tools, /Read manuscript/)
      assert.match(tools, /Edit passages/)
      assert.match(tools, /Update continuity/)
      assert.ok(
        await js(
          "document.querySelector('.activityCard').getBoundingClientRect().bottom<=document.querySelector('.composer').getBoundingClientRect().top+1",
        ),
      )
      await snap('tools')
      await click('button[title="Reading preferences"]')
      await click('.themes button:nth-child(2)')
      await click('.modal header button')
      await snap('dark')
      await click('button[title="Reading preferences"]')
      await click('.themes button:nth-child(3)')
      await click('.modal header button')
      await click('button[title="Chapter history"]')
      await snap('sepia')
      assert.equal(await js('document.documentElement.dataset.theme'), 'sepia')
      await click('.side nav button:nth-child(2)')
      await fill('.formpage textarea', 'A revised plot.')
      await check('.sync')
      await click('.side nav button:nth-child(3)')
      await check('.proposal')
      await click('.modal .primary')
      assert.equal(await js("!!document.querySelector('.sync')"), false)
      await js(
        "window.quire.init().then(({book})=>window.quire.partial({id:book.id,draft:{text:'A recovered scene',index:book.chapters.length}}))",
      )
      web.reload()
      await wait(950)
      assert.match(await js('document.body.innerText'), /A recovered scene/)
      await click('.paper .actions .primary')
      assert.equal(await js('window.quire.init().then(({book})=>book.chapters.length)'), 4)
      const savedChapters = () => js('window.quire.init().then(({book})=>book.chapters)')
      const original = await savedChapters()
      await click('.chapterRow:first-child .deleteChapter')
      await check('.modal .confirmDelete')
      assert.ok(
        (await js("document.querySelector('.deletionTarget').textContent")).includes(original[0].title),
      )
      await snap('delete')
      await click('.modal .outlinebtn')
      assert.deepEqual(await savedChapters(), original)
      await click('.chapterRow:first-child .deleteChapter')
      await click('.modal .confirmDelete')
      assert.deepEqual(await savedChapters(), original.slice(1))
      assert.match(await js('document.body.innerText'), /A recovered scene/)
      await click('.undoDelete')
      assert.deepEqual(await savedChapters(), original)
      await click('button[title="Open agent"]')
      const send = async (message) => {
        await fill('.composer textarea', message)
        await click('.composer button.primary')
        await wait(180)
      }
      await send('Delete this chapter')
      await check('.composer textarea[placeholder*="yes"]')
      assert.ok(
        (await js("document.querySelector('.conversation').innerText")).includes(original[3].title),
      )
      assert.deepEqual(await savedChapters(), original)
      const clearButton = 'button[title="Clear conversation"]'
      const savedChat = () => js('window.quire.init().then(({book})=>book.chat)')
      const history = await savedChat()
      await click(clearButton)
      await check('.modal[aria-label="Clear conversation?"]')
      await snap('clear-chat')
      await click('.modal .outlinebtn')
      assert.deepEqual(await savedChat(), history)
      await check('.composer textarea[placeholder*="yes"]')
      await fill('.composer textarea', 'Unsent draft')
      await click(clearButton)
      await click('.modal .confirmDelete')
      await check('.agentIntro')
      await check(clearButton + ':disabled')
      assert.equal(await js("document.querySelector('.composer textarea').value"), 'Unsent draft')
      await check('.composer textarea[placeholder*="Ask Quire"]')
      assert.deepEqual(await savedChat(), [])
      assert.deepEqual(await savedChapters(), original)
      web.reload()
      await wait(950)
      await click('button[title="Open agent"]')
      await check('.agentIntro')
      expectFreshChat = true
      await probe()
      assert.equal(expectFreshChat, false)
      await send('Delete this chapter')
      await send('no')
      assert.deepEqual(await savedChapters(), original)
      await send('Delete this chapter')
      await send('Yes, please.')
      assert.deepEqual(await savedChapters(), original.slice(0, 3))
      await check('.chapterRow:nth-child(3) button.current')
      web.reload()
      await wait(950)
      await check('.chapterRow:nth-child(3) button.current')
      assert.deepEqual(await savedChapters(), original.slice(0, 3))
      for (let i = 3; i > 0; i--) {
        await click('.chapterRow:first-child .deleteChapter')
        await click('.modal .confirmDelete')
      }
      await check('.empty')
      assert.deepEqual(await savedChapters(), [])
      await click('.undoDelete')
      assert.deepEqual(await savedChapters(), [original[2]])
      console.log('PASS')
      app.exit(0)
    } catch (e) {
      console.error(e)
      console.log(await js('document.body.innerText.slice(-700)'))
      await snap('failure')
      app.exit(1)
    }
  })
})
require('../build/main.cjs')
