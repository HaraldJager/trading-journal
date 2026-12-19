// Récupère gratuitement des news (flux RSS publics) liées au S&P 500 et à ce qui l'influence,
// leur attribue un sentiment haussier / baissier et écrit news.json.
// Lancé automatiquement chaque heure par GitHub Actions (voir .github/workflows/news.yml).
// Usage local : node tools/fetch-news.mjs
import { writeFile } from 'node:fs/promises';
import { analyze } from '../js/sentiment.js';

const g = (q, lang = 'en') => `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:2d')}&hl=${lang === 'fr' ? 'fr&gl=FR&ceid=FR:fr' : 'en-US&gl=US&ceid=US:en'}`;
const FEEDS = [
  g('"S&P 500"'),
  g('stock market today Wall Street'),
  g('Federal Reserve OR Powell OR FOMC rates'),
  g('inflation CPI OR PCE report'),
  g('jobs report OR nonfarm payrolls OR jobless claims'),
  g('Nvidia OR Apple OR Microsoft OR Amazon OR Alphabet OR Meta earnings'),
  g('tariffs OR trade war stocks'),
  g('"S&P 500" OR "Wall Street"', 'fr'),
  g('Fed taux OR inflation États-Unis Bourse', 'fr'),
  'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC&region=US&lang=en-US',
  'https://www.cnbc.com/id/20910258/device/rss/rss.html',
];

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/\s+/g, ' ').trim();
const tag = (item, t) => { const m = item.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]) : ''; };

async function getFeed(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (news-reader)' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const xml = await r.text();
    const lang = url.includes('hl=fr') ? 'fr' : 'en';
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
      let title = tag(it, 'title');
      let source = tag(it, 'source');
      // Google News ajoute " - Source" à la fin du titre
      if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
      if (!source) source = new URL(url).hostname.replace(/^www\.|^feeds\./, '');
      return { title, link: tag(it, 'link'), date: new Date(tag(it, 'pubDate') || Date.now()).toISOString(), source, lang, summary: tag(it, 'description').slice(0, 300) };
    });
  } catch (e) {
    console.warn('Flux ignoré :', url, e.message);
    return [];
  }
}

const all = (await Promise.all(FEEDS.map(getFeed))).flat();
const cutoff = Date.now() - 3 * 86400000;
const seen = new Set();
const items = all
  .filter((i) => i.title && i.link && new Date(i.date) > cutoff)
  .filter((i) => { const k = i.title.toLowerCase().replace(/[^a-z0-9à-ü]/g, '').slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; })
  .map((i) => ({ ...i, summary: i.summary === i.title ? '' : i.summary, ...analyze(`${i.title} ${i.summary}`) }))
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, 80);

await writeFile(new URL('../news.json', import.meta.url), JSON.stringify({ generatedAt: new Date().toISOString(), count: items.length, items }, null, 1));
const s = items.reduce((o, i) => ((o[i.sentiment] = (o[i.sentiment] || 0) + 1), o), {});
console.log(`news.json : ${items.length} news (haussières ${s.bull || 0}, baissières ${s.bear || 0}, neutres ${s.neutral || 0})`);
