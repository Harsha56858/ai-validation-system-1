import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { LIMITS } from "../../shared/report.ts";

export interface Upload {
  name: string;
  data: Buffer;
}

/** An upload in a form any AI provider can be given. `data` is base64. */
export type SourceFile =
  | { kind: "image"; name: string; mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp"; data: string }
  | { kind: "pdf"; name: string; data: string }
  | { kind: "text"; name: string; text: string };

/** A problem the user can fix. The message is shown to them. */
export class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const MAX_UNZIPPED = 40 * 1024 * 1024;
const MAX_TEXT_CHARS = 300_000;

/** Checks the uploads and reads them. */
export function readFiles(uploads: Upload[]): SourceFile[] {
  if (uploads.length > LIMITS.files) throw new UserError(`Attach up to ${LIMITS.files} files.`);
  if (uploads.reduce((n, f) => n + f.data.length, 0) > LIMITS.totalBytes) {
    throw new UserError(`Attachments can total up to ${LIMITS.totalBytes / 1024 / 1024} MB.`);
  }
  return uploads.map(readFile);
}

function readFile({ name, data }: Upload): SourceFile {
  if (data.length === 0) throw new UserError(`"${name}" is empty.`);
  const ext = path.extname(name).toLowerCase();

  // Trust the bytes, not the extension, for binary formats.
  const image = imageType(data);
  if (image) {
    if (data.length > LIMITS.imageBytes) {
      throw new UserError(`"${name}" is over the ${LIMITS.imageBytes / 1024 / 1024} MB image limit.`);
    }
    return { kind: "image", name, mediaType: image, data: data.toString("base64") };
  }
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") {
    return { kind: "pdf", name, data: data.toString("base64") };
  }

  let text: string;
  if (ext === ".docx" || ext === ".pptx" || ext === ".xlsx") text = officeText(name, ext, data);
  else if (ext === ".csv" || ext === ".txt" || ext === ".md") text = plainText(name, data);
  else throw new UserError(`"${name}" can't be read. Use ${LIMITS.extensions.join(", ")}.`);

  if (!text.trim()) throw new UserError(`No text was found in "${name}". It may be made of pictures only.`);
  if (text.length > MAX_TEXT_CHARS) {
    throw new UserError(`"${name}" has too much text to analyse. Attach the most relevant part.`);
  }
  return { kind: "text", name, text };
}

function imageType(b: Buffer): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (/^GIF8[79]a/.test(b.subarray(0, 6).toString("latin1"))) return "image/gif";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

function plainText(name: string, data: Buffer): string {
  try {
    // Excel on Windows saves "Unicode text" as UTF-16 with a byte-order mark.
    const utf16 = data[0] === 0xff && data[1] === 0xfe;
    const text = new TextDecoder(utf16 ? "utf-16le" : "utf-8", { fatal: true }).decode(data);
    if (!text.includes("\0")) return text;
  } catch {
    // reported below
  }
  throw new UserError(`"${name}" isn't readable text. Save it as UTF-8 and try again.`);
}

function officeText(name: string, ext: string, data: Buffer): string {
  let total = 0;
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(data, {
      filter: (f) => {
        if (!/\.xml$/.test(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNZIPPED) throw new Error("too large");
        return true;
      },
    });
  } catch {
    throw new UserError(`"${name}" could not be opened. It may be damaged or password protected.`);
  }
  const read = (file: string) => (zip[file] ? strFromU8(zip[file]) : "");
  const numbered = (pattern: RegExp) =>
    Object.keys(zip)
      .filter((f) => pattern.test(f))
      .sort((a, b) => Number(a.match(/(\d+)\.xml$/)?.[1]) - Number(b.match(/(\d+)\.xml$/)?.[1]));

  if (ext === ".docx") return paragraphs(read("word/document.xml"), "w");
  if (ext === ".pptx") {
    return numbered(/^ppt\/slides\/slide\d+\.xml$/)
      .map((f, i) => `Slide ${i + 1}\n${paragraphs(read(f), "a")}`)
      .join("\n\n");
  }

  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => runs(m[1]!, ""));
  return numbered(/^xl\/worksheets\/sheet\d+\.xml$/)
    .map((f, i) => {
      const rows = [...read(f).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
        [...row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
          .map(([, attrs = "", body = ""]) => {
            const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1] ?? "";
            const type = attrs.match(/\bt="(\w+)"/)?.[1];
            const raw = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? "";
            const value = type === "s" ? (shared[Number(raw)] ?? "") : type === "inlineStr" ? runs(body, "") : unescapeXml(raw);
            return value && `${ref}: ${value}`;
          })
          .filter(Boolean)
          .join(" | "),
      );
      return `Sheet ${i + 1}\n${rows.filter(Boolean).join("\n")}`;
    })
    .join("\n\n");
}

const paragraphs = (xml: string, ns: string) =>
  xml
    .split(`</${ns}:p>`)
    .map((p) => runs(p, `${ns}:`))
    .filter(Boolean)
    .join("\n");

const runs = (xml: string, prefix: string) =>
  [...xml.matchAll(new RegExp(`<${prefix}t(?:\\s[^>]*)?>([^<]*)</${prefix}t>`, "g"))].map((m) => unescapeXml(m[1]!)).join("");

const unescapeXml = (s: string) =>
  s
    .replace(/&#(x?)([0-9a-f]+);/gi, (all, hex, n) => {
      const code = parseInt(n, hex ? 16 : 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
