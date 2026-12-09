import { describe, expect, it, jest } from '@jest/globals'
import { appendAuditEvent } from '../src/services/audit-service.js'

describe('audit event input safety', () => {
  it('rejects secrets before issuing database writes', async () => {
    const client = { query: jest.fn() }

    await expect(appendAuditEvent(client, {
      action: 'LOGIN_SUCCESS',
      targetType: 'USER',
      metadata: { password: 'not-for-audit' },
    })).rejects.toThrow(/Sensitive fields/)

    expect(client.query).not.toHaveBeenCalled()
  })

  it('rejects unapproved metadata fields before issuing database writes', async () => {
    const client = { query: jest.fn() }

    await expect(appendAuditEvent(client, {
      action: 'LOGIN_SUCCESS',
      targetType: 'USER',
      metadata: { requestBody: 'untrusted input' },
    })).rejects.toThrow(/Sensitive fields/)

    expect(client.query).not.toHaveBeenCalled()
  })

  it('rejects audit actions that are not part of the application event set', async () => {
    const client = { query: jest.fn() }

    await expect(appendAuditEvent(client, {
      action: 'USER_SUPPLIED_ACTION',
      targetType: 'USER',
    })).rejects.toThrow(/not recognized/)

    expect(client.query).not.toHaveBeenCalled()
  })
})
