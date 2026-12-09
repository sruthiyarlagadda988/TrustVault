import { apiRequest, notifySessionExpired } from '../auth/api.js'

export function getMyDocuments() {
  return apiRequest('/api/documents/my-documents')
}

export function getSharedDocuments() {
  return apiRequest('/api/documents/shared-with-me')
}

export function deleteDocument(documentId, csrfToken) {
  return apiRequest(`/api/documents/${encodeURIComponent(documentId)}`, {
    method: 'DELETE',
    csrfToken,
  })
}

export function getDocumentShares(documentId) {
  return apiRequest(`/api/documents/${encodeURIComponent(documentId)}/shares`)
}

export function createDocumentShare(documentId, recipientEmail, permission, csrfToken) {
  return apiRequest(`/api/documents/${encodeURIComponent(documentId)}/share`, {
    method: 'POST',
    body: { recipientEmail, permission },
    csrfToken,
  })
}

export function updateDocumentSharePermission(shareId, permission, csrfToken) {
  return apiRequest(`/api/shares/${encodeURIComponent(shareId)}/permission`, {
    method: 'PATCH',
    body: { permission },
    csrfToken,
  })
}

export function revokeDocumentShare(shareId, csrfToken) {
  return apiRequest(`/api/shares/${encodeURIComponent(shareId)}`, {
    method: 'DELETE',
    csrfToken,
  })
}

export function uploadDocument(file, csrfToken, onProgress) {
  return new Promise((resolve, reject) => {
    const body = new FormData()
    body.append('document', file)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/documents/upload')
    xhr.setRequestHeader('X-CSRF-Token', csrfToken)
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    })
    xhr.addEventListener('load', () => {
      let payload
      try {
        payload = JSON.parse(xhr.responseText)
      } catch {
        reject(new Error('The server returned an unreadable response.'))
        return
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        if (xhr.status === 401) {
          notifySessionExpired()
        }
        reject(new Error(payload?.error?.message ?? 'The document could not be uploaded.'))
        return
      }

      resolve(payload.document)
    })
    xhr.addEventListener('error', () => {
      reject(new Error('The upload could not reach the server. Check your connection and try again.'))
    })
    xhr.addEventListener('abort', () => {
      reject(new Error('The upload was cancelled.'))
    })
    xhr.send(body)
  })
}

export async function fetchDocumentBlob(documentId, action) {
  let response
  try {
    response = await fetch(
      `/api/documents/${encodeURIComponent(documentId)}/${action}`,
      { credentials: 'same-origin' },
    )
  } catch {
    throw new Error('The document could not be reached. Check your connection and try again.')
  }

  if (!response.ok) {
    if (response.status === 401) {
      notifySessionExpired()
    }
    let payload
    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (response.status === 401) {
      throw new Error('Your sign-in has expired. Sign in again to access this document.')
    }
    if (response.status === 403) {
      throw new Error(payload?.error?.message ?? 'You do not have permission to access this document.')
    }
    if (response.status === 404) {
      throw new Error('This document is no longer available.')
    }
    throw new Error(payload?.error?.message ?? 'The document could not be opened.')
  }

  try {
    return await response.blob()
  } catch {
    throw new Error('The document response could not be read. Please try again.')
  }
}
