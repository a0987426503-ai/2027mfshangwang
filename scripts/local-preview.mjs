import { exec, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function ensureDistReady() {
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) return;
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmBin, ['run', 'build'], { cwd: ROOT_DIR, stdio: 'inherit' });
  if (res.status !== 0 || !fs.existsSync(indexHtml)) {
    process.exit(res.status ?? 1);
  }
}

function resolveFileTarget(reqUrl) {
  let cleanPath = '/';
  try {
    cleanPath = decodeURIComponent((reqUrl || '/').split('?')[0].split('#')[0]);
  } catch {
    cleanPath = '/';
  }
  const safeRel = path.posix.normalize(cleanPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const trimmed = safeRel.replace(/^\/+/, '');
  const directPath = path.join(DIST_DIR, trimmed);
  if (trimmed && fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
    return directPath;
  }
  const indexTarget = path.join(DIST_DIR, trimmed, 'index.html');
  if (fs.existsSync(indexTarget) && fs.statSync(indexTarget).isFile()) {
    return indexTarget;
  }
  return undefined;
}

function createStaticServer() {
  return http.createServer((req, res) => {
    const target = resolveFileTarget(req.url);
    if (!target) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(target).pipe(res);
  });
}

function listenWithFallback(server, startPort, maxTries = 25) {
  return new Promise((resolve, reject) => {
    let attempt = 0;

    function tryPort(port) {
      const onError = (err) => {
        server.off('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && attempt < maxTries) {
          attempt += 1;
          const nextPort = attempt < maxTries ? port + 1 : 0;
          tryPort(nextPort);
        } else {
          reject(err);
        }
      };

      const onListening = () => {
        server.off('error', onError);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve(boundPort);
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port);
    }

    tryPort(startPort);
  });
}

async function runSmokeTest() {
  const blocker = http.createServer((_req, res) => res.end('occupied'));
  await new Promise((r) => blocker.listen(4321, r));
  const server = createStaticServer();
  const chosenPort = await listenWithFallback(server, 4321);
  const url = `http://localhost:${chosenPort}/`;
  console.log(`[preview-smoke] 端口 4321 占用时自动切换至: ${url}`);
  const checks = [
    '/',
    '/ranking/',
    '/ranking/overall/',
    '/ranking/dedicated/',
    '/ranking/backup-once/',
    '/tier-list/',
    '/tier-list/tier-one/',
    '/tier-list/tier-three/',
    '/sitemap.xml',
    '/robots.txt',
    '/guides/mofa-latency-stability-2027/',
    '/clients/clash-verge-rule-routing-2027/',
    '/issues/pitfall-avoidance-methodology-2027/',
  ];
  for (const p of checks) {
    const resp = await fetch(`http://localhost:${chosenPort}${p}`);
    if (!resp.ok) {
      throw new Error(`本地预览请求失败 ${p} -> ${resp.status}`);
    }
    console.log(`[preview-smoke] GET ${p} -> HTTP ${resp.status}`);
  }
  await new Promise((r) => server.close(r));
  await new Promise((r) => blocker.close(r));
}

async function buildStandaloneHtml() {
  ensureDistReady();
  const previewDir = path.join(ROOT_DIR, '.preview');
  const assetsDir = path.join(previewDir, '_assets');
  fs.rmSync(previewDir, { recursive: true, force: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  // 合并导出编译后 CSS 与内联 SVG 图标，保障直接双击 HTML 打开时全站独立页面样式完整还原
  const cssFiles = fs.existsSync(path.join(DIST_DIR, '_astro'))
    ? fs
        .readdirSync(path.join(DIST_DIR, '_astro'))
        .filter((f) => f.endsWith('.css'))
        .map((f) => fs.readFileSync(path.join(DIST_DIR, '_astro', f), 'utf8'))
    : [];
  const mergedCssPath = path.join(assetsDir, 'site.css');
  fs.writeFileSync(mergedCssPath, cssFiles.join('\n'), 'utf8');

  const svgUriMap = new Map();
  for (const svgRel of ['favicon.svg', 'images/mofashangwang-mark.svg']) {
    const svgFile = path.join(DIST_DIR, svgRel);
    if (fs.existsSync(svgFile)) {
      svgUriMap.set(`/${svgRel}`, `data:image/svg+xml;utf8,${encodeURIComponent(fs.readFileSync(svgFile, 'utf8'))}`);
    }
  }

  function walkDistHtml(dir) {
    const out = [];
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) out.push(...walkDistHtml(full));
      else if (item.name.endsWith('.html')) out.push(full);
    }
    return out;
  }

  const distHtmlFiles = walkDistHtml(DIST_DIR);
  for (const srcHtmlFile of distHtmlFiles) {
    const rel = path.relative(DIST_DIR, srcHtmlFile).replace(/\\/g, '/');
    const outFile = rel === 'index.html' ? path.join(ROOT_DIR, 'local-preview.html') : path.join(previewDir, rel);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });

    const outDir = path.dirname(outFile);
    const relCssHref = path.relative(outDir, mergedCssPath).replace(/\\/g, '/');
    let html = fs.readFileSync(srcHtmlFile, 'utf8');

    html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="[^"]+"[^>]*>/gi, `<link rel="stylesheet" href="${relCssHref}">`);
    for (const [assetPath, dataUri] of svgUriMap.entries()) {
      html = html.replaceAll(`href="${assetPath}"`, `href="${dataUri}"`);
      html = html.replaceAll(`src="${assetPath}"`, `src="${dataUri}"`);
    }

    // 将全站所有内部 /route/ 链接指向各自真实独立 HTML 文件（非同页锚点跳转）
    html = html.replace(/href="(\/[^"]*)"/gi, (full, target) => {
      if (target.startsWith('/search/?q=') || target === '/sitemap.xml' || target === '/feed.xml') return full;
      const [cleanAndQuery, hashPart] = target.split('#');
      const [cleanPath, queryPart] = cleanAndQuery.split('?');
      let destAbs;
      if (cleanPath === '/' || cleanPath === '') {
        destAbs = path.join(ROOT_DIR, 'local-preview.html');
      } else {
        const trimmed = cleanPath.replace(/^\/+/, '').replace(/\/+$/, '');
        const candidate = path.join(previewDir, trimmed, 'index.html');
        destAbs = candidate;
      }
      const relUrl = path.relative(outDir, destAbs).replace(/\\/g, '/');
      const qSuffix = queryPart ? `?${queryPart}` : '';
      const hSuffix = hashPart ? `#${hashPart}` : '';
      return `href="${relUrl}${qSuffix}${hSuffix}"`;
    });

    fs.writeFileSync(outFile, html, 'utf8');
  }

  const rootOut = path.join(ROOT_DIR, 'local-preview.html');
  console.log(`[preview] 已生成全站 ${distHtmlFiles.length} 页离线独立预览镜像: ${rootOut}`);
}

async function main() {
  ensureDistReady();

  if (process.argv.includes('--build-html')) {
    await buildStandaloneHtml();
    return;
  }

  if (process.argv.includes('--smoke')) {
    await runSmokeTest();
    return;
  }

  const server = createStaticServer();
  const port = await listenWithFallback(server, 4321);
  const url = `http://localhost:${port}/`;
  console.log(`[preview] 2027魔法上网 本地静态预览服务已启动: ${url}`);
  console.log('[preview] 按 Ctrl+C 即可停止预览服务。');

  if (process.argv.includes('--open') && process.platform === 'win32') {
    exec(`start "" "${url}"`);
  }
}

main().catch((err) => {
  console.error('[preview] ERROR:', err.message);
  process.exit(1);
});
