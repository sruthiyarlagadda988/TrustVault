import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

const password = 'Ab3!xy'

async function registerAndSignIn(page, fullName, email) {
  await page.goto('/register')
  await page.getByLabel('Full name').fill(fullName)
  await page.getByLabel('Email address').fill(email)
  const passwordInput = page.getByLabel('Password', { exact: true })
  await expect(passwordInput).toHaveAttribute('minlength', '6')
  await expect(page.locator('#password-hint'))
    .toHaveText('Password must be at least 6 characters. Maximum 128 characters.')
  await passwordInput.fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: `Welcome, ${fullName}.` })).toBeVisible()
}

async function requestStatus(page, path) {
  return page.evaluate(async (requestPath) => {
    const response = await fetch(requestPath, { credentials: 'same-origin' })
    return response.status
  }, path)
}

async function deleteStatus(page, documentId) {
  return page.evaluate(async (id) => {
    const csrfResponse = await fetch('/api/auth/csrf', { credentials: 'same-origin' })
    const { csrfToken } = await csrfResponse.json()
    const response = await fetch(`/api/documents/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': csrfToken },
    })
    return response.status
  }, documentId)
}

test('two users can share, use permissions, revoke, audit, delete, and sign out', async ({ browser }) => {
  const suffix = randomUUID()
  const ownerEmail = `owner-${suffix}@example.test`
  const recipientEmail = `recipient-${suffix}@example.test`
  const filename = `e2e-${suffix}.txt`
  const ownerPage = await browser.newPage()
  const recipientPage = await browser.newPage()

  try {
    await registerAndSignIn(ownerPage, 'E2E Owner', ownerEmail)
    await registerAndSignIn(recipientPage, 'E2E Recipient', recipientEmail)
    expect(await ownerPage.evaluate(() => localStorage.length)).toBe(0)
    expect(await recipientPage.evaluate(() => localStorage.length)).toBe(0)
    await expect(ownerPage.locator('.activity-list li').first()).toBeVisible()

    await ownerPage.setViewportSize({ width: 390, height: 844 })
    await expect(ownerPage.getByRole('navigation', { name: 'Primary navigation' }))
      .toBeVisible()
    expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390)
    await ownerPage.setViewportSize({ width: 1280, height: 800 })

    await ownerPage.route('**/api/documents/my-documents', (route) => route.abort())
    await ownerPage.getByRole('link', { name: 'My documents' }).click()
    await expect(ownerPage.getByRole('alert')).toContainText(
      'Your documents could not be loaded.',
    )
    await expect(ownerPage.getByRole('heading', { name: 'Your library is ready' }))
      .toHaveCount(0)
    await ownerPage.unroute('**/api/documents/my-documents')
    await ownerPage.getByRole('button', { name: 'Try again' }).click()
    await expect(ownerPage.getByRole('heading', { name: 'Your library is ready' }))
      .toBeVisible()

    const uploadResponsePromise = ownerPage.waitForResponse((response) => (
      response.url().includes('/api/documents/upload')
      && response.request().method() === 'POST'
    ))
    await ownerPage.locator('#document-file').setInputFiles({
      name: filename,
      mimeType: 'text/plain',
      buffer: Buffer.from('TrustVault browser integration test document.\n'),
    })
    await ownerPage.getByRole('button', { name: 'Upload privately' }).click()
    const uploadResponse = await uploadResponsePromise
    expect(uploadResponse.status()).toBe(201)
    const { document } = await uploadResponse.json()
    const documentId = document.id
    const ownerDocumentRow = ownerPage.getByRole('row').filter({ hasText: filename })
    await expect(ownerDocumentRow).toBeVisible()

    expect(await requestStatus(
      recipientPage,
      `/api/documents/${documentId}/view`,
    )).toBe(404)
    expect(await requestStatus(
      recipientPage,
      `/api/documents/${documentId}/download`,
    )).toBe(404)
    expect(await deleteStatus(recipientPage, documentId)).toBe(404)

    await ownerDocumentRow.getByRole('button', { name: 'Share' }).click()
    await ownerPage.getByLabel('Recipient email').fill(recipientEmail)
    await ownerPage.locator('#share-permission').selectOption('DOWNLOAD')
    await ownerPage.getByRole('button', { name: 'Share document' }).click()
    await expect(ownerPage.getByText(
      `Shared with ${recipientEmail} using DOWNLOAD permission.`,
    )).toBeVisible()

    await recipientPage.getByRole('link', { name: 'Shared with me' }).click()
    const recipientDocumentRow = recipientPage.getByRole('row').filter({ hasText: filename })
    await expect(recipientDocumentRow).toContainText('DOWNLOAD')
    const viewResponsePromise = recipientPage.waitForResponse((response) => (
      response.url().endsWith(`/api/documents/${documentId}/view`)
    ))
    const viewerPromise = recipientPage.waitForEvent('popup')
    await recipientDocumentRow.getByRole('button', { name: 'View' }).click()
    const [viewResponse, viewer] = await Promise.all([viewResponsePromise, viewerPromise])
    expect(viewResponse.status()).toBe(200)
    await expect.poll(() => viewer.url()).toContain('blob:')

    const downloadButton = recipientDocumentRow.getByRole('button', { name: 'Download' })
    await expect(downloadButton).toBeEnabled()
    const downloadResponsePromise = recipientPage.waitForResponse((response) => (
      response.url().endsWith(`/api/documents/${documentId}/download`)
    ))
    const downloadPromise = recipientPage.waitForEvent('download')
    await downloadButton.click()
    const downloadResponse = await downloadResponsePromise
    const download = await downloadPromise
    expect(downloadResponse.status()).toBe(200)
    expect(download.suggestedFilename()).toBe(filename)

    await ownerDocumentRow.getByRole('button', { name: 'Share' }).click()
    const permissionControl = ownerPage.getByRole('combobox', {
      name: `Permission for ${recipientEmail}`,
    })
    await permissionControl.selectOption('VIEW')
    await ownerPage.getByRole('button', { name: 'Save' }).click()
    await expect(ownerPage.getByText(`Permission updated for ${recipientEmail}.`))
      .toBeVisible()

    await recipientPage.getByRole('button', { name: 'Refresh access' }).click()
    await expect(recipientDocumentRow).toContainText('VIEW')
    await expect(recipientDocumentRow.getByRole('button', { name: 'Download' })).toHaveCount(0)
    expect(await requestStatus(
      recipientPage,
      `/api/documents/${documentId}/download`,
    )).toBe(403)

    const confirmation = ownerPage.waitForEvent('dialog')
      .then((dialog) => dialog.accept())
    await ownerPage.getByRole('button', { name: 'Revoke access' }).click()
    await confirmation
    await expect(ownerPage.getByText(`Access revoked for ${recipientEmail}.`))
      .toBeVisible()

    await recipientPage.getByRole('button', { name: 'Refresh access' }).click()
    await expect(recipientPage.getByRole('row').filter({ hasText: filename })).toHaveCount(0)
    expect(await requestStatus(
      recipientPage,
      `/api/documents/${documentId}/view`,
    )).toBe(404)
    expect(await requestStatus(
      recipientPage,
      `/api/documents/${documentId}/download`,
    )).toBe(404)

    await ownerPage.getByRole('link', { name: 'Audit trail' }).click()
    await ownerPage.getByLabel('Document ID').fill(documentId)
    await ownerPage.getByRole('button', { name: 'Apply filters' }).click()
    await expect(ownerPage.getByRole('row').filter({ hasText: 'DOCUMENT_UPLOAD' })).toBeVisible()
    await expect(ownerPage.getByRole('row').filter({ hasText: 'DOCUMENT_ACCESS_REVOKED' })).toBeVisible()

    await recipientPage.getByRole('link', { name: 'Audit trail' }).click()
    await recipientPage.getByLabel('Document ID').fill(documentId)
    await recipientPage.getByLabel('Action').selectOption('DOCUMENT_UPLOAD')
    await recipientPage.getByRole('button', { name: 'Apply filters' }).click()
    await expect(recipientPage.getByText('No authorized audit events match these filters.'))
      .toBeVisible()

    const recipientCsrfResponse = await recipientPage.evaluate(async () => {
      const csrfResponse = await fetch('/api/auth/csrf', { credentials: 'same-origin' })
      const { csrfToken } = await csrfResponse.json()
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-CSRF-Token': csrfToken },
      })
      return response.status
    })
    expect(recipientCsrfResponse).toBe(204)
    await recipientPage.getByRole('link', { name: 'My documents' }).click()
    await expect(recipientPage.getByText(
      'Your session expired. Sign in again to continue.',
    )).toBeVisible()

    await ownerPage.getByRole('link', { name: 'My documents' }).click()
    const deleteConfirmation = ownerPage.waitForEvent('dialog')
      .then((dialog) => dialog.accept())
    await ownerPage.getByRole('row').filter({ hasText: filename })
      .getByRole('button', { name: 'Delete' }).click()
    await deleteConfirmation
    await expect(ownerPage.getByText('Document was deleted.')).toBeVisible()
    await expect(ownerPage.getByRole('row').filter({ hasText: filename })).toHaveCount(0)

    await ownerPage.getByRole('link', { name: 'Audit trail' }).click()
    await ownerPage.getByLabel('Document ID').fill(documentId)
    await ownerPage.getByLabel('Action').selectOption('DOCUMENT_DELETED')
    await ownerPage.getByRole('button', { name: 'Apply filters' }).click()
    await expect(ownerPage.getByRole('row').filter({ hasText: 'DOCUMENT_DELETED' })).toBeVisible()

    await ownerPage.getByRole('link', { name: 'Overview', exact: true }).click()
    await expect(ownerPage.getByText('DOCUMENT DELETED')).toBeVisible()
    await expect(ownerPage.locator('.activity-list').getByText(filename).first())
      .toBeVisible()

    await ownerPage.getByRole('button', { name: 'Sign out' }).click()
    await expect(ownerPage.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    expect(await requestStatus(ownerPage, '/api/documents/my-documents')).toBe(401)
  } finally {
    await ownerPage.close()
    await recipientPage.close()
  }
})

test('user can sign in again after session expiry without reloading', async ({ page }) => {
  const email = `expired-session-${randomUUID()}@example.test`

  await registerAndSignIn(page, 'Session Recovery User', email)
  const logoutStatus = await page.evaluate(async () => {
    const csrfResponse = await fetch('/api/auth/csrf', { credentials: 'same-origin' })
    const { csrfToken } = await csrfResponse.json()
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': csrfToken },
    })
    return response.status
  })
  expect(logoutStatus).toBe(204)

  let csrfRefreshRequests = 0
  await page.route('**/api/auth/csrf', (route) => {
    csrfRefreshRequests += 1
    return route.abort()
  })
  await page.getByRole('link', { name: 'My documents' }).click()
  await expect(page.getByText('Your session expired. Sign in again to continue.'))
    .toBeVisible()
  await expect(page.getByRole('alert')).toContainText(
    'TrustVault could not renew your security token.',
  )
  expect(csrfRefreshRequests).toBe(1)
  await page.unroute('**/api/auth/csrf')

  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', {
    name: 'Welcome, Session Recovery User.',
  })).toBeVisible()
})
