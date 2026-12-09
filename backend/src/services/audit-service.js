import { createHash, randomUUID } from 'node:crypto'
import {
  withReadOnlyRepeatableRead,
  withTransaction,
} from '../db/transaction.js'

const auditActions = new Set([
  'USER_REGISTERED',
  'REGISTRATION_FAILED',
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGIN_RATE_LIMITED',
  'LOGOUT_SUCCESS',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_DELETED',
  'DOCUMENT_VIEW',
  'DOCUMENT_DOWNLOAD',
  'DOCUMENT_SHARE_CREATED',
  'DOCUMENT_PERMISSION_UPDATED',
  'DOCUMENT_ACCESS_REVOKED',
  'DOCUMENT_ACCESS_DENIED',
  'SHARE_MANAGEMENT_DENIED',
])

const auditTargetTypes = new Set([
  'AUTHENTICATION',
  'USER',
  'DOCUMENT',
  'SHARE',
])

const safeMetadataKeys = new Set([
  'contentType',
  'emailFingerprint',
  'fileSizeBytes',
  'fingerprint',
  'operation',
  'permission',
  'previousPermission',
  'reason',
  'recipientUserId',
  'requestedAction',
  'scope',
  'shareId',
])

const sensitiveMetadataKey = /password|secret|token|cookie|authorization|session|document.?content|document.?body|file.?content|file.?body|request.?body/i
const maximumMetadataBytes = 8192

function sortKeys(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeys)
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    )
  }

  return value
}

function validateMetadataValue(value, path = 'metadata') {
  if (
    value === null
    || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value))
  ) {
    return
  }

  if (typeof value === 'string') {
    if (value.length > 1024) {
      throw new Error(`Audit metadata value is too long at ${path}.`)
    }
    return
  }

  if (Array.isArray(value)) {
    if (value.length > 100) {
      throw new Error(`Audit metadata array is too large at ${path}.`)
    }
    value.forEach((item, index) => validateMetadataValue(item, `${path}.${index}`))
    return
  }

  if (!value || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`Audit metadata must contain only plain JSON values at ${path}.`)
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (sensitiveMetadataKey.test(key) || !safeMetadataKeys.has(key)) {
      throw new Error(`Sensitive fields are not allowed in audit metadata: ${key}.`)
    }
    validateMetadataValue(nestedValue, `${path}.${key}`)
  }
}

function canonicalMetadata(metadata) {
  const value = metadata ?? {}
  if (!value || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('Audit metadata must be a plain JSON object.')
  }

  validateMetadataValue(value)
  const canonical = sortKeys(value)
  if (Buffer.byteLength(JSON.stringify(canonical), 'utf8') > maximumMetadataBytes) {
    throw new Error('Audit metadata exceeds the maximum permitted size.')
  }
  return canonical
}

function calculateHash(value) {
  return createHash('sha256')
    .update(JSON.stringify(sortKeys(value)))
    .digest('hex')
}

function storedHash(value) {
  return typeof value === 'string' ? value.trimEnd() : null
}

function isoTimestamp(value) {
  const timestamp = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(timestamp.getTime())) {
    throw new Error('An audit record has an invalid timestamp.')
  }
  return timestamp.toISOString()
}

function hashLegacyRecord(row) {
  return calculateHash({
    eventId: row.event_id,
    occurredAt: isoTimestamp(row.occurred_at),
    actorId: row.actor_id ?? null,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id ?? null,
    metadata: row.metadata ?? {},
    previousHash: storedHash(row.previous_hash),
    keyVersion: 1,
  })
}

function hashCurrentRecord(row) {
  return calculateHash({
    sequence: String(row.event_sequence),
    eventId: row.event_id,
    occurredAt: isoTimestamp(row.occurred_at),
    actorId: row.actor_id ?? null,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id ?? null,
    documentId: row.document_id ?? null,
    shareId: row.share_id ?? null,
    ipAddress: row.ip_address ?? null,
    metadata: row.metadata ?? {},
    previousHash: storedHash(row.previous_hash),
    keyVersion: 2,
  })
}

function verificationFailure(reason, checkedCount, sequence = null) {
  return {
    valid: false,
    checkedCount,
    invalidSequence: sequence,
    reason,
  }
}

