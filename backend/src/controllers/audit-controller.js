import { withReadOnlyRepeatableRead } from '../db/transaction.js'
import { verifyAuditChain } from '../services/audit-service.js'

const publicMetadataKeys = new Set([
  'contentType',
  'fileSizeBytes',
  'operation',
  'permission',
  'previousPermission',
  'reason',
  'requestedAction',
  'scope',
])

function toPublicMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {}
  }

  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([key, value]) => (
        publicMetadataKeys.has(key)
        && (typeof value === 'string' || typeof value === 'number')
      )),
  )
}

const visibleAuditRows = `
  FROM audit_events a
  LEFT JOIN documents d
    ON d.id = COALESCE(
      a.document_id,
      CASE WHEN a.target_type = 'DOCUMENT' THEN a.target_id END
    )
  LEFT JOIN document_shares s
    ON s.id = COALESCE(
      a.share_id,
      CASE WHEN a.target_type = 'SHARE' THEN a.target_id END
    )
  LEFT JOIN documents share_document ON share_document.id = s.document_id
  LEFT JOIN users actor ON actor.id = a.actor_id
  WHERE (
    $2::boolean
    OR a.actor_id = $1
    OR (a.target_type = 'USER' AND a.target_id = $1)
    OR d.owner_id = $1
    OR share_document.owner_id = $1
  )
`

export async function listAuditEvents(request, response) {
  const { page, limit, documentId, action } = request.validated.query
  const parameters = [request.user.id, request.user.role === 'ADMIN']
  const conditions = []

  if (documentId) {
    parameters.push(documentId)
    conditions.push(
      `COALESCE(a.document_id, d.id, share_document.id) = $${parameters.length}::uuid`,
    )
  }
  if (action) {
    parameters.push(action)
    conditions.push(`a.action = $${parameters.length}`)
  }

  const filter = conditions.length > 0
    ? `AND ${conditions.join(' AND ')}`
    : ''
  const offset = (page - 1) * limit

  const result = await withReadOnlyRepeatableRead(async (client) => {
    const countResult = await client.query(
      `SELECT count(*)::text AS total
      ${visibleAuditRows}
      ${filter}`,
      parameters,
    )
    const pageParameters = [...parameters, limit, offset]
    const recordsResult = await client.query(
      `SELECT a.event_sequence::text AS sequence, a.event_id,
        a.action, a.actor_id, actor.full_name AS actor_name,
        COALESCE(a.document_id, d.id, share_document.id) AS document_id,
        COALESCE(d.original_filename, share_document.original_filename)
          AS document_name,
        d.owner_id AS document_owner_id,
        share_document.owner_id AS share_document_owner_id,
        COALESCE(a.share_id, s.id) AS share_id,
        a.occurred_at, a.metadata
      ${visibleAuditRows}
      ${filter}
      ORDER BY a.occurred_at ASC, a.event_sequence ASC
      LIMIT $${parameters.length + 1}
      OFFSET $${parameters.length + 2}`,
      pageParameters,
    )

    return {
      total: Number(countResult.rows[0].total),
      rows: recordsResult.rows,
    }
  })

  response.status(200).json({
    events: result.rows.map((row) => ({
      sequence: row.sequence,
      eventId: row.event_id,
      actor: row.actor_name ?? 'Unknown actor',
      action: row.action,
      documentId: row.document_id,
      documentName: request.user.role === 'ADMIN'
        || row.document_owner_id === request.user.id
        || row.share_document_owner_id === request.user.id
        ? row.document_name
        : null,
      shareId: row.share_id,
      occurredAt: row.occurred_at,
      details: toPublicMetadata(row.metadata),
    })),
    pagination: {
      page,
      limit,
      total: result.total,
      totalPages: Math.ceil(result.total / limit),
    },
  })
}

export async function verifyAuditIntegrity(_request, response) {
  const verification = await verifyAuditChain()
  response.status(200).json({
    verification: {
      ...verification,
      verifiedAt: new Date().toISOString(),
    },
  })
}
