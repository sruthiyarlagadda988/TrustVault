import { afterEach, describe, expect, it, jest } from '@jest/globals'
import request from 'supertest'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'

describe('API foundation', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('reports API and PostgreSQL health after a successful database query', async () => {
    const query = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [{ '?column?': 1 }] })

    const response = await request(app).get('/api/health')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok', database: 'connected' })
    expect(query).toHaveBeenCalledWith('SELECT 1')
  })

  it('returns a consistent not-found response for unknown routes', async () => {
    const response = await request(app).get('/api/not-a-route')

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('NOT_FOUND')
  })

  it('rejects invalid registration data before touching the database', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        fullName: 'Test User',
        email: 'not-an-email',
        password: 'short',
        confirmPassword: 'short',
      })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'body.email' }),
        expect.objectContaining({ path: 'body.password' }),
      ]),
    )
  })

  it('requires a valid CSRF token for a valid registration request', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        fullName: 'Test User',
        email: 'test@example.com',
        password: 'a-valid-long-password',
        confirmPassword: 'a-valid-long-password',
      })

    expect(response.status).toBe(403)
    expect(response.body.error.code).toBe('CSRF_INVALID')
  })

  it('rejects the current-user endpoint when no session exists', async () => {
    const response = await request(app).get('/api/auth/me')

    expect(response.status).toBe(401)
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED')
  })
})
