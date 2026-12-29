'use strict';
// 職責：在自己的電腦開「試用網站」——畫面用這個資料夾的程式，資料連「測試資料庫」（test/config.json）。
// 不負責：正式網站（那是 Vercel）；自動化測試（run.js）。
// 安全：只聽 127.0.0.1（別台電腦連不進來）；test/config.json 若指向普宜正式資料庫就拒絕啟動。
// 執行：雙擊 test\試用網站.bat。要相容 Node 12。2026-12-29 新增。
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { exec } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8765;
const PROD_REF = 'yiowkvxwvwpzebdriksu';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const PUBLIC = ['ui', 'domain', 'config'];   // 只提供網站會用到的資料夾
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 正式的 config.js 換成測試資料庫的連線；其他規則設定照舊 */
function testConfig(src, cfg) {
  const out = src
    .replace(/(SUPABASE_URL:\s*')[^']*'/, (m, a) => a + cfg.SUPABASE_URL + "'")
    .replace(/(SUPABASE_ANON_KEY:\s*')[^']*'/, (m, a) => a + cfg.SUPABASE_ANON_KEY + "'")
    .replace(/(TEMPLE_NAME:\s*')[^']*'/, (m, a) => a + "【試用】測試精舍'")
    .replace(/(UNIT_ID:\s*')[^']*'/, (m, a) => a + "TESTUNIT'");
  if (out.indexOf(PROD_REF) !== -1 || out.indexOf(cfg.SUPABASE_URL) === -1) throw new Error('設定檔替換失敗，為了安全不啟動');
  return out;
}

function startPage(cfg) {
  const link = (href, t, d) => `<a href="${href}" target="_blank"><b>${t}</b><span>${d}</span></a>`;
  return `<!DOCTYPE html><html lang="zh-Hant"><meta charset="utf-8"><title>補課系統 試用網站</title>
<style>body{font:18px/1.7 "Microsoft JhengHei",sans-serif;background:#FAF5EE;color:#333;max-width:820px;margin:30px auto;padding:0 20px}
h1{color:#6F2A2C;font-size:28px}a{display:block;background:#fff;border:2px solid #6F2A2C;border-radius:12px;padding:14px 20px;margin:12px 0;text-decoration:none;color:#6F2A2C;font-size:20px}
a span{display:block;color:#555;font-size:17px}code{background:#fff;border:1px solid #ddd;border-radius:6px;padding:2px 8px}.ok{background:#E8F3E4;border-radius:10px;padding:12px 18px}</style>
<h1>補課系統 試用網站</h1>
<p class="ok">這裡連的是<b>測試資料庫</b>，都是假資料，怎麼按都不會影響普宜。<br>不用了，把黑色視窗關掉就好。</p>
${link('/ui/admin/', '① 後台', `帳號 ${esc(cfg.ADMIN_EMAIL || '（未設定）')}　密碼 ${esc(cfg.ADMIN_PASSWORD || '（未設定）')}　→ 補課規定設定 → 最上面「以 CTIS 為準」`)}
${link('/ui/kiosk/', '② 義工櫃台', `帳號 ${esc(cfg.STAFF_USERNAME || '（未設定）')}　密碼 ${esc(cfg.STAFF_PASSWORD || '（未設定）')}　→ 看上方三個「現場登記」按鈕`)}
${link('/ui/login/', '③ 學員、班長', '學員編號 900000001（測試甲）；班長編號 900000002（測試乙）')}
<p>開關打開或關掉後，其他頁面要按 <code>F5</code> 才會跟著變。</p></html>`;
}

function rpc(cfg, name, params) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(params || {});
    const u = new URL(cfg.SUPABASE_URL + '/rest/v1/rpc/' + name);
    const req = https.request({ hostname: u.hostname, path: u.pathname, method: 'POST', headers: { apikey: cfg.SUPABASE_ANON_KEY, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      res => { res.resume(); res.on('end', () => res.statusCode < 400 ? resolve() : reject(new Error(name + ' HTTP ' + res.statusCode))); });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('連線逾時')));
    req.end(body);
  });
}

function createServer(cfg) {
  const configJs = testConfig(fs.readFileSync(path.join(ROOT, 'config', 'config.js'), 'utf8'), cfg);
  return http.createServer((req, res) => {
    const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    let p;
    try { p = decodeURIComponent(req.url.split('?')[0]); } catch (e) { return send(400, 'text/plain', 'bad request'); }
    if (p === '/') return send(200, TYPES['.html'], startPage(cfg));
    if (p === '/config/config.js') return send(200, TYPES['.js'], configJs);
    let file = path.normalize(path.join(ROOT, p));
    const rel = path.relative(ROOT, file).split(path.sep);
    if (rel[0] === '..' || PUBLIC.indexOf(rel[0]) === -1) return send(404, 'text/plain', 'not found');
    try {
      if (fs.statSync(file).isDirectory()) {
        if (!p.endsWith('/')) { res.writeHead(302, { Location: encodeURI(p) + '/' }); return res.end(); }
        file = path.join(file, 'index.html');
      }
      send(200, TYPES[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
    } catch (e) { send(404, 'text/plain', 'not found'); }
  });
}

async function main() {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.indexOf(PROD_REF) !== -1) throw new Error('test/config.json 指向的不是測試資料庫，已停止');
  console.log('準備測試資料中…');
  try {
    await rpc(cfg, 'test_reseed'); await rpc(cfg, 'test_set_ctis_mirror', { p_on: false });
    console.log('測試資料已重建成今天，開關先設成「關閉」。');
  } catch (e) { console.log('⚠ 連不到測試資料庫（' + e.message + '）。請確認 Supabase 的 puyi-buke-test 沒有暫停，再重開一次。'); }
  const server = createServer(cfg);
  server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? '試用網站已經開著了，請看瀏覽器，或先關掉另一個黑色視窗。' : e.message); process.exit(1); });
  server.listen(PORT, '127.0.0.1', () => {
    console.log('\n試用網站已開啟：http://localhost:' + PORT + '/\n用完把這個黑色視窗關掉就好。');
    if (process.platform === 'win32') exec('start "" http://localhost:' + PORT + '/');
  });
}

module.exports = { testConfig, createServer };
if (require.main === module) main().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
