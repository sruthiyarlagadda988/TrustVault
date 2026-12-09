import { ZodError } from 'zod'
import { logSafeError } from '../utils/safe-error-log.js'

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function notFoundHandler(_request, response) {
  response.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    },
  })
}

export function errorHandler(error, _request, response, _next) {
  if (response.headersSent) {
    logSafeError('Request failed after the response began', error)
    response.destroy()
    return
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        code: 'INVALID_REQUEST',
        message: 'The request contains invalid input.',
        details: error.issues.map(({ path, message }) => ({
          path: path.join('.'),
          message,
        })),
      },
    })
    return
  }

  if (error instanceof HttpError) {
    response.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    })
    return
  }

  if (error?.name === 'MulterError') {
    const isSizeLimit = error.code === 'LIMIT_FILE_SIZE'
    response.status(isSizeLimit ? 413 : 400).json({
      error: {
        code: isSizeLimit ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
        message: isSizeLimit
          ? 'The document exceeds the 10 MB upload limit.'
          : 'The upload must contain one document and no additional fields.',
      },
    })
    return
  }

  if (error?.type === 'entity.parse.failed') {
    response.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'The request body must contain valid JSON.',
      },
    })
    return
  }

  if (error?.type === 'entity.too.large') {
    response.status(413).json({
      error: {
        code: 'REQUEST_TOO_LARGE',
        message: 'The request body exceeds the allowed size.',
      },
    })
    return
  }

  logSafeError('Unhandled request error', error)
  response.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred.',
    },
  })
}
