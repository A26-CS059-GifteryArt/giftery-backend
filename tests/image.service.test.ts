import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { analyzeArtwork } from "../src/services/image.service.js";

const colors = ["#1A1A1A", "#F97316", "#FACC15", "#FFFFFF", "#38BDF8", "#EC4899"];
const tile = 96;

function stripes(count: number) {
  const width = count * tile;
  const rectangles = colors.slice(0, count).map((color, index) =>
    `<rect x="${index * tile}" width="${tile}" height="${tile}" fill="${color}"/>`);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${tile}">${rectangles.join("")}</svg>`);
}

test("keeps four dominant colors eligible and recommends UV for six", async () => {
  const four = await analyzeArtwork(await sharp(stripes(4)).png().toBuffer(), false);
  assert.equal(four.widthPx, tile * 4);
  assert.equal(four.heightPx, tile);
  assert.equal(four.detectedColorCount, 4);
  assert.deepEqual(new Set(four.dominantColors), new Set(colors.slice(0, 4)));
  assert.equal(four.eligibleFor3D, true);
  assert.equal(four.recommendedCategory, "CLICKER_3D");
  assert.equal(four.warningMessage, undefined);

  const six = await analyzeArtwork(await sharp(stripes(6)).webp({ lossless: true }).toBuffer(), false);
  assert.equal(six.detectedColorCount, 6);
  assert.equal(six.eligibleFor3D, false);
  assert.equal(six.recommendedCategory, "CLICKER_2D_UV");
  assert.match(six.warningMessage ?? "", /6 warna/);
});

test("ignores minor JPEG compression colors in flat artwork", async () => {
  const jpeg = await sharp(stripes(4)).jpeg({ quality: 75 }).toBuffer();
  const result = await analyzeArtwork(jpeg, false);
  assert.equal(result.detectedColorCount, 4);
});

test("removes edge-connected white while retaining enclosed white artwork", async () => {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80">
    <rect width="80" height="80" fill="white"/>
    <rect x="10" y="10" width="60" height="60" fill="black"/>
    <rect x="24" y="24" width="32" height="32" fill="white"/>
    <rect width="8" height="8" fill="#FACC15"/>
  </svg>`);
  const result = await analyzeArtwork(svg);
  assert.deepEqual(new Set(result.dominantColors), new Set(["#000000", "#FFFFFF", "#FACC15"]));

  const stripesWithWhite = stripes(4);
  assert.equal((await analyzeArtwork(stripesWithWhite)).detectedColorCount, 3);
  assert.equal((await analyzeArtwork(stripesWithWhite, false)).detectedColorCount, 4);
});

test("classifies artwork with diffuse color as UV and rejects blank artwork", async () => {
  const pixels = Buffer.alloc(128 * 128 * 3);
  for (let index = 0; index < 128 * 128; index++) {
    const x = index % 128, y = Math.floor(index / 128);
    pixels[index * 3] = x * 2;
    pixels[index * 3 + 1] = y * 2;
    pixels[index * 3 + 2] = ((x + y) % 128) * 2;
  }
  const png = await sharp(pixels, { raw: { width: 128, height: 128, channels: 3 } }).png().toBuffer();
  const gradient = await analyzeArtwork(png, false);
  assert.ok(gradient.detectedColorCount > 4);
  assert.equal(gradient.recommendedCategory, "CLICKER_2D_UV");

  const blank = await sharp({ create: { width: 12, height: 12, channels: 3, background: "white" } }).png().toBuffer();
  await assert.rejects(analyzeArtwork(blank), { code: "VALIDATION_ERROR" });
  await assert.rejects(analyzeArtwork(Buffer.from("invalid artwork")), { code: "INVALID_FILE" });
});
