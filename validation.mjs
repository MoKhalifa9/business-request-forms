export function check(config, adminPassword, secret) {
  if (!adminPassword?.trim() || !secret?.trim()) throw Error('Set ADMIN_PASSWORD and SIGNING_SECRET')
  const names = new Set(['website', 'token', 'consent', 'id', 'created', 'status'])
  for (const field of config.fields) {
    const { name, type, max, options } = field
    if (!/^[a-z][a-z0-9_]*$/i.test(name) || name in Object.prototype || names.has(name) ||
        !['text','textarea','email','phone','date','select'].includes(type) ||
        !Number.isSafeInteger(max) || max < 1 ||
        (type === 'select' && (!options?.length || options.some(v => !v || v.length > max)))) {
      throw Error('Invalid field configuration')
    }
    names.add(name)
  }
  for (const origin of config.origins) {
    if (!/^https?:\/\//.test(origin) || new URL(origin).origin !== origin || origin.includes('*')) {
      throw Error('Expected exact embed origin')
    }
  }
  for (const colour of [config.colours.accent, config.colours.paper]) {
    if (!/^#[a-f0-9]{6}$/i.test(colour)) throw Error('Invalid colour')
  }
  if (/[\r\n]/.test(config.name)) throw Error('Invalid business name')
}

function issue(field, value) {
  if (!value) return field.required ? 'This field is required.' : ''
  if (value.length > field.max) return 'Use at most ' + field.max + ' characters.'
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(value) ||
      (field.type !== 'textarea' && /[\n\t]/.test(value))) return 'Remove control characters.'
  switch (field.type) {
    case 'select':
      if (!field.options.includes(value)) return 'Choose a listed option.'
      break
    case 'email': {
      const [local, domain, extra] = value.split('@')
      if (extra !== undefined || !domain?.includes('.') || local.length > 64 ||
          !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/i.test(local) || /^\.|\.\.|\.$/.test(local) ||
          domain.split('.').some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))) {
        return 'Enter an email address like name@example.com.'
      }
      break
    }
    case 'date':
      if (!/^(?!0000)\d{4}-\d\d-\d\d$/.test(value) ||
          new Date(value).toJSON()?.slice(0, 10) !== value) return 'Enter a valid date.'
      break
    case 'phone':
      if (!/^\+?[0-9 ().-]+$/.test(value) || !/^\d{7,15}$/.test(value.replace(/\D/g, ''))) {
        return 'Enter a phone number with 7 to 15 digits.'
      }
  }
}

export function validate(fields, data) {
  const values = { consent: data.get('consent') === 'yes' ? 'yes' : '' }
  const errors = {}
  if (!values.consent) errors.consent = 'Please confirm your consent.'
  for (const field of fields) {
    const value = (data.get(field.name) ?? '').replace(/\r\n?/g, '\n').trim()
    values[field.name] = value
    const error = issue(field, value)
    if (error) errors[field.name] = error
  }
  return { values, errors }
}
