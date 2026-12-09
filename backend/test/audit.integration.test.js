import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import request from 'supertest'
import { app } from '../src/app.js'
import { config } from '../src/config.js'
import { pool } from '../src/db/pool.js'
import { recordAuditEvent, verifyAuditChain } from '../src/services/audit-service.js'

const databaseDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip
const password = 'Correct horse battery staple 27!'
const validPdf = Buffer.from('%PDF-1.7\nTrustVault audit test\n')
const uploadedDocumentIds = []

function uniqueEmail() {
  return `trustvault-audit-${randomUUID()}@example.test`
}

async function createAuthenticatedUser(fullName) {
  const agent = request.agent(app)
  const csrfResponse = await agent.get('/api/auth/csrf').expect(200)
  const email = uniqueEmail()
  const registration = await agent
    .post('/api/auth/register')
    .set('X-CSRF-Token', csrfResponse.body.csrfToken)
    .send({ fullName, email, password, confirmPassword: password })
    .expect(201)
  const login = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfResponse.body.csrfToken)
    .send({ email, password })
    .expect(200)

  return {
    agent,
    email,
    user: registration.body.user,
    csrfToken: login.body.csrfToken,
  }
}

async function createUploadedDocument(user) {
  const response = await user.agent
    .post('/api/documents/upload')
    .set('X-CSRF-Token', user.csrfToken)
    .attach('document', validPdf, {
      filename: 'audit-record.pdf',
      contentType: 'application/pdf',
    })
    .expect(201)
  uploadedDocumentIds.push(response.body.document.id)
  return response.body.document
}

async function insertAuditFixture(user, suffix) {
  return recordAuditEvent({
    actorId: user.user.id,
    action: 'LOGIN_SUCCESS',
    targetType: 'USER',
    targetId: user.user.id,
    ipAddress: '127.0.0.1',
    metadata: { operation: `fixture-${suffix}` },
  })
}

async function disableAuditMutationTrigger() {
  await pool.query('ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only')
}

async function enableAuditMutationTrigger() {
  await pool.query('ALTER TABLE audit_events ENABLE TRIGGER audit_events_append_only')
}

async function restoreAuditRecord(row) {
  await pool.query(
    `INSERT INTO audit_events (
      event_sequence, event_id, occurred_at, actor_id, action, target_type,
      target_id, metadata, previous_hash, event_hash, key_version,
      document_id, share_id, ip_address
    )
    OVERRIDING SYSTEM VALUE
    VALUES ($1::bigint, $2, $3, $4, $5, $6, $7, $8::jsonb,
      $9, $10, $11, $12, $13, $14::inet)`,
    [
      row.event_sequence,
      row.event_id,
      row.occurred_at,
      row.actor_id,
      row.action,
      row.target_type,
      row.target_id,
      JSON.stringify(row.metadata),
      row.previous_hash,
      row.event_hash,
      row.key_version,
      row.document_id,
      row.share_id,
      row.ip_address,
    ],
  )
}

