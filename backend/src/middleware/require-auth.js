import { pool } from '../db/pool.js'
import { HttpError } from './error-handler.js'
import { recordAuditEvent } from '../services/audit-service.js'

async function rejectAuthentication(request, next) {
  const error = new HttpError(
    401,
    'AUTHENTICATION_REQUIRED',
    'Please sign in to continue.',
  )
  const attempt = request.auditAuthenticationFailure

  if (!attempt) {
    next(error)
    return
  }

  try {
    await recordAuditEvent({
      actorId: null,
      action: attempt.action,
      targetType: attempt.targetType,
      targetId: attempt.targetId,
      documentId: null,
      ipAddress: request.ip,
      metadata: { ...attempt.metadata, reason: 'unauthenticated' },
    })
  } catch (auditError) {
    next(auditError)
    return
  }

  next(error)
}

export async function requireAuth(request, _response, next) {
  if (!request.session?.userId) {
    await rejectAuthentication(request, next)
    return
  }

  const result = await pool.query(
    `SELECT id, full_name, email, role, status, created_at
    FROM users
    WHERE id = $1`,
    [request.session.userId],
  )
  const user = result.rows[0]

  if (!user || user.status !== 'ACTIVE') {
    await rejectAuthentication(request, next)
    return
  }

  request.user = user
  next()
}
