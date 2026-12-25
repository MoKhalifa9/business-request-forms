import { admin, confirmation, csv, form } from './views.mjs'
import { check, validate } from './validation.mjs'

const encoder = new TextEncoder()
const limit = 32768

async function readBody(request) {
  if (Number(request.headers.get('content-length')) > limit) return null
  const reader = request.body?.getReader()
  const buffer = new Uint8Array(limit)
  let offset = 0
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    if (offset + value.length > limit) {
      reader.cancel().catch(() => {})
      return null
    }
    buffer.set(value, offset)
    offset += value.length
  }
  return new URLSearchParams(new TextDecoder().decode(buffer.subarray(0, offset)))
}

async function signatures(secret) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  const sign = text => crypto.subtle.sign('HMAC', key, encoder.encode(text))
  return {
    async hex(text) {
      const bytes = new Uint8Array(await sign(text))
      return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    },
    async authentic(header, password) {
      // Compare fixed-size MACs using native verification, including the username.
      const expected = 'Basic ' + btoa(String.fromCharCode(...encoder.encode('admin:' + password)))
      const mac = await sign('auth:' + expected)
      return crypto.subtle.verify('HMAC', key, mac, encoder.encode('auth:' + header))
    },
  }
}

export async function handler(request, deps) {
  const { config, store, mail, ip, adminPassword, secret, now = Date.now() } = deps
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  })
  const reply = (body, status = 200) => new Response(body, { status, headers })
  try {
    check(config, adminPassword, secret)
    if (!ip) return reply('Service unavailable', 503)
    const url = new URL(request.url)
    const path = url.pathname
    const owner = path === '/admin' || path === '/admin.csv'
    if (!owner && path !== '/' && path !== '/thanks') return reply('Not found', 404)
    const ancestors = owner ? "'none'" : config.origins.join(' ') || "'none'"
    headers.set('Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors " + ancestors)
    if (request.method !== 'GET' && !(path === '/' && request.method === 'POST')) {
      headers.set('Allow', path === '/' ? 'GET, POST' : 'GET')
      return reply('Method not allowed', 405)
    }
    if (path === '/thanks') return reply(confirmation(config))
    const sig = await signatures(secret)
    const limited = async (scope, max) =>
      !(await store.allow(await sig.hex(scope + ':' + ip), now, max))

    if (owner) {
      if (await limited('admin', 30)) return reply('Try again later', 429)
      if (!await sig.authentic(request.headers.get('authorization'), adminPassword)) {
        headers.set('WWW-Authenticate', 'Basic realm="Submissions", charset="UTF-8"')
        return reply('Authentication required', 401)
      }
      if (path === '/admin.csv') {
        headers.set('Content-Type', 'text/csv; charset=utf-8')
        headers.set('Content-Disposition', 'attachment; filename="submissions.csv"')
        return reply(csv(config, store))
      }
      const cursor = url.searchParams.get('before')
      if (cursor !== null && (!Number.isSafeInteger(+cursor) || +cursor < 1)) return reply('Invalid cursor', 400)
      return reply(admin(config, await store.list(cursor ? +cursor : undefined)))
    }

    const tokenFor = async time => time + '.' + await sig.hex('form:' + time)
    if (request.method === 'GET') return reply(form(config, await tokenFor(now)))
    if (await limited('submit', 10)) return reply('Try again later', 429)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
        'application/x-www-form-urlencoded') return reply('Unsupported form encoding', 415)
    const data = await readBody(request)
    if (!data) return reply('Request too large', 413)
    const token = data.get('token') || ''
    const time = Number(token.split('.')[0])
    if (data.getAll('website').some(Boolean) || !Number.isSafeInteger(time) ||
        token !== await tokenFor(time)) {
      return reply('Please return to the form, refresh and try again.', 400)
    }
    const { values, errors } = validate(config.fields, data)
    // A genuine token outside its time window keeps the visitor's answers.
    if (now - time < 2000 || now - time > 7200000) {
      const notice = 'Your request has not been sent yet. The form was sent too quickly or was open too long. ' +
        'Your answers are still here. Wait a few seconds, then press Send request again.'
      return reply(form(config, await tokenFor(now), values, {}, notice), 422)
    }
    if (Object.keys(errors).length) return reply(form(config, token, values, errors), 422)

    const id = await store.save(new Date(now).toISOString(), values)
    const email = config.fields.find(f => f.type === 'email')
    try {
      await mail({
        subject: config.name + ' request #' + id,
        text: config.fields.map(f => f.label + '\n' + values[f.name]).join('\n\n'),
        ...(email && values[email.name] && { replyTo: values[email.name] }),
      })
      await store.markSent(id)
    } catch {
      console.error('Notification unconfirmed for submission', id)
    }
    headers.set('Location', '/thanks')
    return reply(null, 303)
  } catch {
    return reply('Service unavailable', 503)
  }
}
