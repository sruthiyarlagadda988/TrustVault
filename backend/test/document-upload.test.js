import { afterAll, describe, expect, it } from '@jest/globals'
import request from 'supertest'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'

const databaseIt = process.env.TEST_DATABASE_URL ? it : it.skip

afterAll(async () => {
  await pool.end()
})

describe('document upload authorization', () => {
  it('rejects uploads without an authenticated session before accepting file data', async () => {
    const response = await request(app)
      .post('/api/documents/upload')
      .attach('document', Buffer.from('%PDF-1.7\n'), 'private.pdf')

    expect(response.status).toBe(401)
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED')
  })

  databaseIt('rejects view and download requests without an authenticated session', async () => {
    const documentId = '00000000-0000-0000-0000-000000000000'
    const view = await request(app).get(`/api/documents/${documentId}/view`)
    const download = await request(app).get(`/api/documents/${documentId}/download`)

    expect(view.status).toBe(401)
    expect(view.body.error.code).toBe('AUTHENTICATION_REQUIRED')
    expect(download.status).toBe(401)
    expect(download.body.error.code).toBe('AUTHENTICATION_REQUIRED')
  })

  it('does not expose a public document or storage route', async () => {
    const response = await request(app).get('/storage/00000000-0000-0000-0000-000000000000.blob')

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('NOT_FOUND')
  })
})
