function storage(query) {
  return {
    async allow(bucket, now, maximum) {
      await query('run', 'DELETE FROM limits WHERE expires <= ?', now)
      const row = await query('first', `
        INSERT INTO limits VALUES (?, ?, 1)
        ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1
        RETURNING hits`, bucket, now + 600000)
      return row.hits <= maximum
    },
    async save(created, values) {
      const row = await query('first',
        'INSERT INTO submissions(created, payload) VALUES (?, ?) RETURNING id',
        created, JSON.stringify(values))
      return row.id
    },
    markSent(id) {
      return query('run', 'UPDATE submissions SET sent = 1 WHERE id = ?', id)
    },
    async list(before = Number.MAX_SAFE_INTEGER) {
      const rows = await query('all',
        'SELECT * FROM submissions WHERE id < ? ORDER BY id DESC LIMIT 50', before)
      return rows.map(({ payload, ...row }) => ({ ...row, values: JSON.parse(payload) }))
    },
  }
}

export function d1(db) {
  return storage(async (method, sql, ...args) => {
    const result = await db.prepare(sql).bind(...args)[method]()
    return method === 'all' ? result.results : result
  })
}

export function sqlite(db) {
  return storage((method, sql, ...args) =>
    db.prepare(sql)[method === 'first' ? 'get' : method](...args))
}
