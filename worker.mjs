import { settings } from './business.mjs'
import { handler } from './handler.mjs'
import { resend } from './mail.mjs'
import { d1 } from './storage.mjs'

export default {
  fetch(request, env) {
    return handler(request, {
      ...settings(env),
      ip: request.headers.get('CF-Connecting-IP'),
      store: d1(env.DB),
      mail: message => resend(env)(message),
    })
  },
}
