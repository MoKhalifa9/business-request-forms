export function resend(env, send = fetch) {
  const { MAIL_FROM: from, MAIL_TO: to, RESEND_API_KEY: key } = env
  if (![from, to, key].every(v => v?.trim() && !/[\r\n]/.test(v))) {
    throw Error('Missing or invalid mail settings')
  }
  return async message => {
    if (/[\r\n]/.test(message.subject)) throw Error('Invalid subject')
    if (/[\r\n]/.test(message.replyTo ?? '')) throw Error('Invalid reply-to')
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      // JSON.stringify leaves reply_to out when there is no address.
      body: JSON.stringify({ from, to: [to], reply_to: message.replyTo,
        subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(8000),
      // Workers does not accept 'error'. A redirect is not followed and fails the ok check.
      redirect: 'manual',
    })
    if (!response.ok) throw Error('Mail rejected')
  }
}
