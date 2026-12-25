import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { handler } from './handler.mjs'
import { openStore, outbox } from './local.mjs'
import { d1 } from './storage.mjs'
import { resend } from './mail.mjs'
import stationery from './businesses/stationery.mjs'
import appraisal from './businesses/appraisal.mjs'
import worker from './worker.mjs'

function fakeD1(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  return {
    prepare(sql) {
      const statement = db.prepare(sql)
      return {
        bind(...args) {
          return {
            async first() { return statement.get(...args) },
            async all() { return { results: statement.all(...args) } },
            async run() { return statement.run(...args) },
          }
        },
      }
    },
  }
}

const order = {
  customer: 'Mina', email: 'mina@example.org', product: 'Note cards',
  deadline: '2028-02-29', brief: '100 cards', consent: 'yes',
}

async function setup(t, options = {}) {
  const store = openStore(':memory:')
  t.after(() => store.close())
  const messages = []
  const deps = {
    store, config: stationery, ip: '192.0.2.1', now: Date.now(),
    adminPassword: crypto.randomUUID(), secret: crypto.randomUUID(),
    mail: async message => messages.push(message), ...options,
  }
  const auth = { authorization: 'Basic ' + btoa('admin:' + deps.adminPassword) }
  const request = (path, init) => handler(new Request('https://forms.example' + path, init), deps)
  const owner = (path = '/admin') => request(path, { headers: auth })
  const response = await request('/')
  assert.equal(response.status, 200)
  const html = await response.text()
  const token = html.match(/name="token" value="([^"]+)"/)[1]
  deps.now += 2500
  const submit = fields => request('/', {
    method: 'POST', body: new URLSearchParams({ ...order, token, ...fields }),
  })
  return { deps, messages, request, owner, submit, token, html, response }
}

for (const driver of ['SQLite', 'D1']) {
  test(driver + ' saves before notifying, confirms, lists and exports', async t => {
    const app = await setup(t, driver === 'D1' ? { store: d1(fakeD1(t)) } : {})
    const { deps, request, owner, submit, response, html } = app
    assert.match(html, /label for="email"/)
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors https:\/\/fern.example$/)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    let atDelivery
    deps.mail = async message => {
      atDelivery = { rows: await deps.store.list(), message }
    }
    const saved = await submit({ extra: 'ignored', sent: '1' })
    assert.equal(saved.status, 303)
    assert.equal(atDelivery.rows[0].sent, 0)
    assert.deepEqual(atDelivery.rows[0].values, order)
    assert.match(atDelivery.message.text, /100 cards/)
    assert.match(await (await request(saved.headers.get('location'))).text(), /confirm the design/)
    const listing = await owner()
    assert.match(listing.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.match(await listing.text(), /#1 · Sent/)
    const exportFile = await owner('/admin.csv')
    assert.match(exportFile.headers.get('content-disposition'), /attachment/)
    assert.match(await exportFile.text(), /"sent","Mina","mina@example.org"/)
  })
}

test('validation returns linked errors, escaped inputs and no side effects', async t => {
  const { submit, messages, deps } = await setup(t)
  const response = await submit({
    customer: '  ', email: 'x@y.org\r\nBcc: a@b.org', deadline: '2027-02-29',
    product: 'Other', brief: '</textarea><script>' + 'a'.repeat(2000), consent: '',
  })
  assert.equal(response.status, 422)
  const html = await response.text()
  for (const name of Object.keys(order)) {
    assert.ok(html.includes('aria-describedby="' + name + '-error"'))
    assert.ok(html.includes('id="' + name + '-error"'))
  }
  assert.ok(!html.includes('<script>'))
  assert.equal(messages.length, 0)
  assert.deepEqual(await deps.store.list(), [])
})

test('appraisal validates phone and writes local outbox', async t => {
  const directory = mkdtempSync('./outbox-test-')
  t.after(() => rmSync(directory, { recursive: true }))
  const { submit } = await setup(t, { config: appraisal, mail: outbox(directory) })
  const item = { item: 'Clock', description: 'Brass' }
  assert.equal((await submit({ ...item, phone: 'oops' })).status, 422)
  assert.equal((await submit({ ...item, phone: '+1 (555) 123-4567' })).status, 303)
  const [file] = readdirSync(directory)
  assert.match(readFileSync(directory + '/' + file, 'utf8'), /Clock/)
})

test('honeypot, missing and forged tokens are rejected, even when expired', async t => {
  const { deps, submit, token } = await setup(t)
  const forged = [{ token: '' }, { token: token + 'a' }, { token: '1.' + '0'.repeat(64) }]
  for (const fields of [{ website: 'spam' }, ...forged]) {
    assert.equal((await submit(fields)).status, 400)
  }
  deps.now += 7200001
  for (const fields of [{ website: 'spam' }, { token: token + 'a' }]) {
    const response = await submit(fields)
    assert.equal(response.status, 400)
    assert.doesNotMatch(await response.text(), /Mina/)
  }
  assert.deepEqual(await deps.store.list(), [])
})

for (const [timing, offset] of [['early', -1000], ['expired', 7200001]]) {
  test(timing + ' token re-shows escaped values with a fresh token that works', async t => {
    const { deps, submit, token, messages } = await setup(t)
    deps.now += offset
    const customer = '"><script>'
    const response = await submit({ customer })
    assert.equal(response.status, 422)
    const html = await response.text()
    assert.match(html, /role="alert"[^>]*>Your request has not been sent yet/)
    assert.ok(html.includes('value="&quot;&gt;&lt;script&gt;"'))
    assert.ok(html.includes('value="mina@example.org"'))
    assert.ok(html.includes('<option value="Note cards" selected>'))
    assert.ok(html.includes('value="2028-02-29"'))
    assert.ok(html.includes('>100 cards</textarea>'))
    assert.match(html, /value="yes" required checked/)
    assert.equal(messages.length, 0)
    assert.deepEqual(await deps.store.list(), [])
    const fresh = html.match(/name="token" value="([^"]+)"/)[1]
    assert.notEqual(fresh, token)
    deps.now += 2500
    assert.equal((await submit({ customer, token: fresh })).status, 303)
    assert.equal((await deps.store.list())[0].values.customer, customer)
  })
}

