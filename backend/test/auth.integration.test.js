import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import request from 'supertest'
import { app } from '../src/app.js'
import { pool } from '../src/db/pool.js'

const databaseDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip
const password = 'Correct horse battery staple 27!'

function uniqueEmail() {
  return `trustvault-${randomUUID()}@example.test`
}

function createAgent() {
  return request.agent(app)
}

async function getCsrfToken(agent) {
  const response = await agent.get('/api/auth/csrf').expect(200)
  expect(response.body.csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
  return response.body.csrfToken
}

async function registerUser(agent, email = uniqueEmail()) {
  const csrfToken = await getCsrfToken(agent)
  const response = await agent
    .post('/api/auth/register')
    .set('X-CSRF-Token', csrfToken)
    .send({
      fullName: 'Test User',
      email,
      password,
      confirmPassword: password,
    })

  expect(response.status).toBe(201)
  return { email, user: response.body.user }
}

async function loginAgent(email, loginPassword = password) {
  const agent = createAgent()
  const csrfToken = await getCsrfToken(agent)
  const response = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfToken)
    .send({ email, password: loginPassword })

  return { agent, response }
}

databaseDescribe('authentication API with PostgreSQL', () => {
  beforeAll(async () => {
    await pool.query('SELECT id, full_name, email, password_hash FROM users LIMIT 0')
    await pool.query('SELECT scope, fingerprint FROM login_rate_limits LIMIT 0')
  })

  afterAll(async () => {
    await pool.end()
  })

  it('registers a user without returning a password hash', async () => {
    const agent = createAgent()
    const csrfToken = await getCsrfToken(agent)
    const email = uniqueEmail()

    const response = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Taylor Example',
        email,
        password,
        confirmPassword: password,
      })

    expect(response.status).toBe(201)
    const storedUser = await pool.query(
      'SELECT password_hash FROM users WHERE id = $1',
      [response.body.user.id],
    )

    expect(response.body.user).toMatchObject({
      fullName: 'Taylor Example',
      email,
      role: 'USER',
    })
    expect(response.body.user).not.toHaveProperty('passwordHash')
    expect(response.body.user).not.toHaveProperty('password_hash')
    expect(storedUser.rows[0].password_hash).toMatch(/^\$argon2id\$/)
    expect(storedUser.rows[0].password_hash).not.toBe(password)
  })

  it('rejects duplicate email registrations', async () => {
    const email = uniqueEmail()
    await registerUser(createAgent(), email)
    const agent = createAgent()
    const csrfToken = await getCsrfToken(agent)

    const response = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Another User',
        email: email.toUpperCase(),
        password,
        confirmPassword: password,
      })

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('EMAIL_ALREADY_REGISTERED')
  })

  it('rejects invalid email addresses on the server', async () => {
    const agent = createAgent()
    const csrfToken = await getCsrfToken(agent)

    const response = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Invalid Email',
        email: 'not-an-email',
        password,
        confirmPassword: password,
      })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'body.email' })]),
    )
  })

  it('rejects passwords shorter than six characters', async () => {
    const agent = createAgent()
    const csrfToken = await getCsrfToken(agent)

    const response = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Weak Password',
        email: uniqueEmail(),
        password: 'short',
        confirmPassword: 'short',
      })

    expect(response.status).toBe(400)
    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'body.password',
          message: 'Password must be at least 6 characters.',
        }),
      ]),
    )
  })

  it('logs in with a registered email and password', async () => {
    const { email, user } = await registerUser(createAgent())
    const { response } = await loginAgent(email)
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND action = 'LOGIN_SUCCESS'`,
      [user.id],
    )

    expect(response.status).toBe(200)
    expect(response.body.user.email).toBe(email)
    expect(response.body.user).not.toHaveProperty('passwordHash')
    expect(audit.rows[0].count).toBe(1)
  })

  it('rejects an incorrect password with a generic message and audits the attempt', async () => {
    const { user, email } = await registerUser(createAgent())
    const { response } = await loginAgent(email, 'incorrect-password')
    const audit = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE actor_id = $1 AND action = 'LOGIN_FAILURE'`,
      [user.id],
    )

    expect(response.status).toBe(401)
    expect(response.body.error).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    })
    expect(audit.rows[0].count).toBe(1)
  })

  it('rejects an unknown email with the same generic login failure', async () => {
    const { response } = await loginAgent(uniqueEmail())

    expect(response.status).toBe(401)
    expect(response.body.error).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    })
  })

  it('creates a new server-side session after successful login', async () => {
    const { email } = await registerUser(createAgent())
    const agent = createAgent()
    const csrfResponse = await agent.get('/api/auth/csrf').expect(200)
    const originalCookie = csrfResponse.headers['set-cookie'][0].split(';')[0]

    const loginResponse = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfResponse.body.csrfToken)
      .send({ email, password })
      .expect(200)
    const regeneratedCookie = loginResponse.headers['set-cookie'][0].split(';')[0]
    const meResponse = await agent.get('/api/auth/me').expect(200)

    expect(regeneratedCookie).not.toBe(originalCookie)
    expect(loginResponse.headers['set-cookie'][0]).toMatch(/HttpOnly/i)
    expect(loginResponse.headers['set-cookie'][0]).toMatch(/SameSite=Lax/i)
    expect(meResponse.body.user.email).toBe(email)
  })

  it('rejects protected identity requests without a session', async () => {
    const response = await request(app).get('/api/auth/me')

    expect(response.status).toBe(401)
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED')
  })

  it('successfully logs out', async () => {
    const { email } = await registerUser(createAgent())
    const { agent, response: loginResponse } = await loginAgent(email)

    expect(loginResponse.status).toBe(200)
    await agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', loginResponse.body.csrfToken)
      .expect(204)
  })

  it('invalidates the server-side session after logout', async () => {
    const { email } = await registerUser(createAgent())
    const { agent, response: loginResponse } = await loginAgent(email)

    await agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', loginResponse.body.csrfToken)
      .expect(204)

    const meResponse = await agent.get('/api/auth/me')
    expect(meResponse.status).toBe(401)
  })

  it('rate-limits repeated login attempts for the same account and IP', async () => {
    const { email } = await registerUser(createAgent())
    const agent = createAgent()
    const csrfToken = await getCsrfToken(agent)
    const auditCountBefore = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE action = 'LOGIN_RATE_LIMITED'`,
    )

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await agent
        .post('/api/auth/login')
        .set('X-CSRF-Token', csrfToken)
        .send({ email, password: 'incorrect-password' })
        .expect(401)
    }

    const limitedResponse = await agent
      .post('/api/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email, password: 'incorrect-password' })

    expect(limitedResponse.status).toBe(429)
    expect(limitedResponse.headers['retry-after']).toBeDefined()
    expect(limitedResponse.body.error.code).toBe('LOGIN_RATE_LIMITED')

    const auditCountAfter = await pool.query(
      `SELECT count(*)::integer AS count
      FROM audit_events
      WHERE action = 'LOGIN_RATE_LIMITED'`,
    )
    expect(auditCountAfter.rows[0].count - auditCountBefore.rows[0].count).toBe(1)
  })
})
