import { unzipSync, zipSync } from "fflate";
import { SaxesParser } from "saxes";

const modelPath = "3D/3dmodel.model";
const modelNamespace = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
const maxXmlBytes = 32 * 1024 * 1024;
const maxMeshInstances = 128;

const previewElements: ReadonlyMap<string, { parent: string; attributes: readonly string[] }> = new Map([
  ["model", { parent: "", attributes: ["unit"] }],
  ["resources", { parent: "model", attributes: [] }],
  ["basematerials", { parent: "resources", attributes: ["id"] }],
  ["base", { parent: "basematerials", attributes: ["name", "displaycolor"] }],
  ["object", { parent: "resources", attributes: ["id", "type", "pid", "pindex"] }],
  ["mesh", { parent: "object", attributes: [] }],
  ["vertices", { parent: "mesh", attributes: [] }],
  ["vertex", { parent: "vertices", attributes: ["x", "y", "z"] }],
  ["triangles", { parent: "mesh", attributes: [] }],
  ["triangle", { parent: "triangles", attributes: ["v1", "v2", "v3", "pid", "p1", "p2", "p3"] }],
  ["components", { parent: "object", attributes: [] }],
  ["component", { parent: "components", attributes: ["objectid", "transform"] }],
  ["build", { parent: "model", attributes: [] }],
  ["item", { parent: "build", attributes: ["objectid", "transform"] }],
]);

const contentTypes = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
const relationships = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/${modelPath}" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

function invalidModel(): never {
  throw new Error("Model 3MF tidak dapat dipakai sebagai pratinjau Clicker.");
}

function escapeAttribute(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
}

function previewXml(bytes: Uint8Array) {
  const parser = new SaxesParser({ xmlns: true, position: false });
  const xml = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const stack: string[] = [];
  const objects = new Map<string, { mesh: boolean; components: string[] }>();
  const build: string[] = [];
  let object: { mesh: boolean; components: string[] } | undefined;
  let ignoredDepth = 0;

  parser.on("doctype", invalidModel);
  parser.on("error", invalidModel);
  parser.on("opentag", (tag) => {
    const element = previewElements.get(tag.local);
    if (ignoredDepth || tag.uri !== modelNamespace || element?.parent !== (stack.at(-1) ?? "")) {
      if (!stack.length) invalidModel();
      ignoredDepth++;
      return;
    }

    if (tag.local === "object") {
      const id = tag.attributes.id?.value;
      if (!id || objects.has(id)) invalidModel();
      object = { mesh: false, components: [] };
      objects.set(id, object);
    }
    if (tag.local === "mesh" && object) object.mesh = true;
    if (tag.local === "component" || tag.local === "item") {
      const id = tag.attributes.objectid?.value;
      if (!id || Object.values(tag.attributes).some(attribute => attribute.local === "path")) invalidModel();
      if (tag.local === "component" && object) object.components.push(id);
      if (tag.local === "item") build.push(id);
    }

    const attributes = element.attributes.flatMap((name) => {
      const attribute = tag.attributes[name];
      return attribute ? [` ${name}="${escapeAttribute(attribute.value)}"`] : [];
    });
    if (tag.local === "model") attributes.unshift(` xmlns="${modelNamespace}"`);
    xml.push(`<${tag.local}${attributes.join("")}${tag.isSelfClosing ? "/>" : ">"}`);
    stack.push(tag.local);
  });
  parser.on("closetag", (tag) => {
    if (ignoredDepth) {
      ignoredDepth--;
      return;
    }
    stack.pop();
    if (tag.local === "object") object = undefined;
    if (!tag.isSelfClosing) xml.push(`</${tag.local}>`);
  });
  parser.write(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).close();

  // The studio export uses a build list of meshes and one-level groups of meshes.
  // Keep that structure so the viewer can reconstruct the assembled model and the plate view.
  for (const entry of objects.values()) {
    if (entry.mesh ? entry.components.length > 0 : !entry.components.length ||
      entry.components.some(id => !objects.get(id)?.mesh)) invalidModel();
  }
  let instances = 0;
  for (const id of build) {
    const item = objects.get(id);
    if (!item) invalidModel();
    instances += item.mesh ? 1 : item.components.length;
  }
  if (instances === 0 || instances > maxMeshInstances) invalidModel();
  return xml.join("");
}

export function createClickerPreviewModel(archive: Buffer) {
  let foundModel = false;
  const entries = unzipSync(archive, { filter(entry) {
    if (entry.name !== modelPath) return false;
    if (foundModel || entry.originalSize > maxXmlBytes || entry.size > maxXmlBytes) invalidModel();
    foundModel = true;
    return true;
  } });
  if (!entries[modelPath]?.length) invalidModel();

  const encoder = new TextEncoder();
  return Buffer.from(zipSync({
    "[Content_Types].xml": encoder.encode(contentTypes),
    "_rels/.rels": encoder.encode(relationships),
    [modelPath]: encoder.encode(previewXml(entries[modelPath])),
  }, { level: 1, mtime: new Date("2000-01-01T12:00:00Z") }));
}
