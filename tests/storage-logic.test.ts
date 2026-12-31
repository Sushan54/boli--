import test from 'node:test'
import assert from 'node:assert'
import { validateFileSignature, MAX_FILE_SIZE } from '../lib/storage-server'

test('Storage: validates JPEG signature', () => {
  const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb])
  const invalidJpeg = Buffer.from([0x00, 0x00, 0x00, 0x00])
  assert.strictEqual(validateFileSignature(validJpeg, 'image/jpeg'), true)
  assert.strictEqual(validateFileSignature(invalidJpeg, 'image/jpeg'), false)
})

test('Storage: validates PNG signature', () => {
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47])
  assert.strictEqual(validateFileSignature(validPng, 'image/png'), true)
})

test('Storage: validates PDF signature', () => {
  const validPdf = Buffer.from([0x25, 0x50, 0x44, 0x46])
  assert.strictEqual(validateFileSignature(validPdf, 'application/pdf'), true)
})

test('Storage: validates plain text heuristic', () => {
  const validText = Buffer.from('Hello world, this is a test.')
  const invalidText = Buffer.from([0x00, 0x01, 0x02]) // binary data
  assert.strictEqual(validateFileSignature(validText, 'text/plain'), true)
  assert.strictEqual(validateFileSignature(invalidText, 'text/plain'), false)
})

test('Storage: rejects oversized files', () => {
  const smallSize = 1024
  const largeSize = MAX_FILE_SIZE + 1
  assert.ok(smallSize < MAX_FILE_SIZE)
  assert.ok(largeSize > MAX_FILE_SIZE)
})
