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
  let html = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');

  // 内联编译后 CSS，确保直接双击 local-preview.html（file://）时样式完整还原
  html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gi, (_m, href) => {
    const cssRel = href.replace(/^\/+/, '');
    const cssFile = path.join(DIST_DIR, cssRel);
    if (!fs.existsSync(cssFile)) return '';
    const cssText = fs.readFileSync(cssFile, 'utf8');
    return `<style>\n${cssText}\n</style>`;
  });

  // 内联品牌 SVG 图标与 favicon
  for (const svgRel of ['favicon.svg', 'images/mofashangwang-mark.svg']) {
    const svgFile = path.join(DIST_DIR, svgRel);
    if (!fs.existsSync(svgFile)) continue;
    const svgUri = `data:image/svg+xml;utf8,${encodeURIComponent(fs.readFileSync(svgFile, 'utf8'))}`;
    html = html.replaceAll(`href="/${svgRel}"`, `href="${svgUri}"`);
    html = html.replaceAll(`src="/${svgRel}"`, `src="${svgUri}"`);
  }

  // 当通过 file:// 离线直接打开单页预览时，将部分子栏目链接平滑指向页内对应锚点区块，并在顶部注入提示横幅
  const offlineNotice = `
  <div id="offline-preview-banner" class="border-b border-[#B5DFE6] bg-[#E9F6F8] px-4 py-2 text-center text-xs text-[#075C6B]">
    <strong>2027魔法上网 · 本地离线预览文件</strong>（当前为单页汇总离线版；如需访问全站 82 页完整路由与站内搜索，请双击同目录 <code class="rounded bg-white px-1.5 py-0.5 font-mono font-bold">preview.bat</code> 启动本地预览服务）
  </div>`;
  html = html.replace(/<body\b([^>]*)>/i, `<body$1>\n${offlineNotice}`);

  const routeMapScript = `
  <script>
    (function () {
      if (window.location.protocol !== 'file:') return;
      var routeToAnchor = {
        '/': '#doc-hero',
        '/ranking/': '#doc-boards',
        '/tier-list/': '#doc-tiers',
        '/providers/': '#doc-matrix',
        '/database/': '#doc-matrix',
        '/compare/': '#doc-featured',
        '/recommend/': '#doc-ecosystem',
        '/guides/': '#doc-ecosystem',
        '/clients/': '#doc-ecosystem',
        '/issues/': '#doc-ecosystem',
        '/methodology/': '#doc-method-faq',
        '/about/': '#doc-method-faq'
      };
      document.addEventListener('click', function (ev) {
        var link = ev.target && ev.target.closest ? ev.target.closest('a[href^="/"]') : null;
        if (!link) return;
        var raw = link.getAttribute('href') || '';
        if (raw.startsWith('/#')) {
          var targetId = raw.slice(1);
          var el = document.querySelector(targetId);
          if (el) { ev.preventDefault(); el.scrollIntoView({ behavior: 'smooth' }); }
          return;
        }
        var clean = raw.split('#')[0].split('?')[0];
        var anchor = routeToAnchor[clean];
        if (!anchor) {
          if (clean.startsWith('/reviews/')) anchor = '#doc-matrix';
          else if (clean.startsWith('/recommend/') || clean.startsWith('/guides/') || clean.startsWith('/clients/') || clean.startsWith('/issues/')) anchor = '#doc-ecosystem';
          else if (clean.startsWith('/compare/')) anchor = '#doc-featured';
          else anchor = '#doc-hero';
        }
        var dest = document.querySelector(anchor);
        if (dest) {
          ev.preventDefault();
          dest.scrollIntoView({ behavior: 'smooth' });
        }
      });
    })();
  </script>`;
  html = html.replace(/<\/body>/i, `${routeMapScript}\n</body>`);

  const outPath = path.join(ROOT_DIR, 'local-preview.html');
  fs.writeFileSync(outPath, html, 'utf8');
  console.log(`[preview] 已生成独立单文件本地预览: ${outPath} (${(html.length / 1024).toFixed(1)} KB)`);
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
