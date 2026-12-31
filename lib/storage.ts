import { S3Client } from '@aws-sdk/client-s3';

export const s3 = new S3Client({
  endpoint: process.env.NEON_STORAGE_ENDPOINT,
  region: 'us-east-1',
  credentials: {
    accessKeyId: process.env.NEON_STORAGE_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.NEON_STORAGE_SECRET_ACCESS_KEY || '',
  },
});
