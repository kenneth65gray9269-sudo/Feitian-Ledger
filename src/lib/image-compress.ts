/**
 * Compresses and resizes an uploaded image file (camera photo, passport, ID card, avatar)
 * into a compact Base64 Data URL (~100–280 KB) so high-resolution smartphone photos
 * (5–20 MB) upload and persist to PostgreSQL reliably without size errors or truncation.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.82,
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });

  if (typeof document === "undefined" || !rawDataUrl.startsWith("data:image/")) {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image decode failed"));
      el.src = rawDataUrl;
    });

    const width = img.naturalWidth || img.width || 800;
    const height = img.naturalHeight || img.height || 600;
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawDataUrl;

    ctx.fillStyle = "#0b111c";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressed = canvas.toDataURL("image/jpeg", quality);
    return compressed && compressed.length > 64 ? compressed : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}
