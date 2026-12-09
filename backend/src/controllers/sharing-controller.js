import { appendAuditEvent, recordAuditEvent } from '../services/audit-service.js'
import { withTransaction } from '../db/transaction.js'
import { pool } from '../db/pool.js'
import {
  requireDocumentOwner,
  requireOwnedShare,
} from '../services/document-access-service.js'
import { HttpError } from '../middleware/error-handler.js'

async function recordDeniedManagement(request, targetType, targetId, operation) {
  await recordAuditEvent({
    actorId: request.user.id,
    action: 'SHARE_MANAGEMENT_DENIED',
    targetType,
    targetId,
    documentId: null,
    ipAddress: request.ip,
    metadata: {
      operation,
      reason: 'not_owner_or_not_active',
    },
  })
}

function toPublicShare(row) {
  return {
    id: row.id,
    documentId: row.document_id,
    recipient: {
      fullName: row.recipient_name,
      email: row.recipient_email,
    },
    permission: row.permission,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revokedAt: row.revoked_at,
  }
}

function toSharedDocument(row) {
  return {
    shareId: row.share_id,
    documentId: row.document_id,
    name: row.original_filename,
    mimeType: row.content_type,
    sizeBytes: Number(row.file_size_bytes),
    uploadedAt: row.uploaded_at,
    owner: { fullName: row.owner_name },
    permission: row.permission,
    sharedAt: row.shared_at,
  }
}

export async function createDocumentShare(request, response) {
  const { documentId } = request.validated.params
  const { recipientEmail, permission } = request.validated.body

  let share
  try {
    share = await withTransaction(async (client) => {
      await requireDocumentOwner(documentId, request.user.id, client, true)
      const recipientResult = await client.query(
        `SELECT id, email, full_name
        FROM users
        WHERE email = $1 AND status = 'ACTIVE'`,
        [recipientEmail],
      )
      const recipient = recipientResult.rows[0]

      if (!recipient) {
        throw new HttpError(404, 'RECIPIENT_NOT_FOUND', 'No active registered user has that email address.')
      }

      if (recipient.id === request.user.id) {
        throw new HttpError(400, 'SELF_SHARING_NOT_ALLOWED', 'Choose another registered user.')
      }

      const inserted = await client.query(
        `INSERT INTO document_shares (
          document_id, owner_id, user_id, permission, granted_by
        )
        VALUES ($1, $2, $3, $4, $2)
        ON CONFLICT (document_id, user_id) WHERE revoked_at IS NULL DO NOTHING
        RETURNING id, document_id, owner_id, user_id, permission,
          created_at, updated_at, revoked_at`,
        [documentId, request.user.id, recipient.id, permission],
      )

      if (inserted.rowCount !== 1) {
        throw new HttpError(
          409,
          'ACTIVE_SHARE_EXISTS',
          'This user already has active access. Update the existing permission instead.',
        )
      }

      const created = {
        ...inserted.rows[0],
        recipient_name: recipient.full_name,
        recipient_email: recipient.email,
      }
      await appendAuditEvent(client, {
        actorId: request.user.id,
        documentId,
        shareId: created.id,
        ipAddress: request.ip,
        action: 'DOCUMENT_SHARE_CREATED',
        targetType: 'DOCUMENT',
        targetId: documentId,
        metadata: {
          shareId: created.id,
          recipientUserId: recipient.id,
          permission,
        },
      })

      return created
    })
  } catch (error) {
    if (error instanceof HttpError && error.code === 'DOCUMENT_NOT_FOUND') {
      await recordDeniedManagement(request, 'DOCUMENT', documentId, 'create_share')
    }
    throw error
  }

  response.status(201).json({ share: toPublicShare(share) })
}

export async function listDocumentShares(request, response) {
  const { documentId } = request.validated.params
  try {
    await requireDocumentOwner(documentId, request.user.id)
  } catch (error) {
    if (error instanceof HttpError && error.code === 'DOCUMENT_NOT_FOUND') {
      await recordDeniedManagement(request, 'DOCUMENT', documentId, 'list_shares')
    }
    throw error
  }

  const result = await pool.query(
    `SELECT s.id, s.document_id, s.permission, s.created_at, s.updated_at,
      s.revoked_at, u.full_name AS recipient_name, u.email AS recipient_email
    FROM document_shares s
    JOIN users u ON u.id = s.user_id
    WHERE s.document_id = $1 AND s.owner_id = $2
    ORDER BY s.created_at DESC, s.id`,
    [documentId, request.user.id],
  )

  response.status(200).json({ shares: result.rows.map(toPublicShare) })
}

