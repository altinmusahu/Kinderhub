import "server-only"
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

// Private Railway Storage Bucket (S3-compatible). Read only: the app just signs download links.

const REQUIRED = [
  "RAILWAY_BUCKET_NAME",
  "RAILWAY_BUCKET_ENDPOINT",
  "RAILWAY_BUCKET_REGION",
  "RAILWAY_BUCKET_ACCESS_KEY_ID",
  "RAILWAY_BUCKET_SECRET_ACCESS_KEY",
] as const

type Bucket = { client: S3Client; name: string }

let bucket: Bucket | null = null

/** Created on first use, so a missing variable fails that request (names only in the error), not the build. */
function getBucket(): Bucket {
  if (bucket) return bucket
  const missing = REQUIRED.filter((name) => !process.env[name])
  if (missing.length) throw new Error(`Railway bucket is not configured. Missing: ${missing.join(", ")}`)
  const env = Object.fromEntries(REQUIRED.map((name) => [name, process.env[name]])) as Record<(typeof REQUIRED)[number], string>
  bucket = {
    name: env.RAILWAY_BUCKET_NAME,
    client: new S3Client({
      endpoint: env.RAILWAY_BUCKET_ENDPOINT,
      region: env.RAILWAY_BUCKET_REGION,
      forcePathStyle: process.env.RAILWAY_BUCKET_FORCE_PATH_STYLE === "true",
      // Keep AWS-only checksum parameters out of the signed URL.
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: env.RAILWAY_BUCKET_ACCESS_KEY_ID,
        secretAccessKey: env.RAILWAY_BUCKET_SECRET_ACCESS_KEY,
      },
    }),
  }
  return bucket
}

/** Temporary download URL for one object. The key must come from server code, never from the client. */
export async function presignedGetUrl(key: string, opts: { expiresInSeconds: number; contentType: string }): Promise<string> {
  const { client, name } = getBucket()
  return getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: name, Key: key, ResponseContentType: opts.contentType }),
    { expiresIn: opts.expiresInSeconds },
  )
}
