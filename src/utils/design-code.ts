import { randomInt } from "node:crypto";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const designCodePattern = /^GFT-[A-HJ-NP-Z2-9]{6}$/;

export function createDesignCode() {
  return "GFT-" + Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
}