export async function appendAuditEvent(client, event) {
  if (!event || !auditActions.has(event.action)) {
    throw new Error('The audit action is missing or not recognized.')
  }
  if (!auditTargetTypes.has(event.targetType)) {
    throw new Error('The audit target type is missing or not recognized.')
  }

  const metadata = canonicalMetadata(event.metadata)
  const documentId = Object.hasOwn(event, 'documentId')
    ? event.documentId
    : (event.targetType === 'DOCUMENT' ? event.targetId : null)
  const shareId = event.shareId ?? null
  const canonicalFields = await client.query(
    `SELECT $1::uuid AS actor_id, $2::uuid AS target_id,
      $3::uuid AS document_id, $4::uuid AS share_id,
      $5::inet::text AS ip_address`,
    [
      event.actorId ?? null,
      event.targetId ?? null,
      documentId ?? null,
      shareId,
      event.ipAddress ?? null,
    ],
  )
  const canonical = canonicalFields.rows[0]
  const chainResult = await client.query(
    'SELECT latest_hash FROM audit_chain_state WHERE id = 1 FOR UPDATE',
  )

  if (chainResult.rowCount !== 1) {
    throw new Error('The audit chain state is missing.')
  }

  const sequenceResult = await client.query(
    `SELECT nextval(pg_get_serial_sequence(
      'audit_events', 'event_sequence'
    ))::text AS event_sequence`,
  )
  const sequence = sequenceResult.rows[0].event_sequence
  const eventId = randomUUID()
  const occurredAt = new Date().toISOString()
  const previousHash = storedHash(chainResult.rows[0].latest_hash)
  const keyVersion = 2
  const hashInput = {
    sequence,
    eventId,
    occurredAt,
    actorId: canonical.actor_id,
    action: event.action,
    targetType: event.targetType,
    targetId: canonical.target_id,
    documentId: canonical.document_id,
    shareId: canonical.share_id,
    ipAddress: canonical.ip_address,
    metadata,
    previousHash,
    keyVersion,
  }
  const eventHash = calculateHash(hashInput)

  await client.query(
    `INSERT INTO audit_events (
      event_sequence, event_id, occurred_at, actor_id, action, target_type,
      target_id, metadata, previous_hash, event_hash, key_version,
      document_id, share_id, ip_address
    )
    OVERRIDING SYSTEM VALUE
    VALUES ($1::bigint, $2, $3, $4, $5, $6, $7, $8::jsonb,
      $9, $10, $11, $12, $13, $14::inet)`,
    [
      sequence,
      eventId,
      occurredAt,
      canonical.actor_id,
      event.action,
      event.targetType,
      canonical.target_id,
      JSON.stringify(metadata),
      previousHash,
      eventHash,
      keyVersion,
      canonical.document_id,
      canonical.share_id,
      canonical.ip_address,
    ],
  )

  const updated = await client.query(
    `UPDATE audit_chain_state
    SET latest_sequence = $1, latest_hash = $2, updated_at = now()
    WHERE id = 1`,
    [sequence, eventHash],
  )
  if (updated.rowCount !== 1) {
    throw new Error('The audit chain state could not be updated.')
  }

  return { eventId, eventHash, eventSequence: sequence }
}

export function recordAuditEvent(event) {
  return withTransaction((client) => appendAuditEvent(client, event))
}

export function verifyAuditChain() {
  return withReadOnlyRepeatableRead(async (client) => {
    const recordsResult = await client.query(
      `SELECT event_sequence::text AS event_sequence, event_id,
        occurred_at, actor_id, action, target_type, target_id,
        document_id, share_id, ip_address::text AS ip_address,
        metadata, previous_hash, event_hash, key_version
      FROM audit_events
      ORDER BY audit_events.event_sequence ASC`,
    )
    const stateResult = await client.query(
      `SELECT latest_sequence::text AS latest_sequence, latest_hash
      FROM audit_chain_state
      WHERE id = 1`,
    )

    if (stateResult.rowCount !== 1) {
      return verificationFailure('CHAIN_STATE_MISSING', 0)
    }

    let expectedPreviousHash = null
    for (let index = 0; index < recordsResult.rows.length; index += 1) {
      const row = recordsResult.rows[index]
      const sequence = String(row.event_sequence)
      const previousHash = storedHash(row.previous_hash)

      if (previousHash !== expectedPreviousHash) {
        return verificationFailure('PREVIOUS_HASH_MISMATCH', index, sequence)
      }

      let calculatedHash
      if (row.key_version === 1) {
        calculatedHash = hashLegacyRecord(row)
      } else if (row.key_version === 2) {
        calculatedHash = hashCurrentRecord(row)
      } else {
        return verificationFailure('UNSUPPORTED_HASH_VERSION', index, sequence)
      }

      if (calculatedHash !== storedHash(row.event_hash)) {
        return verificationFailure('EVENT_HASH_MISMATCH', index, sequence)
      }

      expectedPreviousHash = storedHash(row.event_hash)
    }

    const state = stateResult.rows[0]
    const lastRecord = recordsResult.rows[recordsResult.rows.length - 1]
    const latestSequence = lastRecord ? String(lastRecord.event_sequence) : null
    if (
      (state.latest_sequence ?? null) !== latestSequence
      || storedHash(state.latest_hash) !== expectedPreviousHash
    ) {
      return verificationFailure(
        'CHAIN_STATE_MISMATCH',
        recordsResult.rows.length,
        latestSequence,
      )
    }

    return {
      valid: true,
      checkedCount: recordsResult.rows.length,
      latestSequence,
      reason: null,
    }
  })
}