databaseDescribe('audit API and integrity with PostgreSQL', () => {
  let owner
  let otherUser
  let admin

  beforeAll(async () => {
    await pool.query(
      `SELECT event_sequence, event_id, document_id, share_id, ip_address,
        previous_hash, event_hash, key_version
      FROM audit_events LIMIT 0`,
    )
    owner = await createAuthenticatedUser('Audit Owner')
    otherUser = await createAuthenticatedUser('Unrelated Auditor')
    admin = await createAuthenticatedUser('Audit Administrator')
    await pool.query('UPDATE users SET role = $1 WHERE id = $2', [
      'ADMIN',
      admin.user.id,
    ])
    admin.user.role = 'ADMIN'
  })

  afterAll(async () => {
    try {
      if (uploadedDocumentIds.length > 0) {
        await pool.query(
          `UPDATE document_shares
          SET revoked_at = COALESCE(revoked_at, now()),
            revoked_by = COALESCE(revoked_by, owner_id),
            updated_at = now()
          WHERE document_id = ANY($1::uuid[])`,
          [uploadedDocumentIds],
        )
        const result = await pool.query(
          'SELECT id, storage_key FROM documents WHERE id = ANY($1::uuid[])',
          [uploadedDocumentIds],
        )
        for (const document of result.rows) {
          await unlink(path.join(config.privateStorageDirectory, document.storage_key))
            .catch((error) => {
              if (error.code !== 'ENOENT') throw error
            })
          await pool.query(
            `UPDATE documents
            SET status = 'DELETED', updated_at = now()
            WHERE id = $1`,
            [document.id],
          )
        }
      }
    } finally {
      await pool.end()
    }
  })

  it('records registration, successful login, and failed login events once', async () => {
    const successEvents = await pool.query(
      `SELECT action, count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND action IN ('USER_REGISTERED', 'LOGIN_SUCCESS')
      GROUP BY action`,
      [owner.user.id],
    )
    const csrf = await otherUser.agent.get('/api/auth/csrf').expect(200)
    await otherUser.agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrf.body.csrfToken)
      .send({ email: otherUser.email, password: 'incorrect password 29!' })
      .expect(401)
    const failure = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND action = 'LOGIN_FAILURE'`,
      [otherUser.user.id],
    )

    expect(successEvents.rows).toEqual(expect.arrayContaining([
      { action: 'USER_REGISTERED', count: 1 },
      { action: 'LOGIN_SUCCESS', count: 1 },
    ]))
    expect(failure.rows[0].count).toBe(1)
  })

  it('records one logout event for a successful logout', async () => {
    const user = await createAuthenticatedUser('Logout Auditor')
    await user.agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', user.csrfToken)
      .expect(204)

    const result = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND action = 'LOGOUT_SUCCESS'`,
      [user.user.id],
    )
    expect(result.rows[0].count).toBe(1)
  })

  it('associates shared document access events with the active share', async () => {
    const document = await createUploadedDocument(owner)
    const created = await owner.agent
      .post(`/api/documents/${document.id}/share`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ recipientEmail: otherUser.email, permission: 'DOWNLOAD' })
      .expect(201)

    await otherUser.agent.get(`/api/documents/${document.id}/view`).expect(200)
    await otherUser.agent.get(`/api/documents/${document.id}/download`).expect(200)

    const result = await pool.query(
      `SELECT action, document_id, share_id, count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND target_id = $2
        AND action IN ('DOCUMENT_VIEW', 'DOCUMENT_DOWNLOAD')
      GROUP BY action, document_id, share_id`,
      [otherUser.user.id, document.id],
    )
    expect(result.rows).toEqual(expect.arrayContaining([
      {
        action: 'DOCUMENT_VIEW',
        document_id: document.id,
        share_id: created.body.share.id,
        count: 1,
      },
      {
        action: 'DOCUMENT_DOWNLOAD',
        document_id: document.id,
        share_id: created.body.share.id,
        count: 1,
      },
    ]))
    expect(result.rows).toHaveLength(2)
  })

  it('records unauthorized document and share-management attempts', async () => {
    const document = await createUploadedDocument(owner)

    await otherUser.agent
      .get(`/api/documents/${document.id}/view`)
      .expect(404)
    await otherUser.agent
      .post(`/api/documents/${document.id}/share`)
      .set('X-CSRF-Token', otherUser.csrfToken)
      .send({ recipientEmail: admin.email, permission: 'VIEW' })
      .expect(404)
    await request(app)
      .get(`/api/documents/${document.id}/download`)
      .expect(401)

    const events = await pool.query(
      `SELECT action, actor_id, document_id, target_id, metadata, ip_address
      FROM audit_events
      WHERE (action = 'DOCUMENT_ACCESS_DENIED' AND target_id = $1)
        OR (action = 'SHARE_MANAGEMENT_DENIED' AND target_id = $1)`,
      [document.id],
    )
    expect(events.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        action: 'DOCUMENT_ACCESS_DENIED',
        actor_id: otherUser.user.id,
        document_id: document.id,
      }),
      expect.objectContaining({
        action: 'SHARE_MANAGEMENT_DENIED',
        actor_id: otherUser.user.id,
      }),
      expect.objectContaining({
        action: 'DOCUMENT_ACCESS_DENIED',
        actor_id: null,
        document_id: null,
      }),
    ]))
    expect(events.rows.every((event) => event.ip_address !== null)).toBe(true)
  })

  it('filters audit records by owner, document, and action without exposing private fields', async () => {
    const document = await createUploadedDocument(owner)
    await otherUser.agent
      .get(`/api/documents/${document.id}/view`)
      .expect(404)

    const ownerEvents = await owner.agent
      .get(`/api/audit?documentId=${document.id}&action=DOCUMENT_UPLOAD&limit=10&page=1`)
      .expect(200)
    const unrelatedEvents = await otherUser.agent
      .get(`/api/audit?documentId=${document.id}&action=DOCUMENT_UPLOAD`)
      .expect(200)
    const serialized = JSON.stringify(ownerEvents.body)

    expect(ownerEvents.body.events).toHaveLength(1)
    expect(ownerEvents.body.events[0]).toMatchObject({
      actor: 'Audit Owner',
      action: 'DOCUMENT_UPLOAD',
      documentId: document.id,
      documentName: 'audit-record.pdf',
    })
    expect(unrelatedEvents.body.events).toEqual([])
    expect(serialized).not.toMatch(/ipAddress|eventHash|previousHash|emailFingerprint|storage_key/i)
  })

  it('validates filters, paginates chronologically, and has no edit/delete API', async () => {
    await insertAuditFixture(owner, 'page-one')
    await insertAuditFixture(owner, 'page-two')
    const firstPage = await owner.agent
      .get('/api/audit?action=LOGIN_SUCCESS&page=1&limit=1')
      .expect(200)
    const secondPage = await owner.agent
      .get('/api/audit?action=LOGIN_SUCCESS&page=2&limit=1')
      .expect(200)
    const invalid = await owner.agent
      .get('/api/audit?action=NOT_AN_ACTION')
      .expect(400)
    const update = await owner.agent.put('/api/audit')
    const deletion = await owner.agent.delete('/api/audit')

    expect(firstPage.body.events).toHaveLength(1)
    expect(secondPage.body.events).toHaveLength(1)
    expect(BigInt(firstPage.body.events[0].sequence))
      .toBeLessThan(BigInt(secondPage.body.events[0].sequence))
    expect(invalid.body.error.code).toBe('INVALID_REQUEST')
    expect(update.status).toBe(404)
    expect(deletion.status).toBe(404)
  })

  it('restricts full-chain verification to administrators and does not mutate records', async () => {
    const before = await pool.query(
      `SELECT count(*)::text AS count, latest_sequence::text AS latest_sequence,
        latest_hash
      FROM audit_events CROSS JOIN audit_chain_state
      WHERE audit_chain_state.id = 1
      GROUP BY latest_sequence, latest_hash`,
    )
    const denied = await owner.agent.get('/api/audit/verify').expect(403)
    const response = await admin.agent.get('/api/audit/verify').expect(200)
    const after = await pool.query(
      `SELECT count(*)::text AS count, latest_sequence::text AS latest_sequence,
        latest_hash
      FROM audit_events CROSS JOIN audit_chain_state
      WHERE audit_chain_state.id = 1
      GROUP BY latest_sequence, latest_hash`,
    )

    expect(denied.body.error.code).toBe('ADMIN_REQUIRED')
    expect(response.body.verification.valid).toBe(true)
    expect(after.rows).toEqual(before.rows)
  })

  it('serializes concurrent audit writes into one valid chain', async () => {
    const before = await pool.query('SELECT count(*)::integer AS count FROM audit_events')
    await Promise.all(
      Array.from({ length: 12 }, (_, index) => insertAuditFixture(owner, `parallel-${index}`)),
    )
    const after = await pool.query('SELECT count(*)::integer AS count FROM audit_events')
    const verification = await verifyAuditChain()

    expect(after.rows[0].count - before.rows[0].count).toBe(12)
    expect(verification.valid).toBe(true)
  })

  it('rejects direct record updates, deletes, and truncation', async () => {
    const inserted = await insertAuditFixture(owner, 'append-only')

    await expect(pool.query(
      'UPDATE audit_events SET action = $1 WHERE event_id = $2',
      ['LOGIN_FAILURE', inserted.eventId],
    )).rejects.toThrow(/append-only/)
    await expect(pool.query(
      'UPDATE audit_events SET event_sequence = event_sequence + 1 WHERE event_id = $1',
      [inserted.eventId],
    )).rejects.toThrow()
    await expect(pool.query(
      'DELETE FROM audit_events WHERE event_id = $1',
      [inserted.eventId],
    )).rejects.toThrow(/append-only/)
    await expect(pool.query('TRUNCATE audit_events'))
      .rejects.toThrow(/append-only/)
  })

  it('detects a modified record and verifies the restored chain', async () => {
    const inserted = await insertAuditFixture(owner, 'tamper')
    const original = await pool.query(
      'SELECT metadata FROM audit_events WHERE event_id = $1',
      [inserted.eventId],
    )

    await disableAuditMutationTrigger()
    try {
      await pool.query(
        `UPDATE audit_events
        SET metadata = metadata || '{"operation":"tampered"}'::jsonb
        WHERE event_id = $1`,
        [inserted.eventId],
      )
    } finally {
      await enableAuditMutationTrigger()
    }
    const damaged = await verifyAuditChain()

    await disableAuditMutationTrigger()
    try {
      await pool.query(
        'UPDATE audit_events SET metadata = $1::jsonb WHERE event_id = $2',
        [JSON.stringify(original.rows[0].metadata), inserted.eventId],
      )
    } finally {
      await enableAuditMutationTrigger()
    }

    expect(damaged.valid).toBe(false)
    expect(damaged.reason).toBe('EVENT_HASH_MISMATCH')
    expect((await verifyAuditChain()).valid).toBe(true)
  })

  it('detects a deleted tail record by comparing the chain state', async () => {
    const inserted = await insertAuditFixture(owner, 'delete-tail')
    const result = await pool.query(
      `SELECT event_sequence::text AS event_sequence, event_id, occurred_at,
        actor_id, action, target_type, target_id, metadata, previous_hash,
        event_hash, key_version, document_id, share_id, ip_address::text AS ip_address
      FROM audit_events WHERE event_id = $1`,
      [inserted.eventId],
    )
    const row = result.rows[0]
    let damaged

    await disableAuditMutationTrigger()
    try {
      await pool.query('DELETE FROM audit_events WHERE event_id = $1', [inserted.eventId])
    } finally {
      await enableAuditMutationTrigger()
    }

    try {
      damaged = await verifyAuditChain()
    } finally {
      await disableAuditMutationTrigger()
      try {
        await restoreAuditRecord(row)
      } finally {
        await enableAuditMutationTrigger()
      }
    }

    expect(damaged.valid).toBe(false)
    expect(damaged.reason).toBe('CHAIN_STATE_MISMATCH')
    expect((await verifyAuditChain()).valid).toBe(true)
  })

  it('detects reordered records and verifies the restored order', async () => {
    const first = await insertAuditFixture(owner, 'reorder-first')
    const second = await insertAuditFixture(owner, 'reorder-second')
    const rows = await pool.query(
      `SELECT event_sequence::text AS event_sequence, event_id
      FROM audit_events
      WHERE event_id = ANY($1::uuid[])
      ORDER BY event_sequence ASC`,
      [[first.eventId, second.eventId]],
    )
    const firstSequence = rows.rows[0].event_sequence
    const secondSequence = rows.rows[1].event_sequence
    const temporary = await pool.query(
      'SELECT (max(event_sequence) + 1000)::text AS value FROM audit_events',
    )
    const temporarySequence = temporary.rows[0].value
    let damaged

    await pool.query(
      'ALTER TABLE audit_events ALTER COLUMN event_sequence SET GENERATED BY DEFAULT',
    )
    await disableAuditMutationTrigger()
    try {
      await pool.query(
        'UPDATE audit_events SET event_sequence = $1::bigint WHERE event_id = $2',
        [temporarySequence, first.eventId],
      )
      await pool.query(
        'UPDATE audit_events SET event_sequence = $1::bigint WHERE event_id = $2',
        [firstSequence, second.eventId],
      )
      await pool.query(
        'UPDATE audit_events SET event_sequence = $1::bigint WHERE event_id = $2',
        [secondSequence, first.eventId],
      )
    } finally {
      await enableAuditMutationTrigger()
    }

    try {
      damaged = await verifyAuditChain()
    } finally {
      await disableAuditMutationTrigger()
      try {
        await pool.query(
          'UPDATE audit_events SET event_sequence = $1::bigint WHERE event_id = $2',
          [temporarySequence, second.eventId],
        )
        await pool.query(
          'UPDATE audit_events SET event_sequence = $1::bigint WHERE event_id = $2',
          [firstSequence, first.eventId],
        )
        await pool.query(
          'UPDATE audit_events SET event_sequence = $1::bigint WHERE event_id = $2',
          [secondSequence, second.eventId],
        )
      } finally {
        try {
          await enableAuditMutationTrigger()
        } finally {
          await pool.query(
            'ALTER TABLE audit_events ALTER COLUMN event_sequence SET GENERATED ALWAYS',
          )
        }
      }
    }

    expect(damaged.valid).toBe(false)
    expect(['PREVIOUS_HASH_MISMATCH', 'EVENT_HASH_MISMATCH', 'CHAIN_STATE_MISMATCH'])
      .toContain(damaged.reason)
    expect((await verifyAuditChain()).valid).toBe(true)
  })
})
