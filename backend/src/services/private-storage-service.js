import { constants } from 'node:fs'
import { lstat, open, unlink } from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config.js'
import { HttpError } from '../middleware/error-handler.js'
import { logSafeError } from '../utils/safe-error-log.js'

const storageKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.blob$/

function getPrivateFilePath(storageKey) {
  if (!storageKeyPattern.test(storageKey)) {
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
  }

  const storageDirectory = path.resolve(config.privateStorageDirectory)
  const filePath = path.resolve(storageDirectory, storageKey)
  if (path.dirname(filePath) !== storageDirectory) {
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
  }

  return { storageDirectory, filePath }
}

export async function openPrivateDocument(storageKey, expectedSize) {
  const { storageDirectory, filePath } = getPrivateFilePath(storageKey)

  let fileHandle
  try {
    const storageEntry = await lstat(storageDirectory)
    if (!storageEntry.isDirectory() || storageEntry.isSymbolicLink()) {
      throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
    }

    const fileEntry = await lstat(filePath)
    if (!fileEntry.isFile() || fileEntry.isSymbolicLink()) {
      throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
    }

    const noFollow = constants.O_NOFOLLOW || 0
    fileHandle = await open(filePath, constants.O_RDONLY | noFollow)
    const fileInfo = await fileHandle.stat()
    if (!fileInfo.isFile() || fileInfo.size !== expectedSize) {
      throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
    }

    const stream = fileHandle.createReadStream({ autoClose: true })
    fileHandle = null
    return { stream, size: fileInfo.size }
  } catch (error) {
    if (fileHandle) {
      await fileHandle.close().catch((closeError) => {
        logSafeError('Failed to close a private document after a read error', closeError)
      })
    }

    if (error instanceof HttpError) {
      throw error
    }

    if (error?.code === 'ENOENT' || error?.code === 'ELOOP') {
      throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'The document was not found.')
    }

    throw error
  }
}

export async function removePrivateDocument(storageKey) {
  const { storageDirectory, filePath } = getPrivateFilePath(storageKey)
  const storageEntry = await lstat(storageDirectory)
  if (!storageEntry.isDirectory() || storageEntry.isSymbolicLink()) {
    throw new Error('The private storage directory is unavailable.')
  }

  try {
    const fileEntry = await lstat(filePath)
    if (!fileEntry.isFile() || fileEntry.isSymbolicLink()) {
      throw new Error('The private document is not a regular file.')
    }

    await unlink(filePath)
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw error
    }
  }
}
