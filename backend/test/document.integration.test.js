import { randomUUID } from 'node:crypto'
import { readdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals'
import request from 'supertest'
import { app } from '../src/app.js'
import { config } from '../src/config.js'
import { pool } from '../src/db/pool.js'
import { getAuthorizedDocument } from '../src/services/document-access-service.js'

const databaseDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip
const password = 'Correct horse battery staple 27!'
const validPdf = Buffer.from('%PDF-1.7\nTrustVault test document\n')
const uploadedDocumentIds = []

function uniqueEmail() {
  return `trustvault-upload-${randomUUID()}@example.test`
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

function upload(agent, csrfToken, filename = 'private.pdf', contents = validPdf) {
  return agent
    .post('/api/documents/upload')
    .set('X-CSRF-Token', csrfToken)
    .attach('document', contents, { filename, contentType: 'application/octet-stream' })
}

async function savedUpload(user) {
  const response = await upload(user.agent, user.csrfToken).expect(201)
  uploadedDocumentIds.push(response.body.document.id)
  return response
}

async function storageFiles() {
  try {
    return (await readdir(config.privateStorageDirectory)).sort()
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function parseBinary(response, callback) {
  const chunks = []
  response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
  response.on('end', () => callback(null, Buffer.concat(chunks)))
}

async function grantPermission(documentId, userId, grantedBy, permission) {
  await pool.query(
    `INSERT INTO document_shares (
      document_id, owner_id, user_id, granted_by, permission
    )
    VALUES ($1, $3, $2, $3, $4)`,
    [documentId, userId, grantedBy, permission],
  )
}

databaseDescribe('private document upload API with PostgreSQL', () => {
  let owner
  let otherUser

  beforeAll(async () => {
    await pool.query(
      `SELECT id, owner_id, original_filename, storage_key, content_type,
        file_size_bytes, uploaded_at FROM documents LIMIT 0`,
    )
    await pool.query('SELECT event_id, action, target_id FROM audit_events LIMIT 0')
    owner = await createAuthenticatedUser('Document Owner')
    otherUser = await createAuthenticatedUser('Other User')
  })

  afterAll(async () => {
    try {
      await pool.query('DROP TRIGGER IF EXISTS trustvault_test_fail_document_insert ON documents')
      await pool.query('DROP FUNCTION IF EXISTS trustvault_test_fail_document_insert()')
      if (uploadedDocumentIds.length > 0) {
        await pool.query(
          `UPDATE document_shares
          SET revoked_at = COALESCE(revoked_at, now()),
            revoked_by = COALESCE(revoked_by, owner_id)
          WHERE document_id = ANY($1::uuid[])`,
          [uploadedDocumentIds],
        )
      }
      for (const documentId of uploadedDocumentIds) {
        const result = await pool.query(
          'SELECT storage_key FROM documents WHERE id = $1',
          [documentId],
        )
        if (result.rows[0]) {
          await unlink(path.join(config.privateStorageDirectory, result.rows[0].storage_key))
            .catch((error) => {
              if (error.code !== 'ENOENT') throw error
            })
          await pool.query(
            `UPDATE documents
            SET status = 'DELETED', updated_at = now()
            WHERE id = $1`,
            [documentId],
          )
        }
      }
    } finally {
      await pool.end()
    }
  })

  it('uploads an authenticated document and writes exactly one audit event', async () => {
    const response = await savedUpload(owner)
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND action = 'DOCUMENT_UPLOAD' AND target_id = $2`,
      [owner.user.id, response.body.document.id],
    )

    expect(response.body.document).toMatchObject({
      name: 'private.pdf',
      mimeType: 'application/pdf',
      sizeBytes: validPdf.length,
      owner: { fullName: 'Document Owner' },
    })
    expect(audit.rows[0].count).toBe(1)
  })

  it('rejects unsupported extensions and content that does not match the extension', async () => {
    await upload(owner.agent, owner.csrfToken, 'payload.exe', Buffer.from('binary'))
      .expect(415)
    await upload(owner.agent, owner.csrfToken, 'renamed.pdf', Buffer.from('not a PDF'))
      .expect(415)
  })

  it('rejects files larger than the configured maximum', async () => {
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1, 0x41)
    const response = await upload(owner.agent, owner.csrfToken, 'large.txt', oversized)

    expect(response.status).toBe(413)
    expect(response.body.error.code).toBe('FILE_TOO_LARGE')
  })

  it('rejects empty documents', async () => {
    const response = await upload(owner.agent, owner.csrfToken, 'empty.pdf', Buffer.alloc(0))

    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('EMPTY_FILE')
  })

  it('keeps uploaded documents private and limits listing to the session owner', async () => {
    const response = await savedUpload(owner)
    const ownerList = await owner.agent.get('/api/documents/my-documents').expect(200)
    const otherList = await otherUser.agent.get('/api/documents/my-documents').expect(200)

    expect(ownerList.body.documents.map((document) => document.id))
      .toContain(response.body.document.id)
    expect(otherList.body.documents.map((document) => document.id))
      .not.toContain(response.body.document.id)
  })

  it('lets only the owner delete a document while retaining its record and one audit event', async () => {
    const uploaded = await savedUpload(owner)
    const documentId = uploaded.body.document.id
    const stored = await pool.query(
      'SELECT storage_key FROM documents WHERE id = $1',
      [documentId],
    )
    const storageKey = stored.rows[0].storage_key
    const shared = await owner.agent
      .post(`/api/documents/${documentId}/share`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ recipientEmail: otherUser.user.email, permission: 'DOWNLOAD' })
      .expect(201)

    const unauthenticated = await request(app)
      .delete(`/api/documents/${documentId}`)
    const nonOwner = await otherUser.agent
      .delete(`/api/documents/${documentId}`)
      .set('X-CSRF-Token', otherUser.csrfToken)

    expect(unauthenticated.status).toBe(401)
    expect(nonOwner.status).toBe(404)
    await owner.agent
      .get(`/api/documents/${documentId}/view`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)

    const deletion = await owner.agent
      .delete(`/api/documents/${documentId}`)
      .set('X-CSRF-Token', owner.csrfToken)
      .expect(200)
    const repeatedDeletion = await owner.agent
      .delete(`/api/documents/${documentId}`)
      .set('X-CSRF-Token', owner.csrfToken)
    const storedDocument = await pool.query(
      'SELECT status FROM documents WHERE id = $1',
      [documentId],
    )
    const storedShare = await pool.query(
      'SELECT revoked_at, revoked_by FROM document_shares WHERE id = $1',
      [shared.body.share.id],
    )
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND document_id = $2 AND action = 'DOCUMENT_DELETED'`,
      [owner.user.id, documentId],
    )
    const revokeAudit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND document_id = $2 AND share_id = $3
        AND action = 'DOCUMENT_ACCESS_REVOKED'`,
      [owner.user.id, documentId, shared.body.share.id],
    )
    const ownerList = await owner.agent.get('/api/documents/my-documents').expect(200)
    const oldAccess = await owner.agent.get(`/api/documents/${documentId}/view`)
    const files = await storageFiles()

    expect(deletion.body.message).toBe('Document was deleted.')
    expect(repeatedDeletion.status).toBe(404)
    expect(storedDocument.rows[0].status).toBe('DELETED')
    expect(storedShare.rows[0].revoked_by).toBe(owner.user.id)
    expect(storedShare.rows[0].revoked_at).not.toBeNull()
    expect(audit.rows[0].count).toBe(1)
    expect(revokeAudit.rows[0].count).toBe(1)
    expect(ownerList.body.documents.map((document) => document.id)).not.toContain(documentId)
    expect(oldAccess.status).toBe(404)
    await otherUser.agent.get(`/api/documents/${documentId}/download`).expect(404)
    expect(files).not.toContain(storageKey)
  })

  it('denies a different user without a share grant through the access service', async () => {
    const response = await savedUpload(owner)

    await expect(getAuthorizedDocument(response.body.document.id, otherUser.user.id, 'VIEW'))
      .rejects.toMatchObject({ status: 404, code: 'DOCUMENT_NOT_FOUND' })
  })

  it('does not let another authenticated user view or download an unshared document', async () => {
    const response = await savedUpload(owner)
    const documentId = response.body.document.id
    const view = await otherUser.agent.get(`/api/documents/${documentId}/view`)
    const download = await otherUser.agent.get(`/api/documents/${documentId}/download`)

    expect(view.status).toBe(404)
    expect(download.status).toBe(404)
  })

  it('does not return storage paths, keys, or checksums in API responses', async () => {
    const response = await savedUpload(owner)
    const serialized = JSON.stringify(response.body)
    const listing = await owner.agent.get('/api/documents/my-documents').expect(200)
    const stored = await pool.query(
      'SELECT storage_key FROM documents WHERE id = $1',
      [response.body.document.id],
    )

    expect(stored.rows[0].storage_key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.blob$/,
    )
    expect(stored.rows[0].storage_key).not.toContain('private.pdf')
    expect(serialized).not.toContain(config.privateStorageDirectory)
    expect(serialized).not.toMatch(/storageKey|storage_key|checksum/i)
    expect(JSON.stringify(listing.body)).not.toContain(config.privateStorageDirectory)
    expect(JSON.stringify(listing.body)).not.toMatch(/storageKey|storage_key|checksum/i)
  })

  it('removes the stored file when the database insert fails', async () => {
    await pool.query(`
      CREATE OR REPLACE FUNCTION trustvault_test_fail_document_insert()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'intentional upload test failure';
      END;
      $$
    `)
    await pool.query(`
      CREATE TRIGGER trustvault_test_fail_document_insert
      BEFORE INSERT ON documents
      FOR EACH ROW EXECUTE FUNCTION trustvault_test_fail_document_insert()
    `)
    const before = await storageFiles()
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const response = await upload(owner.agent, owner.csrfToken)
      expect(response.status).toBe(500)
      expect(await storageFiles()).toEqual(before)
    } finally {
      errorLog.mockRestore()
      await pool.query('DROP TRIGGER IF EXISTS trustvault_test_fail_document_insert ON documents')
      await pool.query('DROP FUNCTION IF EXISTS trustvault_test_fail_document_insert()')
    }
  })

  it('streams the owner document for viewing and records exactly one view event', async () => {
    const uploadResponse = await savedUpload(owner)
    const response = await owner.agent
      .get(`/api/documents/${uploadResponse.body.document.id}/view`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)
    const audit = await pool.query(
      `SELECT count(*)::integer AS count FROM audit_events
      WHERE actor_id = $1 AND target_id = $2 AND action = 'DOCUMENT_VIEW'`,
      [owner.user.id, uploadResponse.body.document.id],
    )

    expect(response.body.equals(validPdf)).toBe(true)
    expect(response.headers['content-disposition']).toMatch(/^inline;/)
    expect(response.headers['cache-control']).toContain('no-store')
    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(audit.rows[0].count).toBe(1)
  })

  it('streams the owner document as an attachment and records exactly one download event', async () => {
    const uploadResponse = await savedUpload(owner)
    const response = await owner.agent
      .get(`/api/documents/${uploadResponse.body.document.id}/download`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)
    const audit = await pool.query(
      `SELECT count(*)::integer AS count FROM audit_events
      WHERE actor_id = $1 AND target_id = $2 AND action = 'DOCUMENT_DOWNLOAD'`,
      [owner.user.id, uploadResponse.body.document.id],
    )

    expect(response.body.equals(validPdf)).toBe(true)
    expect(response.headers['content-disposition']).toMatch(/^attachment;/)
    expect(response.headers['content-disposition']).toContain('private.pdf')
    expect(audit.rows[0].count).toBe(1)
  })

  it('returns not found for malformed or unknown document IDs', async () => {
    const malformed = await owner.agent.get('/api/documents/not-a-uuid/view')
    const unknown = await owner.agent.get(
      `/api/documents/${randomUUID()}/download`,
    )

    expect(malformed.status).toBe(404)
    expect(malformed.body.error.code).toBe('DOCUMENT_NOT_FOUND')
    expect(unknown.status).toBe(404)
    expect(unknown.body.error.code).toBe('DOCUMENT_NOT_FOUND')
  })

  it('does not include a physical storage path in streaming response headers', async () => {
    const uploadResponse = await savedUpload(owner)
    const response = await owner.agent
      .get(`/api/documents/${uploadResponse.body.document.id}/view`)
      .buffer(true)
      .parse(parseBinary)
      .expect(200)

    expect(JSON.stringify(response.headers)).not.toContain(config.privateStorageDirectory)
    expect(JSON.stringify(response.headers)).not.toMatch(/storage_key|storagekey/i)
  })

  describe('document access via persisted share grants', () => {
    it('allows VIEW grants to view but returns 403 when they try to download', async () => {
      const uploadResponse = await savedUpload(owner)
      const documentId = uploadResponse.body.document.id
      await grantPermission(documentId, otherUser.user.id, owner.user.id, 'VIEW')

      const view = await otherUser.agent
        .get(`/api/documents/${documentId}/view`)
        .buffer(true)
        .parse(parseBinary)
        .expect(200)
      const download = await otherUser.agent
        .get(`/api/documents/${documentId}/download`)

      expect(view.body.equals(validPdf)).toBe(true)
      expect(download.status).toBe(403)
      expect(download.body.error.code).toBe('DOCUMENT_FORBIDDEN')
    })

    it('allows DOWNLOAD grants to view and download', async () => {
      const uploadResponse = await savedUpload(owner)
      const documentId = uploadResponse.body.document.id
      await grantPermission(documentId, otherUser.user.id, owner.user.id, 'DOWNLOAD')

      const view = await otherUser.agent
        .get(`/api/documents/${documentId}/view`)
        .buffer(true)
        .parse(parseBinary)
        .expect(200)
      const download = await otherUser.agent
        .get(`/api/documents/${documentId}/download`)
        .buffer(true)
        .parse(parseBinary)
        .expect(200)

      expect(view.body.equals(validPdf)).toBe(true)
      expect(download.body.equals(validPdf)).toBe(true)
      expect(download.headers['content-disposition']).toMatch(/^attachment;/)
    })

    it('rechecks the active grant on each request after revocation', async () => {
      const uploadResponse = await savedUpload(owner)
      const documentId = uploadResponse.body.document.id
      await grantPermission(documentId, otherUser.user.id, owner.user.id, 'VIEW')

      await otherUser.agent
        .get(`/api/documents/${documentId}/view`)
        .buffer(true)
        .parse(parseBinary)
        .expect(200)
      await pool.query(
        `UPDATE document_shares
        SET revoked_at = now(), revoked_by = $1
        WHERE document_id = $2 AND user_id = $3 AND revoked_at IS NULL`,
        [owner.user.id, documentId, otherUser.user.id],
      )
      const afterRevocation = await otherUser.agent
        .get(`/api/documents/${documentId}/view`)

      expect(afterRevocation.status).toBe(404)
      expect(afterRevocation.body.error.code).toBe('DOCUMENT_NOT_FOUND')
    })
  })
})
