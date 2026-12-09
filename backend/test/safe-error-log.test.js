import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { errorHandler } from '../src/middleware/error-handler.js'
import { logSafeError } from '../src/utils/safe-error-log.js'

describe('safe error logging', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('omits error messages and stacks that may contain private paths or secrets', () => {
    const writeLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    const error = Object.assign(
      new Error('failed at C:\\private\\storage\\document.blob with session=secret'),
      { code: 'ENOENT' },
    )

    logSafeError('Document access failed', error)

    expect(writeLog).toHaveBeenCalledWith('Document access failed (ENOENT).')
    expect(writeLog.mock.calls.flat().join(' '))
      .not.toMatch(/private|storage|document\.blob|session=secret/)
  })

  it('omits error codes outside the safe identifier format', () => {
    const writeLog = jest.spyOn(console, 'error').mockImplementation(() => {})

    logSafeError('Request failed', { code: 'C:\\private\\path' })

    expect(writeLog).toHaveBeenCalledWith('Request failed.')
  })

  it('returns a generic server error without logging private exception details', () => {
    const writeLog = jest.spyOn(console, 'error').mockImplementation(() => {})
    const response = {
      headersSent: false,
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    }

    errorHandler(
      new Error('failed at C:\\private\\storage\\document.blob with password'),
      {},
      response,
      jest.fn(),
    )

    expect(response.status).toHaveBeenCalledWith(500)
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    })
    expect(writeLog).toHaveBeenCalledWith('Unhandled request error.')
    expect(writeLog.mock.calls.flat().join(' '))
      .not.toMatch(/private|storage|document\.blob|password/)
  })
})
