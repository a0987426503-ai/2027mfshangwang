import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSiteOrigin, normalizeApexOrigin } from '../src/lib/site-origin.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function parseFlags(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) out[arg.slice(2, eq)] = arg.slice(eq + 1);
    else out[arg.slice(2)] = 'true';
  }
  return out;
}

function readKeyFile() {
  if (!fs.existsSync(PUBLIC_DIR)) return '';
  const txt = fs.readdirSync(PUBLIC_DIR).find((f) => /^[0-9a-f]{32}\.txt$/i.test(f));
  return txt ? fs.readFileSync(path.join(PUBLIC_DIR, txt), 'utf8').trim() : '';
}

function extractSitemapUrls(targetOrigin) {
  const buildOrigin = getSiteOrigin().replace(/\/$/, '');
  const cleanTarget = targetOrigin.replace(/\/$/, '');
  const sitemapPath = path.join(DIST_DIR, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath)) {
    throw new Error(`未找到 ${sitemapPath}，请先执行 npm run build。`);
  }
  const xml = fs.readFileSync(sitemapPath, 'utf8');
  if (/<sitemapindex\b/i.test(xml)) {
    throw new Error('检测到禁止的 <sitemapindex>，全站仅允许唯一扁平 /sitemap.xml。');
  }
  const urls = new Set();
  for (const m of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const loc = /<loc>(.*?)<\/loc>/i.exec(m[1]);
    if (!loc) continue;
    const raw = loc[1].trim();
    if (!raw || raw.endsWith('.xml')) continue;
    urls.add(raw.startsWith(buildOrigin) ? `${cleanTarget}${raw.slice(buildOrigin.length)}` : raw);
  }
  if (urls.size === 0) throw new Error('sitemap.xml 未解析到任何 URL。');
  return [...urls];
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const dryRun = flags['dry-run'] === 'true';

  const key = flags.key ?? process.env.INDEXNOW_KEY ?? readKeyFile();
  const cliOrigin =
    normalizeApexOrigin(flags['base-url']) ??
    normalizeApexOrigin(flags.host) ??
    normalizeApexOrigin(flags.domain);
  const envOrigin =
    normalizeApexOrigin(process.env.SITE_URL) ??
    normalizeApexOrigin(process.env.SITE_DOMAIN);
  const targetOrigin = cliOrigin ?? envOrigin ?? getSiteOrigin();

  if (!key) throw new Error('未找到 IndexNow 验证密钥或 INDEXNOW_KEY。');

  const targetHost = new URL(targetOrigin).host;
  const keyLocation = `${targetOrigin.replace(/\/$/, '')}/${key}.txt`;
  const urlList = extractSitemapUrls(targetOrigin);

  const payload = { host: targetHost, key, keyLocation, urlList };

  if (dryRun) {
    console.log(
      '[push_indexnow] dry-run:',
      JSON.stringify(
        {
          host: targetHost,
          keyLocation,
          count: urlList.length,
          sample: urlList.slice(0, 6),
        },
        null,
        2,
      ),
    );
    return;
  }

  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`IndexNow 推送失败 (${res.status}): ${await res.text()}`);
  }
  console.log(`[push_indexnow] 已成功提交 ${urlList.length} 条 URL 至 ${targetHost}`);
}

main().catch((err) => {
  console.error('[push_indexnow] ERROR:', err.message);
  process.exit(1);
});
