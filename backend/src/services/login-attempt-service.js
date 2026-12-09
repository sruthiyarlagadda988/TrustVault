import { withTransaction } from '../db/transaction.js'
import { appendAuditEvent } from './audit-service.js'
import { authFingerprint } from '../utils/auth-fingerprint.js'

const windowMilliseconds = 15 * 60 * 1000
const accountAttemptLimit = 5
const ipAttemptLimit = 50
const cleanupIntervalMilliseconds = 60 * 60 * 1000
let lastCleanupAt = 0

async function incrementCounter(client, scope, fingerprint) {
  const result = await client.query(
    `INSERT INTO login_rate_limits (
      scope, fingerprint, window_started_at, attempt_count
    )
    VALUES ($1, $2, now(), 1)
    ON CONFLICT (scope, fingerprint) DO UPDATE
    SET window_started_at = CASE
          WHEN login_rate_limits.window_started_at <= now() - interval '15 minutes'
            THEN now()
          ELSE login_rate_limits.window_started_at
        END,
        attempt_count = CASE
          WHEN login_rate_limits.window_started_at <= now() - interval '15 minutes'
            THEN 1
          ELSE login_rate_limits.attempt_count + 1
        END
    RETURNING attempt_count, window_started_at`,
    [scope, fingerprint],
  )

  return result.rows[0]
}

export async function consumeLoginAttempt({ ipAddress, email }) {
  const shouldClean = Date.now() - lastCleanupAt >= cleanupIntervalMilliseconds
  const ipFingerprint = authFingerprint('ip', ipAddress)
  const accountFingerprint = authFingerprint('account', `${ipAddress}:${email}`)

  const result = await withTransaction(async (client) => {
    const ipCounter = await incrementCounter(client, 'ip', ipFingerprint)
    const accountCounter = await incrementCounter(client, 'account', accountFingerprint)

    if (shouldClean) {
      await client.query(
        `DELETE FROM login_rate_limits
        WHERE window_started_at < now() - interval '24 hours'`,
      )
    }

    const limitedByAccount = accountCounter.attempt_count > accountAttemptLimit
    const limitedByIp = ipCounter.attempt_count > ipAttemptLimit
    const limited = limitedByAccount || limitedByIp

    if (limited) {
      const blockedCounters = []
      if (limitedByAccount) {
        blockedCounters.push(accountCounter)
      }
      if (limitedByIp) {
        blockedCounters.push(ipCounter)
      }

      await appendAuditEvent(client, {
        ipAddress,
        action: 'LOGIN_RATE_LIMITED',
        targetType: 'AUTHENTICATION',
        metadata: {
          scope: limitedByAccount && limitedByIp
            ? 'account_and_ip'
            : (limitedByAccount ? 'account' : 'ip'),
          fingerprint: limitedByAccount ? accountFingerprint : ipFingerprint,
        },
      })

      return {
        limited: true,
        retryAfter: Math.max(
          1,
          ...blockedCounters.map((counter) => Math.ceil(
            (new Date(counter.window_started_at).getTime() + windowMilliseconds - Date.now()) / 1000,
          )),
        ),
      }
    }

    return { limited: false }
  })

  if (shouldClean) {
    lastCleanupAt = Date.now()
  }

  return result
}