test('notification reply-to is the validated email, only when there is one', async t => {
  const app = await setup(t)
  assert.equal((await app.submit({ email: '  mina@example.org  ' })).status, 303)
  assert.equal(app.messages[0].replyTo, 'mina@example.org')

  const without = stationery.fields.filter(field => field.type !== 'email')
  const optional = stationery.fields.map(field =>
    field.type === 'email' ? { ...field, required: false } : field)
  for (const fields of [without, optional]) {
    const other = await setup(t, { config: { ...stationery, fields } })
    assert.equal((await other.submit({ email: '' })).status, 303)
    assert.ok(!('replyTo' in other.messages[0]))
  }
})

test('local outbox keeps reply-to', async t => {
  const directory = mkdtempSync('./outbox-test-')
  t.after(() => rmSync(directory, { recursive: true }))
  const { submit } = await setup(t, { mail: outbox(directory) })
  assert.equal((await submit()).status, 303)
  const [file] = readdirSync(directory)
  assert.equal(JSON.parse(readFileSync(directory + '/' + file, 'utf8')).replyTo, 'mina@example.org')
})

test('admin shows labels in config order, consent last and a UTC date', async t => {
  const { deps, submit, owner } = await setup(t, { now: Date.UTC(2026, 11, 25, 14, 5, 9) })
  assert.equal((await submit()).status, 303)
  const labels = html => [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map(match => match[1])
  const expected = [...stationery.fields.map(field => field.label),
    'I agree to Fern &amp; Folio contacting me about my order.']
  const html = await (await owner()).text()
  assert.deepEqual(labels(html), expected)
  assert.match(html, /<dd>Yes<\/dd><\/dl>/)
  assert.match(html, /Fri, 25 Dec 2026 14:05:11 UTC/)

  await deps.store.save('2026-12-25T00:00:00.000Z', { consent: 'yes', retired: 'kept', customer: 'Ali' })
  const newest = (await (await owner()).text()).split('<article>')[1]
  assert.deepEqual(labels(newest), ['Your name', 'retired', expected.at(-1)])
})

test('CSV starts with one UTF-8 byte order mark and keeps non-English text', async t => {
  const { deps, owner } = await setup(t)
  for (let i = 0; i < 51; i++) await deps.store.save('today', { customer: 'Zoë محمد 東京' })
  const bytes = new Uint8Array(await (await owner('/admin.csv')).arrayBuffer())
  assert.deepEqual([...bytes.subarray(0, 4)], [0xef, 0xbb, 0xbf, 0x22])
  const file = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  assert.equal(file.split('\uFEFF').length, 2)
  assert.ok(file.includes('"Zoë محمد 東京"'))
})

test('body cap with and without declared size, encoding and method', async t => {
  const { request, submit } = await setup(t)
  assert.equal((await submit({ padding: 'x'.repeat(32769) })).status, 413)
  assert.equal((await request('/', { method: 'POST', headers: {
    'content-type': 'application/x-www-form-urlencoded', 'content-length': '50000',
  } })).status, 413)
  assert.equal((await request('/', { method: 'POST', body: 'json' })).status, 415)
  assert.equal((await request('/', { method: 'PUT' })).status, 405)
})

test('submission throttling uses keyed IP buckets, expires and separates clients', async t => {
  const { deps, submit, owner } = await setup(t)
  const allow = deps.store.allow
  const buckets = []
  deps.store.allow = (key, ...args) => {
    buckets.push(key)
    return allow(key, ...args)
  }
  for (let i = 0; i < 10; i++) assert.equal((await submit({ token: '' })).status, 400)
  assert.equal((await submit()).status, 429)
  assert.match(buckets[0], /^[0-9a-f]{64}$/)
  assert.equal((await owner()).status, 200)
  deps.ip = '192.0.2.2'
  assert.equal((await submit()).status, 303)
  deps.ip = '192.0.2.1'
  deps.now += 600000
  assert.equal((await submit()).status, 303)
})

test('admin and CSV share authentication and throttling, secrets fail closed', async t => {
  const { deps, request, owner } = await setup(t)
  const challenge = await request('/admin')
  assert.equal(challenge.status, 401)
  assert.match(challenge.headers.get('www-authenticate'), /Basic/)
  const headers = { authorization: 'Basic ' + btoa('admin:incorrect') }
  for (let i = 1; i < 30; i++) {
    assert.equal((await request('/admin.csv', { headers })).status, 401)
  }
  assert.equal((await owner()).status, 429)
  deps.adminPassword = ''
  assert.equal((await request('/admin')).status, 503)
  assert.equal((await request('/')).status, 503)
})

test('mail rejection keeps unsent row and visitor confirmation', async t => {
  const env = { MAIL_FROM: 'a@example.org', MAIL_TO: 'b@example.org', RESEND_API_KEY: crypto.randomUUID() }
  let posted, redirect
  const mail = resend(env, async (url, init) => {
    posted = JSON.parse(init.body)
    redirect = init.redirect
    return new Response(null, { status: 500 })
  })
  const { submit, owner } = await setup(t, { mail })
  const response = await submit({ brief: 'Info\r\nBcc: attacker@example.org' })
  assert.equal(response.headers.get('location'), '/thanks')
  assert.deepEqual(posted.to, [env.MAIL_TO])
  assert.equal(posted.reply_to, order.email)
  assert.equal(redirect, 'manual')
  assert.doesNotMatch(posted.subject, /Bcc/)
  assert.match(await (await owner()).text(), /Unsent/)
  assert.throws(() => resend({ ...env, MAIL_FROM: 'a\nb' }))
  posted = undefined
  await assert.rejects(mail({ subject: 'x', text: 'y', replyTo: 'a@b.org\r\nBcc: c@d.org' }), /reply-to/)
  assert.equal(posted, undefined)
})

test('storage failure never sends or confirms', async t => {
  const { deps, submit, messages } = await setup(t)
  deps.store.save = async () => { throw Error('database unavailable') }
  assert.equal((await submit()).status, 503)
  assert.equal(messages.length, 0)
})

test('Worker binds business, trusted IP, D1, mail and admin credentials', async t => {
  const env = {
    BUSINESS: 'stationery', DB: fakeD1(t), ADMIN_PASSWORD: crypto.randomUUID(),
    SIGNING_SECRET: crypto.randomUUID(), RESEND_API_KEY: crypto.randomUUID(),
    MAIL_FROM: 'forms@example.org', MAIL_TO: 'owner@example.org',
  }
  const url = 'https://forms.example/'
  const headers = { 'CF-Connecting-IP': '192.0.2.10' }
  const send = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  const clock = t.mock.method(Date, 'now', () => 1800000000000)
  const page = await worker.fetch(new Request(url, { headers }), env)
  const token = (await page.text()).match(/name="token" value="([^"]+)"/)[1]
  clock.mock.mockImplementation(() => 1800000003000)
  const post = new Request(url, { method: 'POST', headers, body: new URLSearchParams({ ...order, token }) })
  assert.equal((await worker.fetch(post, env)).status, 303)
  const [endpoint, init] = send.mock.calls[0].arguments
  assert.equal(endpoint, 'https://api.resend.com/emails')
  assert.equal(init.headers.Authorization, 'Bearer ' + env.RESEND_API_KEY)
  headers.authorization = 'Basic ' + btoa('admin:' + env.ADMIN_PASSWORD)
  const list = await worker.fetch(new Request(url + 'admin', { headers }), env)
  assert.match(await list.text(), /#1 · Sent/)
})

test('HTML, SQL and spreadsheet payloads stay data across pages', async t => {
  const { deps, submit, owner } = await setup(t)
  const customer = '"><img src=x>\'; DROP TABLE submissions;--'
  assert.equal((await submit({ customer, brief: '=SUM(1,2)"' })).status, 303)
  assert.doesNotMatch(await (await owner()).text(), /<img/)
  assert.equal((await deps.store.list())[0].values.customer, customer)
  for (let i = 0; i < 50; i++) await deps.store.save('today', { customer: '\u200b@evil' })
  assert.match(await (await owner('/admin?before=2')).text(), /#1 · Sent/)
  const file = await (await owner('/admin.csv')).text()
  assert.ok(file.includes(`"'=SUM(1,2)"""`))
  assert.ok(file.includes(`"'\u200b@evil"`))
  assert.equal(file.trim().split('\r\n').length, 52)
})
