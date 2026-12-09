import { describe, expect, it } from '@jest/globals'
import { HttpError } from '../src/middleware/error-handler.js'
import { requireCsrf } from '../src/middleware/require-csrf.js'

describe('CSRF protection', () => {
  it('accepts a matching session token', () => {
    const request = {
      session: { csrfToken: 'a'.repeat(43) },
      get: () => 'a'.repeat(43),
    }
    let forwardedError

    requireCsrf(request, {}, (error) => {
      forwardedError = error
    })

    expect(forwardedError).toBeUndefined()
  })

  it('rejects missing and malformed tokens without throwing', () => {
    const request = {
      session: { csrfToken: 'a'.repeat(43) },
      get: () => 'é'.repeat(43),
    }
    let forwardedError

    requireCsrf(request, {}, (error) => {
      forwardedError = error
    })

    expect(forwardedError).toBeInstanceOf(HttpError)
    expect(forwardedError.code).toBe('CSRF_INVALID')
  })
})
