import sharp from "sharp";

type ColorBin = {
  count: number;
  r: number;
  g: number;
  b: number;
};

export async function extractDominantColors(buffer: Buffer): Promise<string[]> {
  const { data, info } = await sharp(buffer, {
    limitInputPixels: 40_000_000,
  })
    .rotate()
    .toColourspace("srgb")
    .resize({ width: 64, height: 64, fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bins = new Map<string, ColorBin>();

  // A transparent background has no brand color. Weight edge pixels by opacity.
  let visible = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const weight = data[i + 3] / 255;
    if (!weight) continue;
    visible += weight;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;

    // Group nearby RGB values to reduce sensitivity to antialiasing and noise.
    const key = `${Math.floor(r / 32)}-${Math.floor(g / 32)}-${Math.floor(b / 32)}`;
    const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };

    bin.count += weight;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
    bins.set(key, bin);
  }

  return (
    [...bins.values()]
      .sort((a, b) => b.count - a.count)
      // Ignore tiny antialiasing artifacts. Keep the most common bin even in a photograph.
      .filter((bin, index) => index === 0 || bin.count >= visible * 0.01)
      .slice(0, 5)
      .map((bin) => {
        const channels = [bin.r, bin.g, bin.b].map((sum) =>
          Math.round(sum / bin.count)
            .toString(16)
            .padStart(2, "0"),
        );

        return `#${channels.join("")}`.toUpperCase();
      })
  );
}
