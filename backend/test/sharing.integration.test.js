import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import request from 'supertest'
import { app } from '../src/app.js'
import { config } from '../src/config.js'
import { pool } from '../src/db/pool.js'

const databaseDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip
const password = 'Correct horse battery staple 27!'
const validPdf = Buffer.from('%PDF-1.7\nTrustVault sharing test\n')
const uploadedDocumentIds = []

function uniqueEmail() {
  return `trustvault-sharing-${randomUUID()}@example.test`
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
    user: registration.body.user,
    csrfToken: login.body.csrfToken,
  }
}

async function createUploadedDocument(owner) {
  const response = await owner.agent
    .post('/api/documents/upload')
    .set('X-CSRF-Token', owner.csrfToken)
    .attach('document', validPdf, {
      filename: 'shared-private.pdf',
      contentType: 'application/pdf',
    })
    .expect(201)
  uploadedDocumentIds.push(response.body.document.id)
  return response.body.document
}

function createShare(owner, documentId, recipientEmail, permission = 'VIEW') {
  return owner.agent
    .post(`/api/documents/${documentId}/share`)
    .set('X-CSRF-Token', owner.csrfToken)
    .send({ recipientEmail, permission })
}

function parseBinary(response, callback) {
  const chunks = []
  response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
  response.on('end', () => callback(null, Buffer.concat(chunks)))
}

