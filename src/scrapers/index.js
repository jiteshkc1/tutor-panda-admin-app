import { scrape as scrapeCustom } from "./custom";
import { scrape as scrapeNcert } from "./ncert";

const registry = {
  custom: scrapeCustom,
  ncert: scrapeNcert,
};

export async function scrapeBooks({ portalUrl, scraperType }) {
  const scraper = registry[scraperType];
  if (!scraper) {
    throw new Error(`No scraper configured for ${scraperType}.`);
  }

  return scraper(portalUrl);
}
