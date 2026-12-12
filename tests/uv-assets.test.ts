import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { generateUvAssets } from "../src/services/image.service.js";
import { mmToPixels, parseDesignSpec } from "../src/validators/design.validator.js";

test("creates calibrated UV and overlay PNGs on the same center, Y axis and rotation", async () => {
  const spec = parseDesignSpec({
    category: "KEYCHAIN_UV", baseShape: "Round sq.", baseColorHex: "#FFFFFF",
    uvRegistration: {
      baseWidthMm: 45, baseHeightMm: 45, printAreaWidthMm: 38, printAreaHeightMm: 38,
      offsetXMm: 3, offsetYMm: 2, scale: 0.5, rotationDeg: 90, dpi: 300,
    },
  });
  assert.ok("uvRegistration" in spec);

  const artwork = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">
    <rect width="50" height="50" fill="#FF0000"/>
    <rect x="50" width="50" height="50" fill="#0000FF"/>
  </svg>`);
  const result = await generateUvAssets(artwork, "image/svg+xml", spec, { widthPx: 100, heightPx: 50 });
  for (const [asset, expectedSize] of [[result.image, 449], [result.overlay, 531]] as const) {
    const metadata = await sharp(asset.buffer).metadata();
    assert.equal(metadata.format, "png");
    assert.equal(metadata.density, 300);
    assert.equal(metadata.width, expectedSize);
    assert.equal(metadata.height, expectedSize);
    const { data, info } = await sharp(asset.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const x = Math.floor(info.width / 2) + mmToPixels(3, 300);
    const y = Math.floor(info.height / 2) - mmToPixels(2, 300);
    const pixel = (px: number, py: number) => [...data.subarray((py * info.width + px) * 4, (py * info.width + px) * 4 + 4)];
    assert.deepEqual(pixel(x, y - mmToPixels(5, 300)), [255, 0, 0, 255]);
    assert.deepEqual(pixel(x, y + mmToPixels(5, 300)), [0, 0, 255, 255]);
    if (asset === result.image) {
      assert.deepEqual(pixel(0, 0), [0, 0, 0, 0]);
    } else {
      assert.ok(pixel(Math.floor(info.width / 2), Math.floor(info.height / 2))[3] > 0);
    }
  }
});
