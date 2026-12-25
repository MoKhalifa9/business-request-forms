import stationery from './businesses/stationery.mjs'
import appraisal from './businesses/appraisal.mjs'

export function settings(env) {
  const config = { stationery, appraisal }[env.BUSINESS]
  return { config, adminPassword: env.ADMIN_PASSWORD, secret: env.SIGNING_SECRET }
}
