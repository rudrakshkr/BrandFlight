import { v2 as cloudinary } from "cloudinary";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
function configureStorage() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary credentials are not configured.");
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
}
export async function removeBrandLogo(publicId: string) {
  configureStorage();
  await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
}
export async function uploadImage(buffer: Buffer, folder: "campaign-images" | "approved-brand-assets") {
  configureStorage();
  return new Promise<{ secureUrl: string; publicId: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "brandflight/" + folder,
        timeout: 20000,
        resource_type: "image",
        use_filename: false,
        unique_filename: true,
        overwrite: false,
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result?.secure_url || !result.public_id) {
          return reject(new Error("Cloudinary returned no asset URL or public ID."));
        }

        resolve({
          secureUrl: result.secure_url,
          publicId: result.public_id,
        });
      },
    );

    stream.once("error", reject);
    stream.end(buffer);
  });
}

export async function downloadCloudinaryImage(secureUrl: string): Promise<Buffer> {
  const url = new URL(secureUrl);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "res.cloudinary.com" ||
    !url.pathname.includes("/image/upload/")
  ) {
    throw new Error("The saved campaign image is not a trusted Cloudinary image URL.");
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  if (!response.ok || !response.body) {
    throw new Error("Unable to retrieve the saved campaign image from Cloudinary.");
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_IMAGE_BYTES) {
    await response.body.cancel();
    throw new Error("The saved campaign image exceeds the 5 MB audit limit.");
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw new Error("The saved campaign image exceeds the 5 MB audit limit.");
    }
    chunks.push(Buffer.from(value));
  }

  if (total === 0) throw new Error("The saved campaign image is empty.");
  return Buffer.concat(chunks, total);
}
