import { randomUUID } from 'node:crypto'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals'
import { config } from '../src/config.js'
import {
  openPrivateDocument,
  removePrivateDocument,
} from '../src/services/private-storage-service.js'

let temporaryDirectory
let originalStorageDirectory

beforeEach(async () => {
  originalStorageDirectory = config.privateStorageDirectory
  temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'trustvault-private-storage-'))
  config.privateStorageDirectory = temporaryDirectory
})

afterEach(async () => {
  config.privateStorageDirectory = originalStorageDirectory
  await rm(temporaryDirectory, { recursive: true, force: true })
})

describe('private document storage', () => {
  it('opens only a random storage filename and streams the expected bytes', async () => {
    const storageKey = `${randomUUID()}.blob`
    const contents = Buffer.from('%PDF-1.7\nprivate bytes')
    await mkdir(temporaryDirectory, { recursive: true })
    await writeFile(path.join(temporaryDirectory, storageKey), contents)

    const opened = await openPrivateDocument(storageKey, contents.length)
    const chunks = []
    for await (const chunk of opened.stream) {
      chunks.push(chunk)
    }

    expect(opened.size).toBe(contents.length)
    expect(Buffer.concat(chunks).equals(contents)).toBe(true)
  })

  it('rejects path traversal and storage keys that are not generated filenames', async () => {
    await expect(openPrivateDocument('../private.pdf', 1))
      .rejects.toMatchObject({ status: 404, code: 'DOCUMENT_NOT_FOUND' })
  })

  it('does not open a file whose size differs from the database metadata', async () => {
    const storageKey = `${randomUUID()}.blob`
    await writeFile(path.join(temporaryDirectory, storageKey), 'unexpected-size')

    await expect(openPrivateDocument(storageKey, 1))
      .rejects.toMatchObject({ status: 404, code: 'DOCUMENT_NOT_FOUND' })
  })

  it('removes only a generated private blob and tolerates a missing blob', async () => {
    const storageKey = `${randomUUID()}.blob`
    const filePath = path.join(temporaryDirectory, storageKey)
    await writeFile(filePath, 'private bytes')

    await removePrivateDocument(storageKey)
    await expect(access(filePath)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(removePrivateDocument(storageKey)).resolves.toBeUndefined()
    await expect(removePrivateDocument('../private.pdf'))
      .rejects.toMatchObject({ status: 404, code: 'DOCUMENT_NOT_FOUND' })
  })
})
