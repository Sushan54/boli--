import test from 'node:test'
import assert from 'node:assert'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { s3 } from '../lib/storage'

test('Neon Object Storage client is configured', () => {
  assert.ok(s3, 'S3 client should be defined')
})

// To run a real upload test:
// 1. Fill in NEON_STORAGE_ENDPOINT, NEON_STORAGE_ACCESS_KEY_ID, NEON_STORAGE_SECRET_ACCESS_KEY, NEON_STORAGE_BUCKET_NAME in .env
// 2. Run: npx tsx tests/storage.test.ts
if (process.env.NEON_STORAGE_ENDPOINT && process.env.NEON_STORAGE_ACCESS_KEY_ID) {
  test('real file upload to Neon Object Storage', async () => {
    const bucketName = process.env.NEON_STORAGE_BUCKET_NAME || 'test-bucket'
    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: 'test-upload.txt',
      Body: 'Hello from BOLI AI test suite!',
    })
    const response = await s3.send(command)
    assert.strictEqual(response.$metadata.httpStatusCode, 200)
  })
}
