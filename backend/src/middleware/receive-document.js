import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import multer from 'multer'
import { config } from '../config.js'
import { getDocumentFormat, sanitizeOriginalFilename } from '../services/document-format.js'
import { HttpError } from './error-handler.js'

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024

const storage = multer.diskStorage({
  destination(_request, _file, callback) {
    mkdir(config.privateStorageDirectory, { recursive: true, mode: 0o700 })
      .then(() => callback(null, config.privateStorageDirectory))
      .catch(callback)
  },
  filename(_request, _file, callback) {
    callback(null, `${randomUUID()}.blob`)
  },
})

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_DOCUMENT_SIZE_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter(_request, file, callback) {
    try {
      const filename = sanitizeOriginalFilename(file.originalname)
      if (!getDocumentFormat(filename)) {
        callback(new HttpError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          'Upload a PDF, DOC, DOCX, or TXT document.',
        ))
        return
      }

      callback(null, true)
    } catch (error) {
      callback(error)
    }
  },
})

export const receiveDocument = upload.single('document')
