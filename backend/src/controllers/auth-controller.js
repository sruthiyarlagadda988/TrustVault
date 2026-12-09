import { randomBytes } from 'node:crypto'
import { config } from '../config.js'
import { pool } from '../db/pool.js'
import { withTransaction } from '../db/transaction.js'
import { authFingerprint } from '../utils/auth-fingerprint.js'
import { saveSession, regenerateSession } from '../utils/session.js'
import { appendAuditEvent, recordAuditEvent } from '../services/audit-service.js'
import { consumeLoginAttempt } from '../services/login-attempt-service.js'
import { hashPassword, verifyPassword } from '../services/password-service.js'
import { logSafeError } from '../utils/safe-error-log.js'

function toPublicUser(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  }
}

function destroySession(request) {
  return new Promise((resolve, reject) => {
    if (!request.session) {
      resolve()
      return
    }

    request.session.destroy((error) => {
      if (error) {
        reject(error)
        return
      }

      resolve()
    })
  })
}

function clearSessionCookie(response) {
  response.clearCookie(config.sessionCookieName, {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
  })
}

export async function createCsrfToken(request, response) {
  if (!request.session.csrfToken) {
    request.session.csrfToken = randomBytes(32).toString('base64url')
  }

  await saveSession(request)
  response.status(200).json({ csrfToken: request.session.csrfToken })
}

export async function register(request, response) {
  const { fullName, email, password } = request.validated.body
  const passwordHash = await hashPassword(password)
  const emailFingerprint = authFingerprint('email', email)

  const result = await withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users (full_name, email, password_hash)
      VALUES ($1, $2, $3)
      ON CONFLICT (email) DO NOTHING
      RETURNING id, full_name, email, role, created_at`,
      [fullName, email, passwordHash],
    )

    if (inserted.rowCount === 0) {
      await appendAuditEvent(client, {
        ipAddress: request.ip,
        action: 'REGISTRATION_FAILED',
        targetType: 'AUTHENTICATION',
        metadata: { reason: 'duplicate_email', emailFingerprint },
      })
      return { duplicate: true }
    }

    const user = inserted.rows[0]
    await appendAuditEvent(client, {
      actorId: user.id,
      ipAddress: request.ip,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: user.id,
      metadata: { emailFingerprint },
    })

    return { duplicate: false, user }
  })

  if (result.duplicate) {
    response.status(409).json({
      error: {
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email address already exists.',
      },
    })
    return
  }

  response.status(201).json({ user: toPublicUser(result.user) })
}

export async function loginAttemptLimit(request, response, next) {
  const { email } = request.validated.body
  const result = await consumeLoginAttempt({
    ipAddress: request.ip,
    email,
  })

  if (!result.limited) {
    next()
    return
  }

  response.set('Retry-After', String(result.retryAfter))
  response.status(429).json({
    error: {
      code: 'LOGIN_RATE_LIMITED',
      message: 'Too many sign-in attempts. Try again later.',
    },
  })
}

export async function login(request, response) {
  const { email, password } = request.validated.body
  const result = await pool.query(
    `SELECT id, full_name, email, password_hash, role, status, created_at
    FROM users
    WHERE email = $1`,
    [email],
  )
  const user = result.rows[0]
  let validPassword = false
  if (user) {
    validPassword = await verifyPassword(user.password_hash, password)
  } else {
    await hashPassword(password)
  }

  if (!validPassword || user.status !== 'ACTIVE') {
    await recordAuditEvent({
      actorId: user?.id ?? null,
      ipAddress: request.ip,
      action: 'LOGIN_FAILURE',
      targetType: 'AUTHENTICATION',
      targetId: user?.id ?? null,
      metadata: {
        reason: 'invalid_credentials',
        emailFingerprint: authFingerprint('email', email),
      },
    })
    response.status(401).json({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect.',
      },
    })
    return
  }

  await regenerateSession(request)
  request.session.userId = user.id
  request.session.csrfToken = randomBytes(32).toString('base64url')
  try {
    await saveSession(request)
    await recordAuditEvent({
      actorId: user.id,
      ipAddress: request.ip,
      action: 'LOGIN_SUCCESS',
      targetType: 'USER',
      targetId: user.id,
    })
  } catch (error) {
    let cleanupError
    try {
      await destroySession(request)
    } catch (caughtCleanupError) {
      cleanupError = caughtCleanupError
    }
    clearSessionCookie(response)

    if (cleanupError) {
      logSafeError('Failed to remove a session after login failed', cleanupError)
      throw new AggregateError(
        [error, cleanupError],
        'Login failed and the new session could not be removed.',
      )
    }

    throw error
  }

  response.status(200).json({
    user: toPublicUser(user),
    csrfToken: request.session.csrfToken,
  })
}

export async function getCurrentUser(request, response) {
  if (!request.session.csrfToken) {
    request.session.csrfToken = randomBytes(32).toString('base64url')
    await saveSession(request)
  }

  response.status(200).json({
    user: toPublicUser(request.user),
    csrfToken: request.session.csrfToken,
  })
}

export async function logout(request, response) {
  await withTransaction(async (client) => {
    await client.query('DELETE FROM sessions WHERE sid = $1', [request.sessionID])
    await appendAuditEvent(client, {
      actorId: request.user.id,
      ipAddress: request.ip,
      action: 'LOGOUT_SUCCESS',
      targetType: 'USER',
      targetId: request.user.id,
    })
  })

  request.session = null
  clearSessionCookie(response)
  response.status(204).end()
}
