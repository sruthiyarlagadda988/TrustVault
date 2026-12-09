const safeCodePattern = /^[A-Z0-9_]{1,32}$/

export function logSafeError(context, error) {
  const code = typeof error?.code === 'string' && safeCodePattern.test(error.code)
    ? ` (${error.code})`
    : ''

  console.error(`${context}${code}.`)
}
