function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function page(config, title, content) {
  const { accent, paper } = config.colours
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · ${escape(config.name)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:${paper};color:#262724;font:1rem/1.55 system-ui;--ink:${accent}}
main{max-width:40rem;margin:4vw auto;padding:clamp(1rem,5vw,3rem);background:white;
border-top:6px solid var(--ink);box-shadow:0 1rem 3rem #38290610;overflow-wrap:anywhere}
header{letter-spacing:.13em;text-transform:uppercase;font-size:.85rem;font-weight:700}
h1,header,a{color:var(--ink)}
h1{font:normal clamp(2rem,6vw,3rem)/1.1 Georgia,serif;margin:.5em 0}
label,dt{display:block;margin-top:1.25rem;font-weight:600}
small{font-weight:400}
input,select,textarea,button{font:inherit;padding:.7em;border:1px solid #727570;border-radius:.3rem;
width:100%;background:white;color:inherit;margin-top:.35rem}
input[type=checkbox]{width:1.2rem;height:1.2rem;vertical-align:middle;accent-color:var(--ink)}
button{background:var(--ink);color:white;font-weight:bold;margin-top:1.6rem;cursor:pointer}
:focus-visible{outline:3px solid #2358b0;outline-offset:3px}
[aria-invalid],.error{border-color:#972121;color:#972121}
article{margin:2rem 0;border-top:1px solid #aaa}
dd{white-space:pre-wrap;margin:0}
</style>
<main><header><span aria-hidden="true">✳ &nbsp;</span>${escape(config.name)}</header>
${config.banner ? `<p><small>${escape(config.banner)}</small></p>` : ''}
<h1>${escape(title)}</h1>${content}</main></html>`
}

export function form(config, token, values = {}, errors = {}, notice = '') {
  function attributes(name) {
    return `id="${name}" name="${name}"` + (errors[name]
      ? ` aria-invalid="true" aria-describedby="${name}-error"` : '')
  }
  function error(name) {
    return errors[name] ? `<div class="error" id="${name}-error">${escape(errors[name])}</div>` : ''
  }
  const fields = config.fields.map(({ name, label, type, required, max, options }) => {
    const attrs = attributes(name) + (required ? ' required' : '')
    const value = escape(values[name] ?? '')
    let input
    if (type === 'select') {
      input = `<select ${attrs}><option value="">Choose an option</option>${options.map(option =>
        `<option value="${escape(option)}"${values[name] === option ? ' selected' : ''}>${escape(option)}</option>`
      ).join('')}</select>`
    } else if (type === 'textarea') {
      input = `<textarea ${attrs} maxlength="${max}" rows="5">${value}</textarea>`
    } else {
      input = `<input ${attrs} type="${type === 'phone' ? 'tel' : type}" maxlength="${max}" value="${value}">`
    }
    return `<label for="${name}">${escape(label)}${required ? '' : ' <small>(optional)</small>'}</label>${input}${error(name)}`
  })
  const invalid = Object.keys(errors).length > 0
  return page(config, config.title, `
    ${notice ? `<p role="alert" class="error">${escape(notice)}</p>` : ''}
    ${invalid ? '<p role="alert" class="error">Please check the highlighted fields.</p>' : ''}
    <form action="/" method="post">
    <input type="hidden" name="token" value="${token}">
    <label hidden style="display:none">Leave blank<input name="website" autocomplete="off" tabindex="-1"></label>
    ${fields.join('')}
    <label><input type="checkbox" ${attributes('consent')} value="yes" required ${values.consent === 'yes' ? 'checked' : ''}>
    ${escape(config.consent)}</label>${error('consent')}
    <button type="submit">Send request</button></form>`)
}

export function confirmation(config) {
  return page(config, 'Thank you', `<p>${escape(config.success)}</p>`)
}

function readableDate(created) {
  const date = new Date(created)
  return Number.isNaN(date.getTime()) ? created : date.toUTCString().replace('GMT', 'UTC')
}

function details(config, values) {
  const labels = new Map(config.fields.map(field => [field.name, field.label]))
  // Fields since removed from the config stay visible under their stored names.
  const removed = Object.keys(values).filter(name => name !== 'consent' && !labels.has(name))
  return [...labels.keys(), ...removed, 'consent'].filter(name => Object.hasOwn(values, name)).map(name => {
    const consent = name === 'consent'
    const label = consent ? config.consent : labels.get(name) ?? name
    const value = consent && values[name] === 'yes' ? 'Yes' : values[name]
    return `<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`
  }).join('')
}

export function admin(config, rows) {
  return page(config, 'Submissions', `<a href="/admin.csv">Download all as CSV</a>
    ${rows.map(row => `<article><h2>#${row.id} · ${row.sent ? 'Sent' : 'Unsent'}</h2>
      ${escape(readableDate(row.created))}<dl>${details(config, row.values)}</dl></article>`).join('') || '<p>No submissions.</p>'}
    ${rows.length === 50 ? `<a href="?before=${rows.at(-1).id}">Older submissions</a>` : ''}`)
}

function line(cells) {
  return cells.map(cell => {
    let value = String(cell ?? '')
    if (/^[\s\p{Cf}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(value)) value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }).join(',') + '\r\n'
}

export function csv(config, store) {
  const names = [...config.fields.map(field => field.name), 'consent']
  const encoder = new TextEncoder()
  let before
  return new ReadableStream({
    start(controller) {
      // The byte order mark tells Excel the file is UTF-8.
      controller.enqueue(encoder.encode('\uFEFF' + line(['id', 'created', 'status', ...names])))
    },
    async pull(controller) {
      const rows = await store.list(before)
      for (const row of rows) {
        controller.enqueue(encoder.encode(line([row.id, row.created, row.sent ? 'sent' : 'unsent',
          ...names.map(name => row.values[name])])))
        before = row.id
      }
      if (rows.length < 50) controller.close()
    },
  })
}
