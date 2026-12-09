import { createHmac } from 'node:crypto'
import { config } from '../config.js'

export function authFingerprint(scope, value) {
  return createHmac('sha256', config.sessionSecret)
    .update(`${scope}:${value}`)
    .digest('hex')
}
