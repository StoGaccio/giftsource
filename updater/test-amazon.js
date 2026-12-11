// =====================================================================
//  PROVA MANUALE DELLO SCRAPER AMAZON
//  Utile per capire cosa legge l'aggiornatore, o per verificare se
//  Amazon ha cambiato le sue pagine. Non tocca il database.
//
//  Uso (dalla cartella "updater"):
//    node test-amazon.js B0CFPWLGF2         -> scarica e legge quel prodotto
//    node test-amazon.js pagina.html        -> legge una pagina salvata sul PC
// =====================================================================

import { readFile } from 'node:fs/promises';
import { parseProductPage, readAmazonProducts } from './lib/amazon.js';

const input = process.argv[2];

if (!input) {
  console.log('Scrivi un ASIN o il nome di un file .html, es.: node test-amazon.js B0CFPWLGF2');
} else if (input.endsWith('.html')) {
  const html = await readFile(input, 'utf8');
  console.log(parseProductPage(html));
} else {
  const results = await readAmazonProducts([input.toUpperCase()]);
  console.log(results.get(input.toUpperCase()));
}
