import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from '@jest/globals'
import { inspectUploadedDocument, sanitizeOriginalFilename } from '../src/services/document-format.js'

let temporaryDirectory

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function createDocxArchive() {
  const entries = [
    [
      '[Content_Types].xml',
      '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    ['word/document.xml', '<w:document xmlns:w="urn:test"/>'],
  ]
  const localRecords = []
  const centralRecords = []
  let localOffset = 0

  for (const [filename, value] of entries) {
    const name = Buffer.from(filename)
    const data = Buffer.from(value)
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    const localRecord = Buffer.concat([local, name, data])
    localRecords.push(localRecord)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(localOffset, 42)
    centralRecords.push(Buffer.concat([central, name]))
    localOffset += localRecord.length
  }

  const centralDirectory = Buffer.concat(centralRecords)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(localOffset, 16)
  return Buffer.concat([...localRecords, centralDirectory, end])
}

async function inspect(name, contents) {
  temporaryDirectory ??= await mkdtemp(path.join(os.tmpdir(), 'trustvault-document-'))
  const filePath = path.join(temporaryDirectory, 'random-upload.blob')
  await writeFile(filePath, contents)
  return inspectUploadedDocument({
    originalname: name,
    path: filePath,
    size: contents.length,
  })
}

afterEach(async () => {
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true })
    temporaryDirectory = undefined
  }
})

describe('document file validation', () => {
  it('removes path components from user-visible filenames', () => {
    expect(sanitizeOriginalFilename('C:\\private\\report.txt')).toBe('report.txt')
    expect(sanitizeOriginalFilename('../report.txt')).toBe('report.txt')
  })

  it('accepts a PDF by its file signature and computes a checksum', async () => {
    const contents = Buffer.from('%PDF-1.7\nprivate content')
    const result = await inspect('report.pdf', contents)

    expect(result).toMatchObject({
      originalFilename: 'report.pdf',
      mimeType: 'application/pdf',
      sizeBytes: contents.length,
    })
    expect(result.checksumSha256).toMatch(/^[a-f0-9]{64}$/)
  })

  it('accepts a DOCX only when its archive contains Word document parts', async () => {
    const result = await inspect('report.docx', createDocxArchive())

    expect(result.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
  })

  it('rejects renamed binary content and empty documents', async () => {
    await expect(inspect('renamed.pdf', Buffer.from('not a PDF')))
      .rejects.toMatchObject({ status: 415, code: 'FILE_CONTENT_MISMATCH' })
    await expect(inspect('empty.txt', Buffer.alloc(0)))
      .rejects.toMatchObject({ status: 400, code: 'EMPTY_FILE' })
  })
})
