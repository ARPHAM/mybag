import { S3Client, DeleteObjectCommand, CopyObjectCommand } from '@aws-sdk/client-s3';

export const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'ap-southeast-2',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

export const BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME;

export async function deleteS3Object(key: string): Promise<boolean> {
  if (!BUCKET_NAME || !key) return false;
  try {
    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
      })
    );
    return true;
  } catch (error) {
    console.error(`Error deleting object ${key} from S3:`, error);
    return false;
  }
}

export async function copyS3Object(sourceKey: string, destKey: string): Promise<boolean> {
  if (!BUCKET_NAME || !sourceKey || !destKey) return false;
  try {
    const encodedSource = sourceKey.split('/').map(encodeURIComponent).join('/');
    await s3Client.send(
      new CopyObjectCommand({
        Bucket: BUCKET_NAME,
        CopySource: `${BUCKET_NAME}/${encodedSource}`,
        Key: destKey,
      })
    );
    return true;
  } catch (error) {
    console.error(`Error copying object from ${sourceKey} to ${destKey} in S3:`, error);
    return false;
  }
}

/**
 * Strictly validates that `rawUrl` points to this app's configured S3 bucket over HTTPS
 * AND that the object key is scoped to `userId` under one of `allowedPrefixes` (e.g. `temp/`).
 * Returns the normalized S3 object key if valid and owned by `userId`, otherwise `null`.
 */
export function extractOwnedS3Key(
  rawUrl: string,
  userId: string,
  allowedPrefixes: string[]
): string | null {
  if (!BUCKET_NAME || !rawUrl || !userId || typeof rawUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;

  const region = (process.env.AWS_REGION || 'ap-southeast-2').toLowerCase();
  const bucketLower = BUCKET_NAME.toLowerCase();
  const hostLower = parsed.hostname.toLowerCase();
  const allowedHosts = new Set([
    `${bucketLower}.s3.${region}.amazonaws.com`,
    `${bucketLower}.s3.amazonaws.com`,
  ]);
  if (!allowedHosts.has(hostLower)) return null;

  let key: string;
  try {
    key = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  } catch {
    return null;
  }

  if (!key || key.includes('..') || key.includes('\\') || /[\x00-\x1f]/.test(key)) {
    return null;
  }

  const matchedPrefix = allowedPrefixes.some((prefix) => key.startsWith(`${prefix}${userId}-`));
  if (!matchedPrefix) return null;

  return key;
}

/**
 * Checks if a URL is a valid our-bucket S3 URL (regardless of owner), useful for rejecting
 * attempts to reference another user's private `temp/` uploads.
 */
export function isAppS3Url(rawUrl: string): boolean {
  if (!BUCKET_NAME || !rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const region = (process.env.AWS_REGION || 'ap-southeast-2').toLowerCase();
    const bucketLower = BUCKET_NAME.toLowerCase();
    const hostLower = parsed.hostname.toLowerCase();
    return (
      hostLower === `${bucketLower}.s3.${region}.amazonaws.com` ||
      hostLower === `${bucketLower}.s3.amazonaws.com`
    );
  } catch {
    return false;
  }
}

/**
 * Rejects dangerous URL schemes (e.g. `javascript:`, `vbscript:`) for user-supplied image URLs.
 * Allows empty string, relative paths (`/image.png`), `https://`, `http://`, and `data:image/`.
 */
export function isSafeImageUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Safely fetches an image ONLY from this app's S3 bucket AND owned by `userId`,
 * enforcing a strict timeout, no redirects, and a byte-size ceiling to prevent SSRF & memory exhaustion.
 */
export async function fetchOwnedS3ImageAsDataUri(
  rawUrl: string,
  userId: string,
  allowedPrefixes: string[] = ['temp/'],
  options?: { timeoutMs?: number; maxBytes?: number }
): Promise<string | null> {
  const ownedKey = extractOwnedS3Key(rawUrl, userId, allowedPrefixes);
  if (!ownedKey) return null;

  const timeoutMs = options?.timeoutMs ?? 10_000;
  const maxBytes = options?.maxBytes ?? 8 * 1024 * 1024;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(rawUrl.trim(), {
      signal: controller.signal,
      redirect: 'error',
    });
    if (!res.ok) return null;

    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        return null;
      }
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > maxBytes) return null;

    const rawMime = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const mimeType = rawMime.startsWith('image/') ? rawMime : 'image/jpeg';
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    return `data:${mimeType};base64,${base64}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
