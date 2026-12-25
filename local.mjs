import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { sqlite } from './storage.mjs'

export function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  return { ...sqlite(db), close: () => db.close() }
}

export function outbox(directory) {
  return async message => {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeFile(directory + '/' + crypto.randomUUID() + '.json',
      JSON.stringify(message, null, 2), { flag: 'wx', mode: 0o600 })
  }
}
