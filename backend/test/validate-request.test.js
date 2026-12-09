import { describe, expect, it } from '@jest/globals'
import { z } from 'zod'
import { validateRequest } from '../src/middleware/validate-request.js'

describe('validateRequest', () => {
  const schema = z.object({
    body: z.object({ email: z.string().email() }),
    params: z.object({}),
    query: z.object({}),
  })

  it('exposes parsed and validated request input', () => {
    const middleware = validateRequest(schema)
    const request = {
      body: { email: 'person@example.com' },
      params: {},
      query: {},
    }

    let forwardedError
    middleware(request, {}, (error) => {
      forwardedError = error
    })

    expect(forwardedError).toBeUndefined()
    expect(request.validated.body).toEqual({ email: 'person@example.com' })
  })

  it('forwards invalid input to centralized error handling', () => {
    const middleware = validateRequest(schema)
    const request = { body: { email: 'not-an-email' }, params: {}, query: {} }

    let forwardedError
    middleware(request, {}, (error) => {
      forwardedError = error
    })

    expect(forwardedError).toBeInstanceOf(z.ZodError)
    expect(request.validated).toBeUndefined()
  })
})
