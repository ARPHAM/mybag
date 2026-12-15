import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { s3Client, BUCKET_NAME } from "@/lib/s3";
import { verifyToken } from "@/lib/auth";
import { RATE_LIMIT_PRESETS, enforceRateLimit } from "@/lib/rateLimit";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif"
]);
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024; // 6MB

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const decoded = await verifyToken(token, "access");
    if (!decoded || !decoded.userId) {
      return NextResponse.json({ error: "Invalid Token" }, { status: 401 });
    }

    const rateLimited = enforceRateLimit(RATE_LIMIT_PRESETS.s3Upload, decoded.userId);
    if (rateLimited) return rateLimited;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Dữ liệu JSON không hợp lệ" }, { status: 400 });
    }
    const { filename, contentType, base64Data } = body || {};

    const resolvedContentType = typeof contentType === "string" && contentType.trim()
      ? contentType.trim().toLowerCase()
      : "image/jpeg";
    if (!ALLOWED_IMAGE_TYPES.has(resolvedContentType)) {
      return NextResponse.json({ error: "Chỉ hỗ trợ định dạng ảnh JPEG, PNG, WEBP, GIF, AVIF" }, { status: 400 });
    }

    // Create a safe, unique filename scoped to the user in the temp folder
    const safeFilename = (typeof filename === "string" && filename ? filename : "upload.jpg")
      .replace(/[^a-zA-Z0-9.-]/g, "_")
      .replace(/\.{2,}/g, "_")
      .slice(0, 80);
    const uniqueFilename = `temp/${decoded.userId}-${Date.now()}-${safeFilename}`;
    const publicUrl = `https://${BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${uniqueFilename}`;

    // Server-side direct upload fallback (avoids browser S3 CORS issues)
    if (base64Data) {
      if (typeof base64Data !== "string" || base64Data.length > 9 * 1024 * 1024) {
        return NextResponse.json({ error: "Ảnh tải lên vượt quá giới hạn 6MB" }, { status: 400 });
      }
      const base64Clean = base64Data.replace(/^data:[^;]+;base64,/, "");
      const buffer = Buffer.from(base64Clean, "base64");
      if (buffer.byteLength > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: "Ảnh tải lên vượt quá giới hạn 6MB" }, { status: 400 });
      }
      if (!BUCKET_NAME) {
        return NextResponse.json({ publicUrl: base64Data });
      }
      try {
        await s3Client.send(
          new PutObjectCommand({
            Bucket: BUCKET_NAME,
            Key: uniqueFilename,
            Body: buffer,
            ContentType: resolvedContentType,
          })
        );
        return NextResponse.json({ publicUrl });
      } catch (s3Error) {
        console.error("Server S3 upload fallback failed, using inline data URI:", s3Error);
        return NextResponse.json({ publicUrl: base64Data });
      }
    }

    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: uniqueFilename,
      ContentType: resolvedContentType,
    });

    // Create a Presigned URL valid for 300 seconds
    const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });

    return NextResponse.json({ presignedUrl, publicUrl, contentType: resolvedContentType });
  } catch (error) {
    console.error("Error creating upload URL:", error);
    return NextResponse.json({ error: "Lỗi tạo URL upload" }, { status: 500 });
  }
}
