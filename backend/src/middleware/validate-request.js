export function validateRequest(schema) {
  return function requestValidator(request, _response, next) {
    const result = schema.safeParse({
      body: request.body,
      params: request.params,
      query: request.query,
    })

    if (!result.success) {
      next(result.error)
      return
    }

    request.validated = result.data
    next()
  }
}
