import { describe, expect, it } from '@jest/globals'
import { hashPassword, verifyPassword } from '../src/services/password-service.js'

describe('password hashing', () => {
  it('stores an Argon2id hash and verifies only the matching password', async () => {
    const password = 'a-long-and-unique-test-password'
    const passwordHash = await hashPassword(password)

    expect(passwordHash).toMatch(/^\$argon2id\$/)
    expect(passwordHash).not.toContain(password)
    await expect(verifyPassword(passwordHash, password)).resolves.toBe(true)
    await expect(verifyPassword(passwordHash, 'a-different-password')).resolves.toBe(false)
  })
})
