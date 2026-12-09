import { unlink } from 'node:fs/promises'
import { appendAuditEvent, recordAuditEvent } from '../services/audit-service.js'
import { withTransaction } from '../db/transaction.js'
import { pool } from '../db/pool.js'
import {
  getAuthorizedDocument,
  requireDocumentOwner,
} from '../services/document-access-service.js'
import { inspectUploadedDocument } from '../services/document-format.js'
import {
  openPrivateDocument,
  removePrivateDocument,
} from '../services/private-storage-service.js'
import { logSafeError } from '../utils/safe-error-log.js'
import { HttpError } from '../middleware/error-handler.js'

const safeContentTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
])

function toPublicDocument(row) {
  return {
    id: row.id,
    name: row.original_filename,
    mimeType: row.content_type,
    sizeBytes: Number(row.file_size_bytes),
    uploadedAt: row.uploaded_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    owner: row.owner_full_name
      ? { fullName: row.owner_full_name }
      : { fullName: row.full_name },
  }
}

async function removeStoredFile(filePath) {
  try {
    await unlink(filePath)
  } catch (error) {
    if (error.code !== 'ENOENT') {
      logSafeError('Failed to remove a document after upload failure', error)
    }
  }
}

export async function uploadDocument(request, response) {
  if (!request.file) {
    response.status(400).json({
      error: {
        code: 'DOCUMENT_REQUIRED',
        message: 'Choose a document to upload.',
      },
    })
    return
  }

  try {
    const metadata = await inspectUploadedDocument(request.file)
    const inserted = await withTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO documents (
          owner_id, original_filename, storage_key, content_type,
          file_size_bytes, checksum_sha256, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'AVAILABLE')
        RETURNING id, original_filename, content_type, file_size_bytes,
          uploaded_at, created_at, updated_at`,
        [
          request.user.id,
          metadata.originalFilename,
          request.file.filename,
          metadata.mimeType,
          metadata.sizeBytes,
          metadata.checksumSha256,
        ],
      )

      const document = result.rows[0]
      await appendAuditEvent(client, {
        actorId: request.user.id,
        documentId: document.id,
        shareId: document.share_id ?? null,
        ipAddress: request.ip,
        action: 'DOCUMENT_UPLOAD',
        targetType: 'DOCUMENT',
        targetId: document.id,
        metadata: {
          contentType: metadata.mimeType,
          fileSizeBytes: metadata.sizeBytes,
        },
      })

      return document
    })

    response.status(201).json({
      document: toPublicDocument({
        ...inserted,
        full_name: request.user.full_name,
      }),
    })
  } catch (error) {
    await removeStoredFile(request.file.path)
    throw error
  }
}

export async function listMyDocuments(request, response) {
  const result = await pool.query(
    `SELECT d.id, d.original_filename, d.content_type, d.file_size_bytes,
      d.uploaded_at, d.created_at, d.updated_at, u.full_name AS owner_full_name
    FROM documents d
    JOIN users u ON u.id = d.owner_id
    WHERE d.owner_id = $1 AND d.status = 'AVAILABLE'
    ORDER BY d.uploaded_at DESC, d.id`,
    [request.user.id],
  )

  response.status(200).json({
    documents: result.rows.map(toPublicDocument),
  })
}

export async function deleteDocument(request, response) {
  const { documentId } = request.validated.params

  let document
  try {
    document = await withTransaction(async (client) => {
      const ownedDocument = await requireDocumentOwner(
        documentId,
        request.user.id,
        client,
        true,
      )
      const activeShares = await client.query(
        `UPDATE document_shares
        SET revoked_at = now(), revoked_by = $1, updated_at = now()
        WHERE document_id = $2 AND owner_id = $1 AND revoked_at IS NULL
        RETURNING id, user_id`,
        [request.user.id, documentId],
      )
      await client.query(
        `UPDATE documents
        SET status = 'DELETED', updated_at = now()
        WHERE id = $1 AND owner_id = $2 AND status = 'AVAILABLE'`,
        [documentId, request.user.id],
      )

      for (const share of activeShares.rows) {
        await appendAuditEvent(client, {
          actorId: request.user.id,
          documentId,
          shareId: share.id,
          ipAddress: request.ip,
          action: 'DOCUMENT_ACCESS_REVOKED',
          targetType: 'DOCUMENT',
          targetId: documentId,
          metadata: {
            reason: 'document_deleted',
            shareId: share.id,
            recipientUserId: share.user_id,
          },
        })
      }

      await appendAuditEvent(client, {
        actorId: request.user.id,
        documentId,
        ipAddress: request.ip,
        action: 'DOCUMENT_DELETED',
        targetType: 'DOCUMENT',
        targetId: documentId,
        metadata: {},
      })

      return ownedDocument
    })
  } catch (error) {
    if (error instanceof HttpError && error.code === 'DOCUMENT_NOT_FOUND') {
      await recordAuditEvent({
        actorId: request.user.id,
        action: 'SHARE_MANAGEMENT_DENIED',
        targetType: 'DOCUMENT',
        targetId: documentId,
        ipAddress: request.ip,
        metadata: {
          operation: 'delete_document',
          reason: 'not_owner_or_not_available',
        },
      })
    }
    throw error
  }

  try {
    await removePrivateDocument(document.storage_key)
  } catch (error) {
    logSafeError('Failed to remove a deleted document from private storage', error)
    throw new HttpError(
      500,
      'DOCUMENT_STORAGE_CLEANUP_FAILED',
      'The document is no longer available, but its private file could not be removed. Contact support.',
    )
  }

  response.status(200).json({ message: 'Document was deleted.' })
}

function contentDisposition(disposition, originalFilename) {
  const filename = String(originalFilename)
    .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .trim()
    .slice(0, 255) || 'document'
  const fallback = filename
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;]/g, '_')
  const encoded = encodeURIComponent(filename)
    .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)

  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`
}

async function streamAuthorizedDocument(request, response, next, action) {
  const document = await getAuthorizedDocument(
    request.params.documentId,
    request.user.id,
    action,
    { ipAddress: request.ip },
  )
  const opened = await openPrivateDocument(
    document.storage_key,
    Number(document.file_size_bytes),
  )
  const contentType = safeContentTypes.has(document.content_type)
    ? document.content_type
    : 'application/octet-stream'

  try {
    await recordAuditEvent({
      actorId: request.user.id,
      documentId: document.id,
      shareId: document.share_id ?? null,
      ipAddress: request.ip,
      action: action === 'VIEW' ? 'DOCUMENT_VIEW' : 'DOCUMENT_DOWNLOAD',
      targetType: 'DOCUMENT',
      targetId: document.id,
      metadata: {
        contentType,
        fileSizeBytes: opened.size,
      },
    })
  } catch (error) {
    opened.stream.destroy()
    throw error
  }

  response.status(200).set({
    'Content-Type': contentType,
    'Content-Disposition': contentDisposition(
      action === 'VIEW' ? 'inline' : 'attachment',
      document.original_filename,
    ),
    'Content-Length': String(opened.size),
    'Cache-Control': 'private, no-store, max-age=0',
    Pragma: 'no-cache',
    Expires: '0',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Referrer-Policy': 'no-referrer',
    'Accept-Ranges': 'none',
  })

  opened.stream.once('error', (error) => {
    if (response.headersSent) {
      logSafeError('Private document streaming failed', error)
      response.destroy()
      return
    }

    next(error)
  })
  response.once('close', () => {
    if (!opened.stream.destroyed) {
      opened.stream.destroy()
    }
  })
  opened.stream.pipe(response)
}

export async function viewDocument(request, response, next) {
  await streamAuthorizedDocument(request, response, next, 'VIEW')
}

export async function downloadDocument(request, response, next) {
  await streamAuthorizedDocument(request, response, next, 'DOWNLOAD')
}
