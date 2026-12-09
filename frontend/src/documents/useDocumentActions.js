import { useState } from 'react'
import { fetchDocumentBlob } from './api.js'

export function useDocumentActions() {
  const [activeDocumentAction, setActiveDocumentAction] = useState(null)
  const [documentActionError, setDocumentActionError] = useState('')

  async function viewDocument(document) {
    setDocumentActionError('')
    const documentId = document.documentId ?? document.id
    const viewer = window.open('about:blank', '_blank')
    if (!viewer) {
      setDocumentActionError('Your browser blocked the document window. Allow pop-ups and try again.')
      return
    }

    viewer.opener = null
    viewer.document.title = 'Opening private document'
    if (viewer.document.body) {
      viewer.document.body.textContent = 'Checking your access…'
    }

    setActiveDocumentAction({ id: documentId, action: 'view' })
    try {
      const blob = await fetchDocumentBlob(documentId, 'view')
      if (viewer.closed) {
        return
      }

      const blobUrl = URL.createObjectURL(blob)
      viewer.location.replace(blobUrl)
      const cleanupTimer = window.setInterval(() => {
        if (viewer.closed) {
          window.clearInterval(cleanupTimer)
          URL.revokeObjectURL(blobUrl)
        }
      }, 1000)
    } catch (error) {
      viewer.close()
      setDocumentActionError(error.message)
    } finally {
      setActiveDocumentAction(null)
    }
  }

  async function downloadDocument(document) {
    setDocumentActionError('')
    const documentId = document.documentId ?? document.id
    setActiveDocumentAction({ id: documentId, action: 'download' })
    try {
      const blob = await fetchDocumentBlob(documentId, 'download')
      const downloadLink = window.document.createElement('a')
      const blobUrl = URL.createObjectURL(blob)
      downloadLink.href = blobUrl
      downloadLink.download = document.name
      downloadLink.hidden = true
      window.document.body.append(downloadLink)
      downloadLink.click()
      downloadLink.remove()
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
    } catch (error) {
      setDocumentActionError(error.message)
    } finally {
      setActiveDocumentAction(null)
    }
  }

  return {
    activeDocumentAction,
    documentActionError,
    viewDocument,
    downloadDocument,
  }
}
