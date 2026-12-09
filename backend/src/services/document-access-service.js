import { pool } from '../db/pool.js'
import { HttpError } from '../middleware/error-handler.js'
import { recordAuditEvent } from './audit-service.js'

const documentIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function requireUuid(
  value,
  code = 'DOCUMENT_NOT_FOUND',
  message = 'The document was not found.',
) {
  if (!documentIdPattern.test(value)) {
    throw new HttpError(404, code, message)
  }
}

async function recordDeniedDocumentAccess({
  userId,
  documentId = null,
  shareId = null,
  targetId = null,
  action,
  reason,
  ipAddress,
}) {
  await recordAuditEvent({
    actorId: userId,
    action: 'DOCUMENT_ACCESS_DENIED',
    targetType: 'DOCUMENT',
    targetId,
    documentId,
    shareId,
    ipAddress,
    metadata: { reason, requestedAction: action },
  })
}

export async function getAuthorizedDocument(
  documentId,
  userId,
  action,
  { ipAddress } = {},
) {
  if (!userId) {
    throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Please sign in to access this document.')
  }

  if (!['VIEW', 'DOWNLOAD'].includes(action)) {
    throw new HttpError(400, 'INVALID_DOCUMENT_ACTION', 'The requested document action is invalid.')
  }
  if (!documentIdPattern.test(documentId)) {
    await recordDeniedDocumentAccess({
      userId,
      action,
      reason: 'invalid_identifier',
      ipAddress,
    })
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
  }

  const result = await pool.query(
    `SELECT d.id, d.owner_id, d.original_filename, d.storage_key, d.content_type,
      d.file_size_bytes, d.uploaded_at, d.created_at, d.updated_at,
      (d.owner_id = $2) AS is_owner, s.id AS share_id, s.permission
    FROM documents d
    LEFT JOIN document_shares s
      ON s.document_id = d.id
      AND s.user_id = $2
      AND s.revoked_at IS NULL
    WHERE d.id = $1 AND d.status = 'AVAILABLE'`,
    [documentId, userId],
  )
  const document = result.rows[0]

  if (!document) {
    await recordDeniedDocumentAccess({
      userId,
      targetId: documentId,
      action,
      reason: 'not_found_or_unavailable',
      ipAddress,
    })
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
  }

  if (document.is_owner) {
    return document
  }

  if (!['VIEW', 'DOWNLOAD'].includes(document.permission)) {
    await recordDeniedDocumentAccess({
      userId,
      documentId: document.id,
      shareId: document.share_id,
      targetId: document.id,
      action,
      reason: 'no_active_share',
      ipAddress,
    })
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
  }

  if (action === 'DOWNLOAD' && document.permission !== 'DOWNLOAD') {
    await recordDeniedDocumentAccess({
      userId,
      documentId: document.id,
      shareId: document.share_id,
      targetId: document.id,
      action,
      reason: 'insufficient_permission',
      ipAddress,
    })
    throw new HttpError(403, 'DOCUMENT_FORBIDDEN', 'You do not have permission to download this document.')
  }

  return document
}

export async function requireDocumentOwner(documentId, ownerId, database = pool, lock = false) {
  requireUuid(documentId)
  const lockClause = lock ? ' FOR UPDATE' : ''
  const result = await database.query(
    `SELECT id, owner_id, storage_key
    FROM documents
    WHERE id = $1 AND owner_id = $2 AND status = 'AVAILABLE'${lockClause}`,
    [documentId, ownerId],
  )

  if (result.rowCount !== 1) {
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
  }

  return result.rows[0]
}

export async function requireOwnedShare(
  shareId,
  ownerId,
  database = pool,
  lock = false,
) {
  requireUuid(
    shareId,
    'SHARE_NOT_FOUND',
    'The sharing record was not found.',
  )
  const lockClause = lock ? ' FOR UPDATE OF s' : ''
  const result = await database.query(
    `SELECT s.id, s.document_id, s.owner_id, s.user_id, s.permission,
      s.created_at, s.updated_at, s.revoked_at,
      u.email AS recipient_email, u.full_name AS recipient_name
    FROM document_shares s
    JOIN documents d ON d.id = s.document_id
    JOIN users u ON u.id = s.user_id
    WHERE s.id = $1 AND s.owner_id = $2 AND d.owner_id = $2
      AND s.revoked_at IS NULL AND d.status = 'AVAILABLE'${lockClause}`,
    [shareId, ownerId],
  )

  if (result.rowCount !== 1) {
    throw new HttpError(404, 'SHARE_NOT_FOUND', 'The sharing record was not found.')
  }

  return result.rows[0]
}
