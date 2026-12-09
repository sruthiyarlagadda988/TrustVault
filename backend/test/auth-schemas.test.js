import { describe, expect, it } from '@jest/globals'
import { loginRequestSchema, registrationRequestSchema } from '../src/validators/auth-schemas.js'

const requestBase = {
  params: {},
  query: {},
}

describe('authentication request validation', () => {
  it('normalizes email addresses before they reach the database', () => {
    const result = loginRequestSchema.safeParse({
      ...requestBase,
      body: { email: '  Person@Example.com ', password: 'passphrase' },
    })

    expect(result.success).toBe(true)
    expect(result.data.body.email).toBe('person@example.com')
  })

  it('rejects invalid email addresses', () => {
    const result = registrationRequestSchema.safeParse({
      ...requestBase,
      body: {
        fullName: 'Test User',
        email: 'invalid',
        password: 'abc123',
        confirmPassword: 'abc123',
      },
    })

    expect(result.success).toBe(false)
    expect(result.error.issues.map(({ path }) => path.join('.'))).toContain('body.email')
  })

  it('accepts a registration password of exactly six characters', () => {
    const result = registrationRequestSchema.safeParse({
      ...requestBase,
      body: {
        fullName: 'Test User',
        email: 'test@example.com',
        password: 'abc123',
        confirmPassword: 'abc123',
      },
    })

    expect(result.success).toBe(true)
  })

  it('rejects registration passwords shorter than six characters', () => {
    const result = registrationRequestSchema.safeParse({
      ...requestBase,
      body: {
        fullName: 'Test User',
        email: 'test@example.com',
        password: 'abc12',
        confirmPassword: 'abc12',
      },
    })

    expect(result.success).toBe(false)
    expect(result.error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ['body', 'password'],
          message: 'Password must be at least 6 characters.',
        }),
      ]),
    )
  })

  it('requires password confirmation to match', () => {
    const result = registrationRequestSchema.safeParse({
      ...requestBase,
      body: {
        fullName: 'Test User',
        email: 'test@example.com',
        password: 'a-valid-long-password',
        confirmPassword: 'a-different-long-password',
      },
    })

    expect(result.success).toBe(false)
    expect(result.error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ['body', 'confirmPassword'] }),
      ]),
    )
  })
})
