import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { readFiles } from "../server/files/readFiles.ts";

test("reads files by content and explains bad ones", () => {
  const xml = (s: string) => strToU8(s);
  const docx = Buffer.from(zipSync({ "word/document.xml": xml("<w:p><w:r><w:t>Rent &amp; share</w:t></w:r></w:p><w:p><w:r><w:t xml:space=\"preserve\">Line 2</w:t></w:r></w:p>") }));
  const pptx = Buffer.from(zipSync({ "ppt/slides/slide10.xml": xml("<a:p><a:t>Last</a:t></a:p>"), "ppt/slides/slide2.xml": xml("<a:p><a:t>First</a:t></a:p>") }));
  const xlsx = Buffer.from(zipSync({
    "xl/sharedStrings.xml": xml("<sst><si><t>Cost</t></si></sst>"),
    "xl/worksheets/sheet1.xml": xml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="C1"><v>42</v></c></row>'),
  }));
  const text = (name: string, data: Buffer) => JSON.stringify(readFiles([{ name, data }]));
  assert.match(text("a.docx", docx), /Rent & share\\nLine 2/);
  assert.match(text("a.pptx", pptx), /Slide 1\\nFirst.*Slide 2\\nLast/);
  assert.match(text("a.xlsx", xlsx), /A1: Cost \| C1: 42/);
  assert.match(text("wrong-name.txt", Buffer.from("%PDF-1.7")), /"kind":"pdf"/);
  assert.match(text("a.txt", Buffer.from("\ufeffனா idea", "utf8")), /னா idea/);
  assert.throws(() => text("a.exe", Buffer.from("MZ")), /can't be read/);
  assert.throws(() => text("a.docx", Buffer.from("nope")), /could not be opened/);
  assert.throws(() => text("a.txt", Buffer.from([0xff, 0x00, 0xc3])), /isn't readable text/);
});
