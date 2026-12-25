import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { settings } from './business.mjs'
import { openStore, outbox } from './local.mjs'
import { handler } from './handler.mjs'
import { check } from './validation.mjs'

const deps = settings(process.env)
check(deps.config, deps.adminPassword, deps.secret)
const directory = '.local/' + process.env.BUSINESS
mkdirSync(directory, { recursive: true, mode: 0o700 })
deps.store = openStore(directory + '/requests.sqlite')
deps.mail = outbox(directory + '/outbox')

createServer(async (req, res) => {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined :
      req.iterator({ destroyOnReturn: false })
    const request = new Request('http://localhost' + req.url, {
      method: req.method, headers: req.headers, body, duplex: 'half',
    })
    const response = await handler(request, { ...deps, ip: req.socket.remoteAddress })
    req.resume()
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (response.body) await pipeline(Readable.fromWeb(response.body), res)
    else res.end()
  } catch {
    if (res.headersSent) res.destroy()
    else res.writeHead(400).end()
  }
}).listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000'))