export async function listSharedWithMe(request, response) {
  const result = await pool.query(
    `SELECT s.id AS share_id, s.document_id, s.permission,
      s.created_at AS shared_at, d.original_filename, d.content_type,
      d.file_size_bytes, d.uploaded_at, u.full_name AS owner_name
    FROM document_shares s
    JOIN documents d ON d.id = s.document_id
    JOIN users u ON u.id = d.owner_id
    WHERE s.user_id = $1 AND s.revoked_at IS NULL
      AND d.status = 'AVAILABLE'
    ORDER BY s.created_at DESC, s.id`,
    [request.user.id],
  )

  response.status(200).json({
    documents: result.rows.map(toSharedDocument),
  })
}

export async function updateSharePermission(request, response) {
  const { shareId } = request.validated.params
  const { permission } = request.validated.body

  let share
  try {
    share = await withTransaction(async (client) => {
      const existing = await requireOwnedShare(shareId, request.user.id, client, true)
      if (existing.permission === permission) {
        throw new HttpError(
          409,
          'PERMISSION_UNCHANGED',
          'Choose a different permission to update this share.',
        )
      }

      const updated = await client.query(
        `UPDATE document_shares
        SET permission = $1, updated_at = now()
        WHERE id = $2 AND owner_id = $3 AND revoked_at IS NULL
        RETURNING id, document_id, owner_id, user_id, permission,
          created_at, updated_at, revoked_at`,
        [permission, shareId, request.user.id],
      )
      const changed = {
        ...updated.rows[0],
        recipient_name: existing.recipient_name,
        recipient_email: existing.recipient_email,
      }

      await appendAuditEvent(client, {
        actorId: request.user.id,
        documentId: existing.document_id,
        shareId,
        ipAddress: request.ip,
        action: 'DOCUMENT_PERMISSION_UPDATED',
        targetType: 'DOCUMENT',
        targetId: existing.document_id,
        metadata: {
          shareId,
          previousPermission: existing.permission,
          permission,
        },
      })

      return changed
    })
  } catch (error) {
    if (error instanceof HttpError && error.code === 'SHARE_NOT_FOUND') {
      await recordDeniedManagement(request, 'SHARE', shareId, 'update_permission')
    }
    throw error
  }

  response.status(200).json({ share: toPublicShare(share) })
}

export async function revokeDocumentShare(request, response) {
  const { shareId } = request.validated.params

  let share
  try {
    share = await withTransaction(async (client) => {
      const existing = await requireOwnedShare(shareId, request.user.id, client, true)
      const revoked = await client.query(
        `UPDATE document_shares
        SET revoked_at = now(), revoked_by = $1, updated_at = now()
        WHERE id = $2 AND owner_id = $1 AND revoked_at IS NULL
        RETURNING id, document_id, owner_id, user_id, permission,
          created_at, updated_at, revoked_at`,
        [request.user.id, shareId],
      )
      const changed = {
        ...revoked.rows[0],
        recipient_name: existing.recipient_name,
        recipient_email: existing.recipient_email,
      }

      await appendAuditEvent(client, {
        actorId: request.user.id,
        documentId: existing.document_id,
        shareId: existing.id,
        ipAddress: request.ip,
        action: 'DOCUMENT_ACCESS_REVOKED',
        targetType: 'DOCUMENT',
        targetId: existing.document_id,
        metadata: { shareId, recipientUserId: existing.user_id },
      })

      return changed
    })
  } catch (error) {
    if (error instanceof HttpError && error.code === 'SHARE_NOT_FOUND') {
      await recordDeniedManagement(request, 'SHARE', shareId, 'revoke_share')
    }
    throw error
  }

  response.status(200).json({
    message: 'Document access was revoked.',
    share: toPublicShare(share),
  })
}