databaseDescribe('document sharing API with PostgreSQL', () => {
  let owner
  let viewRecipient
  let downloadRecipient
  let unrelatedUser

  beforeAll(async () => {
    await pool.query(
      `SELECT s.id, s.document_id, s.owner_id, s.user_id, s.permission,
        s.revoked_at, s.updated_at
      FROM document_shares s LIMIT 0`,
    )
    await pool.query('SELECT event_id, action, target_id FROM audit_events LIMIT 0')
    owner = await createAuthenticatedUser('Sharing Owner')
    viewRecipient = await createAuthenticatedUser('View Recipient')
    downloadRecipient = await createAuthenticatedUser('Download Recipient')
    unrelatedUser = await createAuthenticatedUser('Unrelated User')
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

  it('lets the owner grant VIEW and DOWNLOAD and writes one audit event per share', async () => {
    const document = await createUploadedDocument(owner)

    const viewShare = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'VIEW',
    ).expect(201)
    const downloadShare = await createShare(
      owner,
      document.id,
      downloadRecipient.user.email,
      'DOWNLOAD',
    ).expect(201)

    expect(viewShare.body.share).toMatchObject({
      documentId: document.id,
      recipient: { email: viewRecipient.user.email },
      permission: 'VIEW',
    })
    expect(downloadShare.body.share.permission).toBe('DOWNLOAD')
    const audit = await pool.query(
      `SELECT action, count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND target_id = $2
        AND action = 'DOCUMENT_SHARE_CREATED'
      GROUP BY action`,
      [owner.user.id, document.id],
    )
    expect(audit.rows).toEqual([{ action: 'DOCUMENT_SHARE_CREATED', count: 2 }])
  })

  it('rejects unauthenticated sharing requests', async () => {
    const document = await createUploadedDocument(owner)
    const response = await request(app)
      .post(`/api/documents/${document.id}/share`)
      .send({ recipientEmail: viewRecipient.user.email, permission: 'VIEW' })

    expect(response.status).toBe(401)
  })

  it('rejects non-owners attempting to share or change permissions', async () => {
    const document = await createUploadedDocument(owner)
    const created = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
    ).expect(201)

    const shareAttempt = await createShare(
      viewRecipient,
      document.id,
      unrelatedUser.user.email,
    )
    const permissionAttempt = await viewRecipient.agent
      .patch(`/api/shares/${created.body.share.id}/permission`)
      .set('X-CSRF-Token', viewRecipient.csrfToken)
      .send({ permission: 'DOWNLOAD' })

    expect(shareAttempt.status).toBe(404)
    expect(permissionAttempt.status).toBe(404)
  })

  it('rejects recipients who are not registered', async () => {
    const document = await createUploadedDocument(owner)
    const response = await createShare(
      owner,
      document.id,
      uniqueEmail(),
      'VIEW',
    )

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('RECIPIENT_NOT_FOUND')
  })

  it('rejects duplicate active grants without adding a second audit event', async () => {
    const document = await createUploadedDocument(owner)
    await createShare(owner, document.id, viewRecipient.user.email, 'VIEW')
      .expect(201)
    const duplicate = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'DOWNLOAD',
    )
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND target_id = $2
        AND action = 'DOCUMENT_SHARE_CREATED'`,
      [owner.user.id, document.id],
    )
    const shares = await pool.query(
      `SELECT count(*)::integer AS count
      FROM document_shares
      WHERE document_id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [document.id, viewRecipient.user.id],
    )

    expect(duplicate.status).toBe(409)
    expect(duplicate.body.error.code).toBe('ACTIVE_SHARE_EXISTS')
    expect(audit.rows[0].count).toBe(1)
    expect(shares.rows[0].count).toBe(1)
  })

  it('enforces VIEW access on every request and hides downloads from recipients', async () => {
    const document = await createUploadedDocument(owner)
    await createShare(owner, document.id, viewRecipient.user.email, 'VIEW')
      .expect(201)

    const view = await viewRecipient.agent
      .get(`/api/documents/${document.id}/view`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)
    const download = await viewRecipient.agent
      .get(`/api/documents/${document.id}/download`)
    const sharedList = await viewRecipient.agent
      .get('/api/documents/shared-with-me')
      .expect(200)
    const attemptedShare = await createShare(
      viewRecipient,
      document.id,
      unrelatedUser.user.email,
      'VIEW',
    )

    expect(view.body.equals(validPdf)).toBe(true)
    expect(download.status).toBe(403)
    expect(sharedList.body.documents).toEqual(expect.arrayContaining([
      expect.objectContaining({ documentId: document.id, permission: 'VIEW' }),
    ]))
    expect(attemptedShare.status).toBe(404)
  })

  it('allows DOWNLOAD recipients to view and download but not re-share', async () => {
    const document = await createUploadedDocument(owner)
    await createShare(owner, document.id, downloadRecipient.user.email, 'DOWNLOAD')
      .expect(201)

    const view = await downloadRecipient.agent
      .get(`/api/documents/${document.id}/view`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)
    const download = await downloadRecipient.agent
      .get(`/api/documents/${document.id}/download`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)
    const attemptedShare = await createShare(
      downloadRecipient,
      document.id,
      unrelatedUser.user.email,
      'VIEW',
    )

    expect(view.body.equals(validPdf)).toBe(true)
    expect(download.body.equals(validPdf)).toBe(true)
    expect(download.headers['content-disposition']).toMatch(/^attachment;/)
    expect(attemptedShare.status).toBe(404)
  })

  it('keeps shared listings private to the intended recipient', async () => {
    const document = await createUploadedDocument(owner)
    await createShare(owner, document.id, viewRecipient.user.email, 'VIEW')
      .expect(201)

    const unrelatedList = await unrelatedUser.agent
      .get('/api/documents/shared-with-me')
      .expect(200)
    const recipientList = await viewRecipient.agent
      .get('/api/documents/shared-with-me')
      .expect(200)
    const unrelatedShareList = await unrelatedUser.agent
      .get(`/api/documents/${document.id}/shares`)
    const recipientShareList = await viewRecipient.agent
      .get(`/api/documents/${document.id}/shares`)

    expect(unrelatedList.body.documents).toEqual([])
    expect(recipientList.body.documents.map((item) => item.documentId))
      .toContain(document.id)
    expect(unrelatedShareList.status).toBe(404)
    expect(recipientShareList.status).toBe(404)
  })

  it('allows the owner to update permission and writes one update event', async () => {
    const document = await createUploadedDocument(owner)
    const created = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'VIEW',
    ).expect(201)

    const updated = await owner.agent
      .patch(`/api/shares/${created.body.share.id}/permission`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ permission: 'DOWNLOAD' })
      .expect(200)
    const download = await viewRecipient.agent
      .get(`/api/documents/${document.id}/download`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND target_id = $2
        AND action = 'DOCUMENT_PERMISSION_UPDATED'`,
      [owner.user.id, document.id],
    )

    expect(updated.body.share.permission).toBe('DOWNLOAD')
    expect(download.body.equals(validPdf)).toBe(true)
    expect(audit.rows[0].count).toBe(1)
  })

  it('revokes access immediately while preserving the share and auditing once', async () => {
    const document = await createUploadedDocument(owner)
    const created = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'VIEW',
    ).expect(201)

    const revokeResponse = await owner.agent
      .delete(`/api/shares/${created.body.share.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .expect(200)
    const accessAfterRevoke = await Promise.all([
      viewRecipient.agent.get(`/api/documents/${document.id}/view`),
      viewRecipient.agent.get(`/api/documents/${document.id}/download`),
      viewRecipient.agent.get(`/api/documents/${document.id}/view`),
      viewRecipient.agent.get('/api/documents/shared-with-me'),
    ])
    const history = await owner.agent
      .get(`/api/documents/${document.id}/shares`)
      .expect(200)
    const audit = await pool.query(
      `SELECT actor_id, action, target_id, metadata, occurred_at,
        count(*) OVER ()::integer AS event_count
      FROM audit_events
      WHERE target_id = $1 AND metadata->>'shareId' = $2
        AND action = 'DOCUMENT_ACCESS_REVOKED'`,
      [document.id, created.body.share.id],
    )
    const storedShare = await pool.query(
      `SELECT revoked_at, revoked_by
      FROM document_shares
      WHERE id = $1`,
      [created.body.share.id],
    )
    const ownerView = await owner.agent
      .get(`/api/documents/${document.id}/view`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)

    expect(revokeResponse.body.message).toBe('Document access was revoked.')
    expect(accessAfterRevoke.slice(0, 3).map((response) => response.status))
      .toEqual([404, 404, 404])
    expect(accessAfterRevoke[3].body.documents.map((item) => item.documentId))
      .not.toContain(document.id)
    expect(history.body.shares).toEqual([
      expect.objectContaining({
        id: created.body.share.id,
        permission: 'VIEW',
        revokedAt: expect.any(String),
      }),
    ])
    expect(storedShare.rows[0].revoked_by).toBe(owner.user.id)
    expect(storedShare.rows[0].revoked_at).not.toBeNull()
    expect(ownerView.body.equals(validPdf)).toBe(true)
    expect(audit.rows).toHaveLength(1)
    expect(audit.rows[0]).toMatchObject({
      actor_id: owner.user.id,
      action: 'DOCUMENT_ACCESS_REVOKED',
      target_id: document.id,
      event_count: 1,
    })
    expect(audit.rows[0].metadata.shareId).toBe(created.body.share.id)
    expect(audit.rows[0].occurred_at).toBeInstanceOf(Date)
  })

  it('rejects unauthenticated and non-owner revocation without an audit event', async () => {
    const document = await createUploadedDocument(owner)
    const created = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'VIEW',
    ).expect(201)
    const unauthenticated = await request(app)
      .delete(`/api/shares/${created.body.share.id}`)
    const nonOwner = await viewRecipient.agent
      .delete(`/api/shares/${created.body.share.id}`)
      .set('X-CSRF-Token', viewRecipient.csrfToken)
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE action = 'DOCUMENT_ACCESS_REVOKED'
        AND metadata->>'shareId' = $1`,
      [created.body.share.id],
    )
    const access = await viewRecipient.agent
      .get(`/api/documents/${document.id}/view`)
      .buffer(true)
      .parse(parseBinary)

    expect(unauthenticated.status).toBe(401)
    expect(nonOwner.status).toBe(404)
    expect(audit.rows[0].count).toBe(0)
    expect(access.status).toBe(200)
  })

  it('revokes DOWNLOAD grants and leaves unrelated recipients authorized', async () => {
    const document = await createUploadedDocument(owner)
    const downloadShare = await createShare(
      owner,
      document.id,
      downloadRecipient.user.email,
      'DOWNLOAD',
    ).expect(201)
    await createShare(owner, document.id, viewRecipient.user.email, 'VIEW')
      .expect(201)

    await owner.agent
      .delete(`/api/shares/${downloadShare.body.share.id}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .expect(200)

    const revokedView = await downloadRecipient.agent
      .get(`/api/documents/${document.id}/view`)
    const revokedDownload = await downloadRecipient.agent
      .get(`/api/documents/${document.id}/download`)
    const unrelatedView = await viewRecipient.agent
      .get(`/api/documents/${document.id}/view`)
      .buffer(true)
      .parse(parseBinary)

    expect(revokedView.status).toBe(404)
    expect(revokedDownload.status).toBe(404)
    expect(unrelatedView.status).toBe(200)
    expect(unrelatedView.body.equals(validPdf)).toBe(true)
  })

  it('serializes concurrent revocations and writes only one event', async () => {
    const document = await createUploadedDocument(owner)
    const created = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'VIEW',
    ).expect(201)
    const shareId = created.body.share.id
    const revoke = () => owner.agent
      .delete(`/api/shares/${shareId}`)
      .set('X-CSRF-Token', owner.csrfToken)

    const responses = await Promise.all([revoke(), revoke()])
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE action = 'DOCUMENT_ACCESS_REVOKED'
        AND metadata->>'shareId' = $1`,
      [shareId],
    )

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 404])
    expect(audit.rows[0].count).toBe(1)
    await viewRecipient.agent.get(`/api/documents/${document.id}/view`).expect(404)
    await viewRecipient.agent.get(`/api/documents/${document.id}/download`).expect(404)
  })

  it('denies later requests after an access check races with revocation', async () => {
    const document = await createUploadedDocument(owner)
    const created = await createShare(
      owner,
      document.id,
      viewRecipient.user.email,
      'VIEW',
    ).expect(201)
    const concurrentAccess = viewRecipient.agent
      .get(`/api/documents/${document.id}/view`)
      .buffer(true)
      .parse(parseBinary)
    const concurrentRevoke = owner.agent
      .delete(`/api/shares/${created.body.share.id}`)
      .set('X-CSRF-Token', owner.csrfToken)

    const [accessResponse, revokeResponse] = await Promise.all([
      concurrentAccess,
      concurrentRevoke,
    ])

    expect([200, 404]).toContain(accessResponse.status)
    expect(revokeResponse.status).toBe(200)
    await viewRecipient.agent.get(`/api/documents/${document.id}/view`).expect(404)
    await viewRecipient.agent.get(`/api/documents/${document.id}/download`).expect(404)
  })
})
