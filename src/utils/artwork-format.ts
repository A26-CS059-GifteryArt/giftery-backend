import { SaxesParser } from "saxes";

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const svgNamespace = "http://www.w3.org/2000/svg";
const staticSvgBlocks = new Set(["script", "foreignobject", "image", "feimage", "use", "animate", "animatemotion", "animatetransform", "set", "discard"]);
const localReference = /^#[\w.:-]+$/;

function checkSvgCss(css: string, reject: () => never) {
  const external = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/url\(\s*(?:"#[\w.:-]+"|'#[\w.:-]+'|#[\w.:-]+)\s*\)/gi, "");
  if (/@(?:import|font-face)\b|url\s*\(|\\/i.test(external)) reject();
}

function isStaticSvg(buffer: Buffer) {
  const reject = () => { throw new Error("SVG bukan gambar vektor mandiri."); };
  const parser = new SaxesParser({ xmlns: true, position: false });
  let hasRoot = false;
  let style: string[] | undefined;

  parser.on("doctype", reject);
  parser.on("processinginstruction", reject);
  parser.on("error", reject);
  parser.on("opentag", (node) => {
    if (!hasRoot) {
      if (node.local !== "svg" || (node.uri && node.uri !== svgNamespace)) reject();
      hasRoot = true;
    }

    const name = node.local.toLowerCase();
    if (staticSvgBlocks.has(name) || node.uri === "http://www.w3.org/2001/XInclude") reject();
    if (name === "style") {
      if (style) reject();
      style = [];
    }
    for (const attribute of Object.values(node.attributes)) {
      if (attribute.uri === "http://www.w3.org/2000/xmlns/") continue;
      const local = attribute.local.toLowerCase();
      if (local.startsWith("on") || attribute.name === "xml:base") reject();
      if ((local === "href" || local === "src") && !localReference.test(attribute.value.trim())) reject();
      checkSvgCss(attribute.value, reject);
    }
  });
  parser.on("text", (text) => style?.push(text));
  parser.on("cdata", (text) => style?.push(text));
  parser.on("closetag", (node) => {
    if (node.local.toLowerCase() === "style" && style) {
      checkSvgCss(style.join(""), reject);
      style = undefined;
    }
  });

  try {
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    if (!xml.trimStart().startsWith("<")) return false;
    parser.write(xml).close();
    return hasRoot;
  } catch {
    return false;
  }
}

export function detectArtworkMime(buffer: Buffer) {
  if (buffer.subarray(0, pngSignature.length).equals(pngSignature)) return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (isStaticSvg(buffer)) return "image/svg+xml";
}
