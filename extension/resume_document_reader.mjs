import * as pdfjsLib from "./vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const SUPPORTED_EXTENSIONS = new Set(["pdf", "docx", "txt"]);

function extensionOf(filename) {
  const match = String(filename || "").toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : "";
}

function normalizedText(value) {
  return String(value || "")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v]+/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

async function extractPdf(arrayBuffer) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer), useWorkerFetch: false });
  const document = await task.promise;
  const pages = [];
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      let pageText = "";
      for (const item of content.items || []) {
        if (!item || typeof item.str !== "string") continue;
        pageText += item.str;
        pageText += item.hasEOL ? "\n" : " ";
      }
      pages.push(normalizedText(pageText));
      if (typeof page.cleanup === "function") page.cleanup();
    }
  } finally {
    if (typeof document.destroy === "function") await document.destroy();
  }
  const text = normalizedText(pages.filter(Boolean).join("\n\n"));
  if (text.length < 20) {
    const error = new Error("RESUME_PDF_TEXT_NOT_FOUND");
    error.code = "RESUME_PDF_TEXT_NOT_FOUND";
    throw error;
  }
  return { text, page_count: pages.length, warnings: [] };
}

async function extractDocx(arrayBuffer) {
  const mammoth = globalThis.mammoth;
  if (!mammoth || typeof mammoth.extractRawText !== "function") {
    const error = new Error("RESUME_DOCX_READER_UNAVAILABLE");
    error.code = "RESUME_DOCX_READER_UNAVAILABLE";
    throw error;
  }
  const result = await mammoth.extractRawText({ arrayBuffer });
  const text = normalizedText(result && result.value);
  if (text.length < 20) {
    const error = new Error("RESUME_DOCX_TEXT_NOT_FOUND");
    error.code = "RESUME_DOCX_TEXT_NOT_FOUND";
    throw error;
  }
  return {
    text,
    page_count: null,
    warnings: Array.isArray(result.messages) ? result.messages.map((item) => String(item && item.message || "")).filter(Boolean).slice(0, 5) : [],
  };
}

async function readResumeFile(file) {
  if (!file || typeof file.arrayBuffer !== "function") {
    const error = new Error("RESUME_FILE_INVALID");
    error.code = "RESUME_FILE_INVALID";
    throw error;
  }
  const extension = extensionOf(file.name);
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    const error = new Error("RESUME_FILE_TYPE_UNSUPPORTED");
    error.code = "RESUME_FILE_TYPE_UNSUPPORTED";
    throw error;
  }
  if (Number(file.size || 0) > MAX_FILE_BYTES) {
    const error = new Error("RESUME_FILE_TOO_LARGE");
    error.code = "RESUME_FILE_TOO_LARGE";
    throw error;
  }
  if (extension === "txt") {
    const text = normalizedText(await file.text());
    if (text.length < 20) {
      const error = new Error("RESUME_TEXT_INSUFFICIENT");
      error.code = "RESUME_TEXT_INSUFFICIENT";
      throw error;
    }
    return { text, source_type: "TXT", source_filename: file.name, page_count: null, warnings: [] };
  }
  const arrayBuffer = await file.arrayBuffer();
  const result = extension === "pdf" ? await extractPdf(arrayBuffer) : await extractDocx(arrayBuffer);
  return { ...result, source_type: extension.toUpperCase(), source_filename: file.name };
}

export {
  MAX_FILE_BYTES,
  SUPPORTED_EXTENSIONS,
  extensionOf,
  normalizedText,
  readResumeFile,
};
