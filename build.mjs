// Builds dist/index.html from games.json + src/*. No dependencies, Node 18+.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const read = p => readFileSync(join(root, p), 'utf8');

const raw = JSON.parse(read('games.json'));
const settings = {
  title: 'Games',
  description: 'Free games. Play now.',
  counterUrl: '',
  presenceTtl: 300,
  maxSession: 90,
  links: { games: './', chat: '#' },
  tabNames: ['Games'],
  ...raw.settings,
};
// A GitHub repository variable named COUNTER_URL overrides games.json
if (process.env.COUNTER_URL) settings.counterUrl = process.env.COUNTER_URL.trim();

/* ---------- Validate, so a typo fails the GitHub build instead of the live site ---------- */
const errors = [];
const ids = new Set();
const isUrl = v => typeof v === 'string' && (/^https?:\/\//.test(v) || /^[\w./-]+$/.test(v));

if (!Array.isArray(raw.games)) errors.push('games.json: "games" must be a list');
const games = (raw.games || []).map((g, i) => {
  const at = `games[${i}]${g && g.name ? ` (${g.name})` : ''}`;
  if (!g || typeof g !== 'object') { errors.push(`${at}: must be an object`); return null; }
  if (!/^[a-z0-9-]+$/.test(g.id || '')) errors.push(`${at}: "id" must use lowercase letters, numbers and dashes`);
  if (ids.has(g.id)) errors.push(`${at}: duplicate id "${g.id}"`);
  ids.add(g.id);
  if (!g.name || typeof g.name !== 'string') errors.push(`${at}: "name" is required`);
  if (!isUrl(g.url)) errors.push(`${at}: "url" must be an http(s) link or a relative path`);
  if (!isUrl(g.image)) errors.push(`${at}: "image" must be an http(s) link or a path like images/foo.png`);
  if (g.tags !== undefined && !(Array.isArray(g.tags) && g.tags.every(t => typeof t === 'string'))) errors.push(`${at}: "tags" must be a list of words`);
  if (g.action !== undefined && !['play', 'download'].includes(g.action)) errors.push(`${at}: "action" must be "play" or "download"`);
  return { ...g, description: String(g.description || ''), tags: g.tags || [] };
}).filter(Boolean);

if (settings.counterUrl && !/^https:\/\//.test(settings.counterUrl)) errors.push('counterUrl must start with https://');
if (errors.length) {
  console.error('Build failed:\n - ' + errors.join('\n - '));
  process.exit(1);
}

/* ---------- Assemble ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const minCss = css => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/\s*:\s*/g, ':').replace(/;}/g, '}').trim();

// Open connections to image hosts early (the first 3 hosts)
const origins = [...new Set(games.map(g => { try { return new URL(g.image).origin; } catch { return null; } }).filter(Boolean))].slice(0, 3);

const data = JSON.stringify({ settings, games }).replace(/</g, '\\u003c');

const fill = {
  TITLE: esc(settings.title),
  DESCRIPTION: esc(settings.description),
  PRECONNECT: origins.map(o => `<link rel="preconnect" href="${esc(o)}">`).join('\n'),
  STYLE: minCss(read('src/style.css')),
  LINK_GAMES: esc(settings.links.games),
  LINK_CHAT: esc(settings.links.chat),
  NOSCRIPT: games.map(g => `<li><a href="${esc(g.url)}">${esc(g.name)}</a></li>`).join(''),
  DATA: data,
  SCRIPT: read('src/app.js').replace(/<\/script/gi, '<\\/script'),
};

let html = read('src/index.html');
for (const [k, v] of Object.entries(fill)) html = html.replace(`{{${k}}}`, () => v);

const out = join(root, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, '.nojekyll'), '');
if (existsSync(join(root, 'images'))) cpSync(join(root, 'images'), join(out, 'images'), { recursive: true });

console.log(`Built dist/index.html: ${games.length} games, ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB` +
  (settings.counterUrl ? ', live player counts on' : ', live player counts off (no counterUrl)'));
