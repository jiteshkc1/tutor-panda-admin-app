import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";

GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();

async function extractText(data) {
  const pdf = await getDocument({ data }).promise;
  const pages = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    pages.push(text);
  }

  return pages.join("\n\n").trim();
}

export async function parsePdfFromFile(file) {
  const buffer = await file.arrayBuffer();
  return extractText(buffer);
}

export async function parsePdfFromUrl(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Could not fetch PDF. Check URL or try another source.");
  }

  const buffer = await response.arrayBuffer();
  return extractText(buffer);
}
