import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import { HttpError } from '../middleware/error-handler.js'

const formats = {
  '.pdf': { extension: '.pdf', mimeType: 'application/pdf' },
  '.doc': { extension: '.doc', mimeType: 'application/msword' },
  '.docx': {
    extension: '.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.txt': { extension: '.txt', mimeType: 'text/plain' },
}
const MAX_DOCX_XML_BYTES = 10 * 1024 * 1024

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1)
  }
  return crc >>> 0
})

export function sanitizeOriginalFilename(filename) {
  const basename = String(filename ?? '').replace(/\\/g, '/').split('/').pop() ?? ''
  const sanitized = basename.replace(/[\u0000-\u001f\u007f]/g, '').trim()

  if (!sanitized || sanitized.length > 255) {
    throw new HttpError(400, 'INVALID_FILENAME', 'Choose a document with a valid filename.')
  }

  return sanitized
}

export function getDocumentFormat(filename) {
  const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase()
  return formats[extension] ?? null
}

function checksumCrc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function extractZipEntries(buffer, targetNames) {
  const firstPossibleEnd = Math.max(0, buffer.length - 65_557)
  let endOffset = -1

  for (let offset = buffer.length - 22; offset >= firstPossibleEnd; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      const commentLength = buffer.readUInt16LE(offset + 20)
      if (offset + 22 + commentLength === buffer.length) {
        endOffset = offset
        break
      }
    }
  }

  if (endOffset < 0) {
    return null
  }

  const diskNumber = buffer.readUInt16LE(endOffset + 4)
  const centralDirectoryDisk = buffer.readUInt16LE(endOffset + 6)
  const entriesOnDisk = buffer.readUInt16LE(endOffset + 8)
  const entryCount = buffer.readUInt16LE(endOffset + 10)
  const centralSize = buffer.readUInt32LE(endOffset + 12)
  const centralOffset = buffer.readUInt32LE(endOffset + 16)
  const centralEnd = centralOffset + centralSize

  if (
    diskNumber !== 0
    || centralDirectoryDisk !== 0
    || entriesOnDisk !== entryCount
    || entryCount > 10_000
    || entryCount === 0xffff
    || centralSize === 0xffffffff
    || centralOffset === 0xffffffff
    || centralEnd > endOffset
  ) {
    return null
  }

  const foundEntries = new Map()
  let offset = centralOffset
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > centralEnd || buffer.readUInt32LE(offset) !== 0x02014b50) {
      return null
    }

    const flags = buffer.readUInt16LE(offset + 8)
    const compressionMethod = buffer.readUInt16LE(offset + 10)
    const expectedCrc = buffer.readUInt32LE(offset + 16)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const filenameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localHeaderOffset = buffer.readUInt32LE(offset + 42)
    const recordEnd = offset + 46 + filenameLength + extraLength + commentLength

    if (recordEnd > centralEnd) {
      return null
    }

    const entryName = buffer.toString('utf8', offset + 46, offset + 46 + filenameLength)
    if (targetNames.has(entryName)) {
      if (foundEntries.has(entryName)) {
        return null
      }

      if (
        (flags & 1) !== 0
        || ![0, 8].includes(compressionMethod)
        || uncompressedSize > MAX_DOCX_XML_BYTES
        || localHeaderOffset + 30 > centralOffset
        || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
      ) {
        return null
      }

      const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26)
      const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28)
      const dataOffset = localHeaderOffset + 30 + localNameLength + localExtraLength
      const dataEnd = dataOffset + compressedSize

      if (
        dataEnd > centralOffset
        || buffer.toString('utf8', localHeaderOffset + 30, localHeaderOffset + 30 + localNameLength) !== entryName
      ) {
        return null
      }

      try {
        const compressedData = buffer.subarray(dataOffset, dataEnd)
        const data = compressionMethod === 0
          ? Buffer.from(compressedData)
          : inflateRawSync(compressedData, { maxOutputLength: MAX_DOCX_XML_BYTES })

        if (data.length !== uncompressedSize || checksumCrc32(data) !== expectedCrc) {
          return null
        }

        foundEntries.set(entryName, data)
      } catch {
        return null
      }
    }

    offset = recordEnd
  }

  return offset === centralEnd ? foundEntries : null
}

function isValidDocx(buffer) {
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    return false
  }

  const entries = extractZipEntries(
    buffer,
    new Set(['[Content_Types].xml', 'word/document.xml']),
  )
  const contentTypes = entries?.get('[Content_Types].xml')
  const documentXml = entries?.get('word/document.xml')
  if (!contentTypes || !documentXml) {
    return false
  }

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const contentTypesText = decoder.decode(contentTypes)
    const documentText = decoder.decode(documentXml)
    return contentTypesText.includes(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    ) && /<(?:[A-Za-z0-9_]+:)?document(?:\s|>)/.test(documentText)
  } catch {
    return false
  }
}

function matchesFormat(buffer, extension) {
  if (extension === '.pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  }

  if (extension === '.doc') {
    const compoundFileSignature = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    return buffer.includes(compoundFileSignature)
      && buffer.includes(Buffer.from('WordDocument', 'utf16le'))
      && (
        buffer.includes(Buffer.from('0Table', 'utf16le'))
        || buffer.includes(Buffer.from('1Table', 'utf16le'))
      )
  }

  if (extension === '.docx') {
    return isValidDocx(buffer)
  }

  if (extension === '.txt') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
      return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)
    } catch {
      return false
    }
  }

  return false
}

export async function inspectUploadedDocument(file) {
  const originalFilename = sanitizeOriginalFilename(file.originalname)
  const format = getDocumentFormat(originalFilename)

  if (!format) {
    throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'Upload a PDF, DOC, DOCX, or TXT document.')
  }

  if (file.size === 0) {
    throw new HttpError(400, 'EMPTY_FILE', 'Empty documents cannot be uploaded.')
  }

  const contents = await readFile(file.path)
  if (!matchesFormat(contents, format.extension)) {
    throw new HttpError(
      415,
      'FILE_CONTENT_MISMATCH',
      'The document content does not match its filename type.',
    )
  }

  return {
    originalFilename,
    mimeType: format.mimeType,
    sizeBytes: file.size,
    checksumSha256: createHash('sha256').update(contents).digest('hex'),
  }
}
