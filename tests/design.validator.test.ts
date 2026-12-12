import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDesignSpec, uvPlacement, validateClickerColors } from "../src/validators/design.validator.js";

const letter = { character: "A", textColorHex: "#000000", bodyColorHex: "#fcc7d5", casingStyle: "Smooth" };
const keycap = { category: "PUZZLE_KEYCAP", text: "A", fontName: "Sans", size: "Sedang", baseColorHex: "#FFFFFF", letters: [letter] };
const clicker = { category: "CLICKER_3D", baseShape: "Disk", baseColorHex: "#FFFFFF", text: "GIFT", artworkColors: ["#000000"] };
const uv = {
  baseWidthMm: 45, baseHeightMm: 45, printAreaWidthMm: 38, printAreaHeightMm: 38,
  offsetXMm: 0, offsetYMm: 0, scale: 0.9, rotationDeg: 0, dpi: 300,
};

test("validates keycap length and fields per letter", () => {
  const spec = parseDesignSpec(keycap);
  assert.ok(spec.category === "PUZZLE_KEYCAP");
  assert.equal(spec.letters[0].bodyColorHex, "#FCC7D5");
  assert.throws(() => parseDesignSpec({ ...keycap, text: "ABCDEFGHI" }), { code: "VALIDATION_ERROR" });
  assert.throws(() => parseDesignSpec({ ...keycap, letters: [{ ...letter, character: "B" }] }), { code: "VALIDATION_ERROR" });
  assert.throws(() => parseDesignSpec({ ...keycap, letters: [{ ...letter, textColorHex: undefined }] }), { code: "VALIDATION_ERROR" });
});

test("counts unique production colors on Clicker, including the base", () => {
  const spec = parseDesignSpec({ ...clicker, artworkColors: ["#FFFFFF", "#111111", "#222222", "#333333"] });
  assert.ok(spec.category === "CLICKER_3D");
  assert.equal(validateClickerColors(spec).filamentColors.length, 4);
  const over = { ...spec, artworkColors: ["#111111", "#222222", "#333333", "#444444"] };
  assert.throws(() => validateClickerColors(over), { code: "COLOR_LIMIT_EXCEEDED_USE_2D" });
  assert.throws(() => validateClickerColors(spec, ["1", "2", "3", "4", "5"]), { code: "COLOR_LIMIT_EXCEEDED_USE_2D" });
  assert.throws(() => parseDesignSpec({ ...clicker, hangTab: true, holeDiameterMm: 9 }), { code: "VALIDATION_ERROR" });
});

test("validates both UV categories, rotated extents, and raster DPI", () => {
  for (const category of ["CLICKER_2D_UV", "KEYCHAIN_UV"]) {
    const spec = { category, baseShape: "Round sq.", baseColorHex: "#FFFFFF", uvRegistration: uv };
    assert.ok("uvRegistration" in parseDesignSpec(spec));
    assert.throws(() => parseDesignSpec({ ...spec, uvRegistration: { ...uv, dpi: 299 } }), { code: "VALIDATION_ERROR" });
    assert.throws(() => parseDesignSpec({ ...spec, uvRegistration: { ...uv, printAreaWidthMm: 46 } }), { code: "VALIDATION_ERROR" });
  }
  assert.equal(uvPlacement(uv, { widthPx: 1200, heightPx: 1200 }, false).widthPx, 404);
  assert.throws(() => uvPlacement({ ...uv, rotationDeg: 45 }, { widthPx: 1200, heightPx: 1200 }, false), { code: "VALIDATION_ERROR" });
  assert.throws(() => uvPlacement({ ...uv, offsetYMm: 2 }, { widthPx: 1200, heightPx: 1200 }, false), { code: "VALIDATION_ERROR" });
  assert.throws(() => uvPlacement(uv, { widthPx: 100, heightPx: 100 }, false), { code: "VALIDATION_ERROR" });
  assert.equal(uvPlacement(uv, { widthPx: 100, heightPx: 100 }, true).widthPx, 404);
});
