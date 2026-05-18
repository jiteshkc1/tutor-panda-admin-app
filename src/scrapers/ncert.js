function toAbsoluteUrl(baseUrl, href) {
  return new URL(href, baseUrl).toString();
}

function normalizeText(text) {
  return text.replace(/\s+/g, " ").trim();
}

function deriveClassLabel(context) {
  const match = context.match(/Class\s+([IVX]+|\d+)/i);
  return match ? `Class ${match[1].toUpperCase()}` : "Class Unknown";
}

export async function scrape(portalUrl) {
  const response = await fetch(portalUrl);
  if (!response.ok) {
    throw new Error("Could not reach portal. Check URL or try again.");
  }

  const html = await response.text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const links = [...doc.querySelectorAll("a[href$='.pdf'], a[href*='.pdf?'], a[href*='.pdf#']")];

  const books = links
    .map((link) => {
      const context = normalizeText(link.closest("tr, li, div, p")?.textContent || "");
      const title = normalizeText(link.textContent || "");
      const pdfUrl = toAbsoluteUrl(portalUrl, link.getAttribute("href") || "");

      if (!title || !pdfUrl) return null;

      return {
        class: deriveClassLabel(context),
        subject: "Unknown",
        book_title: title,
        pdf_url: pdfUrl,
      };
    })
    .filter(Boolean);

  return books;
}
