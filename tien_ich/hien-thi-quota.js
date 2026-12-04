// Hien thi quota 5h / 7d cua Claude, Codex, Google Antigravity tren thanh trang thai VS Code — Sep chot 26/10/2026.
// 27/10/2026: logo thay chu, tooltip co goi / ngay den han / email, 5 phut hoi 1 lan va cac cua so dung chung ket qua.
// 14/11/2026: sua loi khong doc duoc quota Antigravity sau khi agy tu cap nhat len 1.5.9 (ma csrf chuyen sang bien moi truong).
// 28/10/2026: moi lan kiem tra (tu dong hay bam tay) hoi lai ca tai khoan, goi, ngay het han cung luc voi 5h / 7d — doi tai khoan khong con hien nham tai khoan cu.
// 21/11/2026: bo o Kilo Code / OpenRouter (Sep khong dung nua). Them luot reset quota mien phi cua Codex va Claude vao bang chi tiet,
//   kem nut "Dung luot reset nay" (hoi Sep xac nhan truoc khi dung). Thanh trang thai hien hop qua khi dang co luot reset chua dung.
// Chi DOC: khong lam moi token. Viec GHI duy nhat la dung luot reset khi Sep bam nut va xac nhan.
// Token chi gui cho dung nha cung cap cua no (Anthropic, OpenAI) hoac may chu Antigravity ngay tren may (127.0.0.1).
'use strict';
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const { execFile } = require('child_process');

const HOME = os.homedir();
const FILE_LOG = path.join(process.env.LOCALAPPDATA || HOME, 'TrungAI', 'hien_thi_quota.log');
const KHOA_NHO = 'hienThiQuota.boNho';
// moi cua so VS Code / Antigravity / Cursor deu chay 1 ban -> ghi ket qua ra file chung, cua so nao hoi roi thi cua so khac doc lai, khong hoi trung
const FILE_CHUNG = path.join(path.dirname(FILE_LOG), 'quota_chung.json');
const CACH_TOI_THIEU_MS = 120000; // quay lai cua so thi lam moi, nhung khong qua 1 lan / 2 phut
const NGUONG_VANG = 70;
const NGUONG_DO = 90;

function ghiLog(s) {
  try {
    fs.mkdirSync(path.dirname(FILE_LOG), { recursive: true });
    try { if (fs.statSync(FILE_LOG).size > 200000) fs.writeFileSync(FILE_LOG, ''); } catch (e) { /* chua co file */ }
    fs.appendFileSync(FILE_LOG, new Date().toISOString() + ' ' + s + '\n');
  } catch (e) { /* bo qua */ }
}

class LoiQuota extends Error {
  constructor(msg, loai) { super(msg); this.loai = loai || 'khac'; }
}

// ---------- tien ich ----------
function yeuCau(url, { method = 'GET', headers = {}, body = null, boQuaChungChi = false, timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body == null ? null : Buffer.from(body);
    const opt = {
      host: u.hostname, port: u.port || (u.protocol === 'http:' ? 80 : 443), path: u.pathname + u.search, method,
      headers: Object.assign({}, headers, data ? { 'Content-Length': data.length } : {}),
      rejectUnauthorized: !boQuaChungChi,
    };
    const r = (u.protocol === 'http:' ? http : https).request(opt, (rs) => {
      let b = '';
      rs.setEncoding('utf8');
      rs.on('data', (d) => { b += d; });
      rs.on('end', () => resolve({ status: rs.statusCode, body: b, headers: rs.headers }));
    });
    r.on('error', reject);
    r.setTimeout(timeout, () => r.destroy(new Error('het gio cho')));
    if (data) r.write(data);
    r.end();
  });
}

function docJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

const so = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const lamTron = (p) => Math.max(0, Math.min(100, Math.round(p)));

function conLai(ms) {
  if (ms == null) return '';
  let m = Math.max(0, Math.round((ms - Date.now()) / 60000));
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  if (d > 0) return d + 'd ' + h + 'h';
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

function gio(ms) {
  if (ms == null) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ' ' + p(d.getDate()) + '/' + p(d.getMonth() + 1);
}

function ngay(ms) {
  const d = new Date(ms);
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

// ngay den han da qua -> goi tu gia han hang thang, tinh toi ky tiep theo (cung ngay trong thang)
function toiHanTiepTheo(ms) {
  const d = new Date(ms); const goc = d.getDate();
  const homNay = new Date(); homNay.setHours(0, 0, 0, 0);
  for (let i = 0; d < homNay && i < 240; i++) {
    d.setDate(1); d.setMonth(d.getMonth() + 1);
    d.setDate(Math.min(goc, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return d.getTime();
}

// cua so { pct, reset } -> neu da qua gio lam moi thi coi nhu 0%
function hieuLuc(w) {
  if (!w) return null;
  if (w.reset != null && w.reset < Date.now()) return { pct: 0, reset: null, daLamMoi: true };
  return w;
}

// ---------- luot reset mien phi (21/11/2026) ----------
// moi hang chuyen ve chung 1 dang: { ds: [{ id, ten, con, tong, het, dungDuoc, lyDo, xoa: [], ghiChu }], ghiChu, loi }
const TEN_CUA_SO = {
  five_hour: '5 giờ', seven_day: '7 ngày', seven_day_overage_included: '7 ngày riêng Fable', seven_day_opus: '7 ngày Opus',
  seven_day_sonnet: '7 ngày Sonnet', seven_day_cowork: '7 ngày Cowork', seven_day_oauth_apps: '7 ngày app ngoài', seven_day_omelette: '7 ngày (khác)',
};
const LY_DO_RESET = {
  paused: 'đang tạm dừng', expired: 'đã hết hạn', cooldown: 'vừa dùng reset, đang phải chờ', blocked_five_hour: 'đang bị chặn ở giới hạn 5 giờ',
  blocked_seven_day: 'đang bị chặn ở giới hạn 7 ngày', cannot_clear: 'không có gì để làm mới', needs_limit: 'chỉ dùng được khi đã chạm giới hạn',
  unavailable: 'không dùng được lúc này', already_used: 'đã dùng rồi', not_limited: 'chưa chạm giới hạn', surface: 'chỉ dùng được trong Claude Code',
  no_grant: 'chưa được tặng lượt nào', tier: 'gói hiện tại không áp dụng', unknown_grant: 'không tìm thấy lượt này',
};
const lyDoReset = (x) => (x ? (LY_DO_RESET[x] || String(x).replace(/_/g, ' ')) : '');
const demReset = (rf) => (rf && Array.isArray(rf.ds) ? rf.ds.reduce((t, x) => t + (x.con > 0 ? x.con : 0), 0) : 0);

// ---------- Claude ----------
const dauClaude = (token) => ({ Authorization: 'Bearer ' + token, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'claude-code/2.1.310' });
// 21/11/2026: luot reset mien phi cua Claude chi tra ve khi hoi voi ten cua Claude Code dong lenh (CLI), ten khac may chu bao "surface"
function phienBanClaude() {
  try { const e = vscode.extensions.getExtension('anthropic.claude-code'); if (e && e.packageJSON && e.packageJSON.version) return e.packageJSON.version; } catch (e) { /* duoi */ }
  return '2.1.329';
}
const dauClaudeCli = (token) => Object.assign(dauClaude(token), { 'User-Agent': 'claude-cli/' + phienBanClaude() + ' (external, cli)' });

function docResetClaude(ce) {
  if (!ce || typeof ce !== 'object') return null;
  const ds = [];
  for (const g of Array.isArray(ce.grants) ? ce.grants : []) {
    if (!g || !g.id) continue;
    const con = so(g.resets_left) || 0;
    const xoa = (Array.isArray(g.clears) ? g.clears : []).map((k) => TEN_CUA_SO[k] || k);
    ds.push({
      id: String(g.id), ten: (xoa.length ? 'Reset ' + xoa.join(' + ') : ({ full: 'Reset toàn bộ', session: 'Reset 5 giờ', weekly: 'Reset 7 ngày' }[g.type] || 'Lượt reset')) + (g.label ? ' — ' + g.label : ''), con, tong: so(g.resets_total), het: g.ends_at ? Date.parse(g.ends_at) || null : null,
      dungDuoc: con > 0 && !!g.usable_now && !g.paused, lyDo: g.paused ? 'đang tạm dừng' : lyDoReset(g.unavailable_reason), xoa,
      ghiChu: g.gives_back_weekly ? 'Chỉ hoàn lại phần đã dùng của các ô ghi trên, ngày reset hằng tuần giữ nguyên.' : '',
    });
  }
  const cho = ce.cooldown_until ? Date.parse(ce.cooldown_until) : NaN;
  let ghiChu = '';
  if (ce.eligible === false && ce.ineligible_reason && ce.ineligible_reason !== 'no_grant') ghiChu = 'Claude báo chưa áp dụng: ' + lyDoReset(ce.ineligible_reason) + '.';
  if (!isNaN(cho) && cho > Date.now()) ghiChu += (ghiChu ? ' ' : '') + 'Phải chờ đến ' + gio(cho) + ' mới dùng tiếp được.';
  return { ds, ghiChu };
}

// lay ma to chuc (organization) cua dung tai khoan dang dang nhap: hoi ho so bang chinh token, khong duoc thi doc file tren may
async function toChucClaude(token) {
  try {
    const r = await yeuCau('https://api.anthropic.com/api/oauth/profile', { headers: dauClaude(token) });
    if (r.status === 200) { const u = ((JSON.parse(r.body) || {}).organization || {}).uuid; if (u) return u; }
  } catch (e) { /* duoi */ }
  try { return docJson(path.join(HOME, '.claude.json')).oauthAccount.organizationUuid || null; } catch (e) { return null; }
}

async function dungResetClaude(id) {
  let o;
  try { o = docJson(path.join(HOME, '.claude', '.credentials.json')).claudeAiOauth; } catch (e) { /* duoi */ }
  if (!o || !o.accessToken) throw new Error('Chưa đăng nhập Claude Code trên máy này.');
  const org = await toChucClaude(o.accessToken);
  if (!org) throw new Error('Không tìm được mã tài khoản Claude để dùng lượt reset.');
  const r = await yeuCau('https://api.anthropic.com/api/organizations/' + encodeURIComponent(org) + '/reset_rate_limits', {
    method: 'POST', timeout: 25000, headers: Object.assign(dauClaudeCli(o.accessToken), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ program: 'cedar_ember', grant_id: id, request_id: crypto.randomUUID() }),
  });
  if (r.status === 401 || r.status === 403) throw new Error('Đăng nhập Claude hết hạn — mở Claude Code dùng 1 lần rồi bấm lại.');
  if (r.status === 429) throw new Error('Anthropic đang giới hạn tần suất, thử lại sau ít phút. Lượt reset chưa bị dùng.');
  if (r.status !== 200) throw new Error('Anthropic trả mã ' + r.status + '. Lượt reset chưa bị dùng.');
  const j = JSON.parse(r.body) || {};
  const conLaiLuot = so(j.resets_left) != null ? ' · còn ' + j.resets_left + ' lượt' : '';
  if (j.result === 'reset') {
    const xoa = (Array.isArray(j.cleared) ? j.cleared : []).map((k) => TEN_CUA_SO[k] || k).join(', ');
    return { tot: true, tin: 'Đã reset quota Claude' + (xoa ? ': làm mới ' + xoa : '') + conLaiLuot + '.' };
  }
  const vi = { already_used: 'Lượt này đã được dùng rồi', not_limited: 'Claude báo chưa chạm giới hạn nên chưa cho dùng', cooldown: 'Vừa dùng reset gần đây, phải chờ thêm' };
  const lyDo = j.reason && j.reason !== j.result ? ' (' + lyDoReset(j.reason) + ')' : '';
  return { tot: false, tin: (vi[j.result] || 'Claude chưa cho dùng lượt này lúc này') + lyDo + '.' + (j.result === 'already_used' ? '' : ' Lượt reset vẫn còn nguyên.') };
}

// tai khoan + goi + ngay den han: hoi lai MOI lan kiem tra (28/10/2026: truoc giu 6 tieng nen doi tai khoan van hien email / ngay cua tai khoan cu)
// Anthropic khong tra ngay gia han -> tu tinh: dang dung thu = ngay mua + 7 ngay, con lai gia han hang thang tu ngay mua
async function layTkClaude(o) {
  let a = {};
  try { a = docJson(path.join(HOME, '.claude.json')).oauthAccount || {}; } catch (e) { /* duoi */ }
  let ma = a.accountUuid || a.emailAddress || null; let email = a.emailAddress || null; let mua = a.subscriptionCreatedAt || null;
  let goi = o.subscriptionType || ''; let dungThu = false;
  try {
    const r = await yeuCau('https://api.anthropic.com/api/oauth/profile', { headers: dauClaude(o.accessToken) });
    if (r.status === 200) {
      // ho so lay bang chinh token dang dung -> dung tai khoan dang dang nhap, khong tron so cua file tren may
      const j = JSON.parse(r.body); const acc = j.account || {}; const org = j.organization || {};
      ma = acc.uuid || acc.email || ma;
      email = acc.email || null;
      mua = org.subscription_created_at || null;
      goi = String(org.organization_type || '').replace(/^claude_/, '') || goi;
      dungThu = org.subscription_status === 'trialing';
    }
  } catch (e) { /* dung so tren may */ }
  const t = mua ? Date.parse(mua) : NaN;
  return { goi, tk: { ma, email, denHan: isNaN(t) ? null : t + (dungThu ? 7 * 86400000 : 0), uocTinh: true, dungThu } };
}

async function layClaude() {
  let o;
  try { o = docJson(path.join(HOME, '.claude', '.credentials.json')).claudeAiOauth; } catch (e) { /* duoi */ }
  if (!o || !o.accessToken) throw new LoiQuota('Chưa đăng nhập Claude Code trên máy này.', 'dangnhap');
  const tg = await layTkClaude(o);
  try {
    // 21/11/2026: hoi kem luot reset mien phi (cedar_ember) trong cung 1 lan, khong tang so lan hoi (Anthropic tra 429 neu hoi day)
    const r = await yeuCau('https://api.anthropic.com/api/oauth/usage?cedar_ember=1&skip_spend=1', { headers: dauClaudeCli(o.accessToken) });
    if (r.status === 401 || r.status === 403) throw new LoiQuota('Đăng nhập Claude hết hạn — mở Claude Code dùng 1 lần là tự làm mới.', 'dangnhap');
    if (r.status === 429) throw new LoiQuota('Anthropic tạm giới hạn tần suất hỏi quota, sẽ tự thử lại.', 'cho');
    if (r.status !== 200) throw new LoiQuota('Anthropic trả mã ' + r.status + '.');
    const j = JSON.parse(r.body);
    const cua = (x) => (x && so(x.utilization) != null ? { pct: x.utilization, reset: x.resets_at ? Date.parse(x.resets_at) : null } : null);
    const them = [];
    for (const [k, ten] of [['seven_day_opus', 'Opus 7d'], ['seven_day_sonnet', 'Sonnet 7d']]) {
      const w = cua(j[k]);
      if (w) them.push(ten + ': ' + lamTron(w.pct) + '%');
    }
    return { goi: tg.goi, h5: cua(j.five_hour), d7: cua(j.seven_day), them, tk: tg.tk, resetFree: docResetClaude(j.cedar_ember) };
  } catch (e) { e.tamThoi = tg; throw e; } // hoi quota loi van bao tai khoan hien tai cho layMot
}

// ---------- Codex ----------
function phanCuaSoCodex(items) {
  // items: [{ pct, reset, giay }] -> { h5, d7 } phan loai theo do dai cua so
  const kq = { h5: null, d7: null };
  for (const it of items) {
    if (!it || it.pct == null) continue;
    if (it.giay != null && it.giay <= 6 * 3600) kq.h5 = { pct: it.pct, reset: it.reset };
    else kq.d7 = { pct: it.pct, reset: it.reset };
  }
  return kq;
}

function dauCodex() {
  const t = (docJson(path.join(HOME, '.codex', 'auth.json')) || {}).tokens || {};
  if (!t.access_token) throw new LoiQuota('Chưa đăng nhập Codex bằng ChatGPT.', 'dangnhap');
  return { Authorization: 'Bearer ' + t.access_token, 'ChatGPT-Account-Id': t.account_id || '', 'User-Agent': 'codex_cli_rs' };
}

// 21/11/2026: luot reset mien phi cua Codex. Trang usage chi bao so luot -> co luot moi hoi them danh sach chi tiet (ten, han dung)
async function layResetCodex(hdr, tom) {
  if (!tom || typeof tom !== 'object') return null;
  const soLuot = so(tom.available_count) || 0;
  // OpenAI bao "chua can dung" khi chua co gioi han nao can lam moi
  const ghiChu = soLuot > 0 && so(tom.applicable_available_count) === 0 ? 'OpenAI báo lúc này chưa cần dùng — nên để dành đến khi sắp hết quota.' : '';
  if (soLuot <= 0) return { ds: [], ghiChu: '' };
  try {
    const r = await yeuCau('https://chatgpt.com/backend-api/wham/rate-limit-reset-credits', { headers: hdr });
    if (r.status !== 200) throw new Error('mã ' + r.status);
    const j = JSON.parse(r.body) || {};
    const ds = (Array.isArray(j.credits) ? j.credits : []).filter((c) => c && c.id && c.status === 'available').map((c) => ({
      id: String(c.id), ten: c.reset_type === 'codex_rate_limits' ? 'Reset toàn bộ (5 giờ + 7 ngày)' : (c.title || 'Lượt reset'), con: 1, tong: 1,
      het: c.expires_at ? Date.parse(c.expires_at) || null : null, dungDuoc: c.is_supported_by_plan !== false,
      lyDo: c.is_supported_by_plan === false ? 'gói hiện tại không áp dụng' : '', xoa: c.reset_type === 'codex_rate_limits' ? ['5 giờ', '7 ngày'] : [], ghiChu: '',
    }));
    return { ds, ghiChu };
  } catch (e) {
    return { ds: [], ghiChu, loi: 'Có ' + soLuot + ' lượt reset nhưng chưa đọc được chi tiết (' + e.message + ').' };
  }
}

async function dungResetCodex(id) {
  const r = await yeuCau('https://chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume', {
    method: 'POST', timeout: 25000, headers: Object.assign(dauCodex(), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ credit_id: id, redeem_request_id: crypto.randomUUID() }),
  });
  if (r.status === 401 || r.status === 403) throw new Error('Đăng nhập Codex hết hạn — mở Codex dùng 1 lần rồi bấm lại.');
  if (r.status !== 200) throw new Error('OpenAI trả mã ' + r.status + '. Lượt reset chưa bị dùng.');
  const j = JSON.parse(r.body) || {};
  const ma = j.code || j.outcome || j.result || '';
  if (ma === 'reset' || ma === 'redeemed' || (so(j.windows_reset) || 0) > 0) return { tot: true, tin: 'Đã reset quota Codex: làm mới 5 giờ và 7 ngày.' };
  const vi = {
    nothing_to_reset: 'OpenAI báo hiện chưa có giới hạn nào cần làm mới. Lượt reset vẫn còn nguyên.',
    no_credit: 'Không còn lượt reset này (có thể đã dùng hoặc hết hạn).',
    already_redeemed: 'Lượt này đã được dùng rồi.',
  };
  return { tot: false, tin: vi[ma] || ('OpenAI trả kết quả "' + ma + '". Bấm làm mới để xem lượt còn hay không.') };
}

async function layCodexApi() {
  const hdr = dauCodex();
  const r = await yeuCau('https://chatgpt.com/backend-api/wham/usage', { headers: hdr });
  if (r.status === 401 || r.status === 403) throw new LoiQuota('Đăng nhập Codex hết hạn — mở Codex dùng 1 lần là tự làm mới.', 'dangnhap');
  if (r.status !== 200) throw new LoiQuota('OpenAI trả mã ' + r.status + '.');
  const j = JSON.parse(r.body);
  const rl = j.rate_limit || {};
  const chuyen = (w) => (w ? {
    pct: so(w.used_percent),
    reset: so(w.reset_at) != null ? w.reset_at * 1000 : (so(w.reset_after_seconds) != null ? Date.now() + w.reset_after_seconds * 1000 : null),
    giay: so(w.limit_window_seconds),
  } : null);
  const kq = phanCuaSoCodex([chuyen(rl.primary_window), chuyen(rl.secondary_window)]);
  return { goi: j.plan_type || '', h5: kq.h5, d7: kq.d7, them: [], resetFree: await layResetCodex(hdr, j.rate_limit_reset_credits) };
}

// du phong: dong "rate_limits" moi nhat Codex ghi trong file phien lam viec
// sau: chi nhan file ghi sau lan dang nhap / lam moi token gan nhat, tranh lay nham so cua tai khoan truoc
function layCodexTuFile(sau) {
  const goc = path.join(HOME, '.codex', 'sessions');
  const moiNhat = (dir, loc) => {
    let ds; try { ds = fs.readdirSync(dir); } catch (e) { return []; }
    return ds.filter(loc).sort().reverse();
  };
  for (const y of moiNhat(goc, (n) => /^\d{4}$/.test(n))) {
    for (const m of moiNhat(path.join(goc, y), (n) => /^\d{2}$/.test(n))) {
      for (const d of moiNhat(path.join(goc, y, m), (n) => /^\d{2}$/.test(n))) {
        const dir = path.join(goc, y, m, d);
        const files = moiNhat(dir, (n) => /^rollout-.*\.jsonl$/.test(n));
        for (const f of files) {
          const full = path.join(dir, f);
          const st = fs.statSync(full);
          if (sau && st.mtimeMs < sau) return null;
          const size = st.size;
          const fd = fs.openSync(full, 'r');
          try {
            const n = Math.min(size, 400000);
            const buf = Buffer.alloc(n);
            fs.readSync(fd, buf, 0, n, size - n);
            const dong = buf.toString('utf8').split('\n').reverse().find((l) => l.includes('"rate_limits"') && l.includes('used_percent'));
            if (!dong) continue;
            const rl = (JSON.parse(dong).payload || {}).rate_limits || {};
            const chuyen = (w) => (w ? { pct: so(w.used_percent), reset: so(w.resets_at) != null ? w.resets_at * 1000 : null, giay: so(w.window_minutes) != null ? w.window_minutes * 60 : null } : null);
            const kq = phanCuaSoCodex([chuyen(rl.primary), chuyen(rl.secondary)]);
            if (kq.h5 || kq.d7) return { goi: '', h5: kq.h5, d7: kq.d7, them: [], tuFile: true };
          } catch (e) { /* thu file khac */ } finally { fs.closeSync(fd); }
        }
      }
    }
  }
  return null;
}

// email + goi + ngay het han goi lay tu id_token trong ~/.codex/auth.json (khong goi mang), doc lai moi lan kiem tra
function tkCodex() {
  try {
    const a = docJson(path.join(HOME, '.codex', 'auth.json'));
    const t = a.tokens || {};
    const j = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString('utf8'));
    const au = j['https://api.openai.com/auth'] || {};
    const den = Date.parse(au.chatgpt_subscription_active_until || '');
    return {
      goi: au.chatgpt_plan_type || '',
      tk: { ma: au.chatgpt_user_id || j.email || t.account_id || null, email: j.email || null, denHan: isNaN(den) ? null : den },
      lamMoi: Date.parse(a.last_refresh || '') || null,
    };
  } catch (e) { return { goi: '', tk: {} }; }
}

// goi free khong co ngay het han (ngay trong token la cua goi tra phi cu, de vay se bi day sang thang sau)
function ghepGoiCodex(goi, tk) {
  const t = Object.assign({}, tk);
  if (/^free$/i.test(goi)) t.denHan = null;
  return { goi, tk: t };
}

async function layCodex() {
  const tg = tkCodex();
  let kq;
  try {
    kq = await layCodexApi();
  } catch (e) {
    kq = layCodexTuFile(tg.lamMoi);
    if (!kq) { e.tamThoi = ghepGoiCodex(tg.goi, tg.tk); throw e; }
  }
  return Object.assign(kq, ghepGoiCodex(kq.goi || tg.goi, tg.tk));
}

// ---------- Google Antigravity ----------
let agyNho = null; // { port, csrf } da chay duoc lan truoc

function timTienTrinhAgy() {
  return new Promise((resolve, reject) => {
    const ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $o=@(); foreach($p in @(Get-CimInstance Win32_Process -Filter \"Name='agy.exe'\")){ " +
      "$ports=@(Get-NetTCPConnection -State Listen -OwningProcess $p.ProcessId -ErrorAction SilentlyContinue | ForEach-Object LocalPort); " +
      "$o+=[pscustomobject]@{pid=$p.ProcessId;cmd=$p.CommandLine;ports=$ports} }; ConvertTo-Json -InputObject @($o) -Compress";
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, out) => {
      if (err) return reject(err);
      try {
        const arr = JSON.parse(out.trim() || '[]');
        // 14/11/2026: agy >= 1.5.2 khong con ghi --csrf_token tren dong lenh (truyen qua bien moi truong) -> van tra ve cong de thu bang ma lay tu tien ich Antigravity
        resolve((Array.isArray(arr) ? arr : [arr]).map((p) => ({
          csrf: ((p.cmd || '').match(/--csrf_token=(\S+)/) || [])[1] || null,
          ports: [].concat(p.ports || []),
        })));
      } catch (e) { reject(e); }
    });
  });
}

function goiAgy(port, csrf, ham, kieu) {
  return yeuCau((kieu || 'https') + '://127.0.0.1:' + port + '/exa.language_server_pb.LanguageServerService/' + ham, {
    method: 'POST', body: '{}', boQuaChungChi: true, timeout: 8000,
    headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': csrf },
  });
}

async function hoiAgy(port, csrf, kieu) {
  const r = await goiAgy(port, csrf, 'RetrieveUserQuotaSummary', kieu);
  if (r.status !== 200) return null;
  const j = JSON.parse(r.body);
  return j && j.response && Array.isArray(j.response.groups) ? j.response.groups : null;
}

// email + ten goi, hoi lai MOI lan kiem tra (28/10/2026: truoc giu 30 phut nen doi tai khoan Google van hien tai khoan cu)
// Google khong tra ngay gia han -> khong hien ngay
async function layTkAgy(port, csrf, kieu) {
  try {
    const r = await goiAgy(port, csrf, 'GetUserStatus', kieu);
    if (r.status === 200) {
      const u = (JSON.parse(r.body) || {}).userStatus || {};
      const goi = ((u.planStatus || {}).planInfo || {}).planName || (u.userTier || {}).name || '';
      return { goi, tk: { ma: u.email || null, email: u.email || null, denHan: null } };
    }
  } catch (e) { /* bo qua, lan sau hoi lai */ }
  return { goi: '', tk: {} };
}

function docNhomAgy(groups) {
  const cua = (g, window) => {
    const b = (g.buckets || []).find((x) => x.window === window);
    if (!b || so(b.remainingFraction) == null) return null;
    return { pct: (1 - b.remainingFraction) * 100, reset: b.resetTime ? Date.parse(b.resetTime) : null, tat: !!b.disabled };
  };
  const chinh = groups.find((g) => /gemini/i.test(g.displayName || '')) || groups[0];
  const them = [];
  for (const g of groups) {
    if (g === chinh) continue;
    const h5 = cua(g, '5h'); const d7 = cua(g, 'weekly');
    const mo = [];
    if (h5) mo.push('5h ' + lamTron(h5.pct) + '%' + (h5.tat ? ' (đang không áp dụng)' : ''));
    if (d7) mo.push('7d ' + lamTron(d7.pct) + '%' + (d7.pct >= 99.5 ? ' — hết, mở lại sau ' + conLai(d7.reset) : ''));
    them.push((g.displayName || 'Nhóm khác') + ': ' + mo.join(' · '));
  }
  const h5 = cua(chinh, '5h'); const d7 = cua(chinh, 'weekly');
  return { goi: '', nhom: chinh.displayName || '', h5, d7, them };
}

// 14/11/2026: agy ban moi (1.5.x, chay kieu --hub) giu ma csrf trong bien moi truong, khong con tren dong lenh.
// Tien ich Antigravity trong VS Code tra ra { csrfToken, port } -> lay ma tu do (chi doc, khong gui ra ngoai may).
function maTuTienIchAgy() {
  try {
    const ext = vscode.extensions.getExtension('google.google-antigravity');
    const x = ext && ext.isActive ? ext.exports : null;
    if (x && typeof x.csrfToken === 'string' && x.csrfToken) return { csrf: x.csrfToken, port: Number(x.port) || null };
  } catch (e) { /* bo qua */ }
  return null;
}

async function layAgy() {
  if (process.platform !== 'win32') throw new LoiQuota('Bản này mới hỗ trợ Windows.');
  const thu = async (port, csrf) => {
    for (const kieu of ['https', 'http']) {
      try { const g = await hoiAgy(port, csrf, kieu); if (g) return { port, csrf, kieu, g }; } catch (e) { /* thu kieu khac */ }
    }
    return null;
  };
  let kq = agyNho ? await thu(agyNho.port, agyNho.csrf) : null;
  if (!kq) {
    agyNho = null;
    const maVs = maTuTienIchAgy();
    if (maVs && maVs.port) kq = await thu(maVs.port, maVs.csrf);
    if (!kq) {
      let tt;
      try { tt = await timTienTrinhAgy(); } catch (e) { throw new LoiQuota('Không dò được tiến trình Antigravity: ' + e.message); }
      if (!tt.length) throw new LoiQuota('Antigravity (agy) chưa chạy — mở Antigravity là có số.', 'tat');
      for (const p of tt) {
        const cacMa = [p.csrf, maVs && maVs.csrf].filter(Boolean);
        for (const port of p.ports) {
          for (const ma of cacMa) { kq = await thu(port, ma); if (kq) break; }
          if (kq) break;
        }
        if (kq) break;
      }
    }
    if (!kq) throw new LoiQuota('Antigravity đang chạy nhưng chưa trả quota (chưa lấy được mã kết nối).', 'tat');
    agyNho = { port: kq.port, csrf: kq.csrf };
  }
  const tk = await layTkAgy(kq.port, kq.csrf, kq.kieu);
  return Object.assign(docNhomAgy(kq.g), { goi: tk.goi, tk: tk.tk });
}

// ---------- nut "Dung luot reset nay" trong bang chi tiet (21/11/2026) ----------
const LENH_DUNG_RESET = 'hienThiQuota.dungReset';
const dangDungReset = new Set();

async function dungReset(arg) {
  let a = (Array.isArray(arg) ? arg[0] : arg) || {};
  if (!a.id) {
    // goi tu bang lenh (Ctrl+Shift+P), khong kem luot cu the -> cho Sep chon trong danh sach luot dang dung duoc
    const ds = [];
    for (const m of NGUON) {
      if (!m.dungReset) continue;
      const rf = nho[m.id] && nho[m.id].data && nho[m.id].data.resetFree;
      for (const x of (rf && rf.ds) || []) {
        if (x.dungDuoc) ds.push({ label: m.ten + ': ' + x.ten, description: x.het ? 'hạn dùng ' + ngay(x.het) : '', thamSo: { nguon: m.id, id: x.id } });
      }
    }
    if (!ds.length) { vscode.window.showInformationMessage('Hiện chưa có lượt reset quota miễn phí nào dùng được (Codex, Claude).'); return; }
    const chon = await vscode.window.showQuickPick(ds, { title: 'Chọn lượt reset quota miễn phí muốn dùng' });
    if (!chon) return;
    a = chon.thamSo;
  }
  const n = NGUON.find((x) => x.id === a.nguon && x.dungReset);
  if (!n) return;
  if (dangDungReset.has(n.id)) { vscode.window.showInformationMessage('Đang dùng lượt reset ' + n.ten + ', Sếp chờ chút.'); return; }
  const d = (nho[n.id] && nho[n.id].data) || {};
  const r0 = ((d.resetFree && d.resetFree.ds) || []).find((x) => x.id === a.id) || { ten: a.id, xoa: [] };
  const h5 = hieuLuc(d.h5); const d7 = hieuLuc(d.d7);
  const hienTai = [h5 ? '5 giờ đã dùng ' + lamTron(h5.pct) + '%' : '', d7 ? '7 ngày đã dùng ' + lamTron(d7.pct) + '%' : ''].filter(Boolean).join(', ');
  const chiTiet = [
    'Lượt: ' + r0.ten,
    r0.xoa && r0.xoa.length ? 'Sẽ làm mới ngay: ' + r0.xoa.join(', ') : '',
    hienTai ? 'Hiện tại: ' + hienTai + (Math.max(h5 ? h5.pct : 0, d7 ? d7.pct : 0) < NGUONG_VANG ? ' (chưa gần hết, có thể để dành)' : '') : '',
    r0.het ? 'Hạn dùng: ' + gio(r0.het) + '/' + new Date(r0.het).getFullYear() : '',
    'Dùng rồi thì không lấy lại được.',
  ].filter(Boolean).join('\n');
  const DONG_Y = 'Dùng ngay';
  const chon = await vscode.window.showWarningMessage('Dùng lượt reset quota miễn phí của ' + n.ten + '?', { modal: true, detail: chiTiet }, DONG_Y);
  if (chon !== DONG_Y) return;
  dangDungReset.add(n.id);
  try {
    const kq = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Đang dùng lượt reset ' + n.ten + '...' }, () => n.dungReset(a.id));
    ghiLog(n.id + ': dung reset ' + a.id + ' -> ' + kq.tin);
    if (kq.tot) vscode.window.showInformationMessage('✅ ' + kq.tin);
    else vscode.window.showWarningMessage(kq.tin);
  } catch (e) {
    const tin = (e && e.message) || String(e);
    ghiLog(n.id + ': dung reset ' + a.id + ' loi: ' + tin);
    vscode.window.showErrorMessage('Chưa dùng được lượt reset ' + n.ten + ': ' + tin + ' Bấm ô ' + n.ten + ' để làm mới và xem lượt còn hay không.');
  } finally {
    dangDungReset.delete(n.id);
    await layMot(n, 0); // hoi lai ngay de thay so 5h / 7d va so luot moi
  }
}

// phan "Lượt reset miễn phí" trong bang chi tiet, moi luot dung duoc co nut bam
function veReset(md, n, rf) {
  if (!rf) return;
  const con = rf.ds.filter((x) => x.con > 0);
  const daHet = rf.ds.filter((x) => x.con <= 0);
  md.appendMarkdown('---\n\n**🎁 Lượt reset miễn phí: ' + (con.length ? demReset(rf) + ' lượt chưa dùng' : 'chưa có') + '**\n\n');
  for (const x of con) {
    const tom = [];
    if (x.tong != null && x.tong > 1) tom.push('còn ' + x.con + '/' + x.tong + ' lượt');
    if (x.xoa.length) tom.push('làm mới ' + x.xoa.join(' + '));
    if (x.het) tom.push('hạn dùng ' + gio(x.het) + '/' + new Date(x.het).getFullYear() + ' (còn ' + conLai(x.het) + ')');
    md.appendMarkdown('• ' + x.ten + (tom.length ? ' — ' + tom.join(' · ') : '') + '\n\n');
    if (x.ghiChu) md.appendMarkdown('_' + x.ghiChu + '_\n\n');
    if (x.dungDuoc) {
      const thamSo = encodeURIComponent(JSON.stringify([{ nguon: n.id, id: x.id }]));
      md.appendMarkdown('[▶ Dùng lượt reset này](command:' + LENH_DUNG_RESET + '?' + thamSo + ' "Bấm để dùng — sẽ hỏi lại trước khi dùng")\n\n');
    } else {
      md.appendMarkdown('_Chưa dùng được lúc này' + (x.lyDo ? ': ' + x.lyDo : '') + '._\n\n');
    }
  }
  for (const x of daHet) md.appendMarkdown('_' + x.ten + ': đã dùng hết._\n\n');
  if (rf.ghiChu) md.appendMarkdown('_' + rf.ghiChu + '_\n\n');
  if (rf.loi) md.appendMarkdown('⚠️ ' + rf.loi + '\n\n');
}

// ---------- giao dien ----------
const NGUON = [
  // bieuTuong: logo hang trong icons/ai-icons.woff (tao bang tao_font_icon.py), thanh trang thai chi hien logo, ten nam o tooltip
  { id: 'claude', ten: 'Claude', bieuTuong: '$(q4ai-claude)', uuTien: 103, lay: layClaude, dungReset: dungResetClaude, cauHinh: 'hienClaude', toiThieuMs: 300000 }, // Anthropic tra 429 neu hoi day
  { id: 'codex', ten: 'Codex', bieuTuong: '$(q4ai-codex)', uuTien: 102, lay: layCodex, dungReset: dungResetCodex, cauHinh: 'hienCodex' },
  { id: 'antigravity', ten: 'Antigravity', tenTooltip: 'Gemini', bieuTuong: '$(q4ai-antigravity)', uuTien: 101, lay: layAgy, cauHinh: 'hienAntigravity' },
];

let nho = {};          // id -> { data, luc }
let trangThai = {};    // id -> { dangLay, loi, loiLoai }
let muc = {};          // id -> StatusBarItem
let hen = null;
let ctx = null;
let lanFocusCuoi = 0;
const loiTruoc = {};

function cauHinh() { return vscode.workspace.getConfiguration('hienThiQuota'); }

function veMotMuc(n) {
  const item = muc[n.id];
  const bat = cauHinh().get(n.cauHinh, true);
  if (!bat) { item.hide(); return; }
  const kho = nho[n.id];
  const tt = trangThai[n.id] || {};
  const loi = tt.loi || '';
  const cu = !!loi;
  let text; let nen;
  const dau = n.bieuTuong + (cu ? ' $(warning)' : ''); // luon giu logo de biet o nao cua hang nao
  item.command = 'hienThiQuota.lamMoi';
  if (!kho || !kho.data) {
    text = dau + ' --';
  } else {
    const d = kho.data;
    const h5 = hieuLuc(d.h5); const d7 = hieuLuc(d.d7);
    // moi cua so kem thoi gian con lai toi luc reset, vd "5h 12% (4h 15m) · 7d 2% (2d 19h)"
    const phan = (nhan, w) => nhan + ' ' + lamTron(w.pct) + '%' + (w.reset != null ? ' (' + conLai(w.reset) + ')' : '');
    const thanh = [];
    if (h5) thanh.push(phan('5h', h5));
    if (d7) thanh.push(phan('7d', d7));
    text = dau + ' ' + (thanh.join(' · ') || '--');
    // co luot reset mien phi chua dung -> hien hop qua (kem so luot neu tu 2 luot), di chuot vao xem chi tiet va bam dung
    const soReset = demReset(d.resetFree);
    if (soReset > 0) text += ' $(gift)' + (soReset > 1 ? soReset : '');
    const cao = Math.max(h5 ? h5.pct : 0, d7 ? d7.pct : 0);
    if (!cu) {
      if (cao >= NGUONG_DO) nen = new vscode.ThemeColor('statusBarItem.errorBackground');
      else if (cao >= NGUONG_VANG) nen = new vscode.ThemeColor('statusBarItem.warningBackground');
    }
  }
  item.text = text;
  item.backgroundColor = nen;
  item.tooltip = veTooltip(n, kho, loi);
  item.show();
}

// thong tin tai khoan tu dong do duoc; ngay den han da qua thi day sang ky gia han ke tiep
function taiKhoan(d) {
  const tk = Object.assign({}, d && d.tk);
  if (tk.denHan != null) {
    const toi = toiHanTiepTheo(tk.denHan);
    if (toi !== tk.denHan) { tk.denHan = toi; tk.uocTinh = true; }
  }
  return tk;
}

// chi hien phan lay duoc (ngay den han, so du, email); thieu phan nao thi bo phan do
function dongTaiKhoan(n, d) {
  const tk = taiKhoan(d);
  const thoat = (s) => String(s).replace(/[\\`*_[\]<>]/g, '\\$&');
  let s = '**' + (n.tenTooltip || n.ten) + (d && d.goi ? ' (' + String(d.goi).toLowerCase() + ')' : '') + '**';
  if (tk.denHan != null) s += ' > ' + ngay(tk.denHan);
  if (tk.soDu != null) s += ' | số dư: $' + tk.soDu.toFixed(2);
  if (tk.email) s += ' | ' + thoat(tk.email);
  return { s, tk };
}

function veTooltip(n, kho, loi) {
  const md = new vscode.MarkdownString('', true);
  md.isTrusted = { enabledCommands: [LENH_DUNG_RESET] }; // chi cho phep dung nut "Dung luot reset nay"
  const d = kho && kho.data;
  const { s: dau, tk } = dongTaiKhoan(n, d);
  md.appendMarkdown(dau + '\n\n');
  if (d) {
    const dong = (nhan, w0) => {
      const w = hieuLuc(w0);
      if (!w) return;
      const them = w.daLamMoi ? ' — đã làm mới' : (w.reset != null ? ' — làm mới sau ' + conLai(w.reset) + ' (' + gio(w.reset) + ')' : '');
      md.appendMarkdown(nhan + ': **' + lamTron(w.pct) + '%** đã dùng' + (w0 && w0.tat ? ' (đang không áp dụng)' : '') + them + '\n\n');
    };
    dong('5 giờ', d.h5);
    dong('7 ngày', d.d7);
    for (const t of d.them || []) md.appendMarkdown(t + '\n\n');
    if (d.tuFile) md.appendMarkdown('_Số lấy từ lần dùng Codex gần nhất (chưa hỏi được máy chủ)._\n\n');
    if (tk.uocTinh && tk.denHan != null) md.appendMarkdown('_Ngày đến hạn là ước tính' + (tk.dungThu ? ' (đang dùng thử 7 ngày)' : '') + ' — gia hạn hằng tháng._\n\n');
    veReset(md, n, d.resetFree);
    md.appendMarkdown('Cập nhật lúc ' + gio(kho.luc) + '\n\n');
  }
  if (loi) md.appendMarkdown('⚠️ ' + loi + '\n\n');
  md.appendMarkdown('_Bấm vào ô trên thanh trạng thái để làm mới ngay._');
  return md;
}

function veTatCa() { for (const n of NGUON) veMotMuc(n); }

// ---------- file chung giua cac cua so: id -> { luc (lan hoi), dangLay, data, dataLuc, loi, loiLoai } ----------
function docChung() { try { return docJson(FILE_CHUNG); } catch (e) { return {}; } }

function ghiChung(id, v) {
  try {
    const c = docChung(); c[id] = v;
    fs.mkdirSync(path.dirname(FILE_CHUNG), { recursive: true });
    const tam = FILE_CHUNG + '.' + process.pid + '.tmp';
    fs.writeFileSync(tam, JSON.stringify(c));
    fs.renameSync(tam, FILE_CHUNG);
  } catch (e) { /* bo qua, lan sau ghi lai */ }
}

// lay ket qua cua so khac da hoi ve hien len cua so nay
function apDungChung(n, c) {
  const tt = trangThai[n.id] = trangThai[n.id] || {};
  if (tt.dangLay || !c || !c.luc) return;
  if (c.data && (!nho[n.id] || (nho[n.id].luc || 0) < c.dataLuc)) nho[n.id] = { data: c.data, luc: c.dataLuc };
  tt.loi = c.loi || '';
  tt.loiLoai = c.loiLoai || '';
  veMotMuc(n);
}

const chuKyMs = () => Math.max(60, Number(cauHinh().get('chuKyGiay', 300)) || 300) * 1000;

// tuoi: ket qua (cua bat ky cua so nao) moi hon so ms nay thi dung lai, khong hoi mang. 0 = bam tay, hoi ngay
async function layMot(n, tuoi) {
  const tt = trangThai[n.id] = trangThai[n.id] || {};
  if (tt.dangLay) return;
  if (!cauHinh().get(n.cauHinh, true)) { veMotMuc(n); return; }
  const c = docChung()[n.id] || {};
  if (tuoi > 0) {
    if (c.dangLay && Date.now() - c.dangLay < 30000) return; // cua so khac dang hoi, xong se tu hien qua file chung
    if (c.luc && Date.now() - c.luc < Math.max(tuoi, n.toiThieuMs || 0)) { apDungChung(n, c); return; }
  }
  tt.dangLay = true;
  ghiChung(n.id, Object.assign({}, c, { dangLay: Date.now() }));
  let moi = Object.assign({}, c, { dangLay: 0, luc: Date.now() });
  try {
    const data = await n.lay();
    nho[n.id] = { data, luc: Date.now() };
    tt.loi = '';
    tt.loiLoai = '';
    loiTruoc[n.id] = '';
    moi = Object.assign(moi, { data, dataLuc: nho[n.id].luc, loi: '', loiLoai: '' });
    try { ctx.globalState.update(KHOA_NHO, nho); } catch (e) { /* bo qua */ }
  } catch (e) {
    tt.loi = (e && e.message) || String(e);
    tt.loiLoai = (e && e.loai) || 'khac';
    if (loiTruoc[n.id] !== tt.loi) { loiTruoc[n.id] = tt.loi; ghiLog(n.id + ': ' + tt.loi); }
    // hoi quota loi nhung biet tai khoan hien tai: neu da doi tai khoan thi bo so 5h / 7d cua tai khoan cu, chi hien tai khoan moi kem canh bao
    const tg = e && e.tamThoi;
    const cuData = nho[n.id] && nho[n.id].data;
    if (tg && tg.tk && tg.tk.ma && (!cuData || (cuData.tk || {}).ma !== tg.tk.ma)) {
      nho[n.id] = { data: tg, luc: Date.now() };
      moi = Object.assign(moi, { data: tg, dataLuc: nho[n.id].luc });
      try { ctx.globalState.update(KHOA_NHO, nho); } catch (e2) { /* bo qua */ }
    }
    moi = Object.assign(moi, { loi: tt.loi, loiLoai: tt.loiLoai });
  } finally {
    tt.dangLay = false;
    ghiChung(n.id, moi);
    veMotMuc(n);
  }
}

function layTatCa(tuoi) { return Promise.all(NGUON.map((n) => layMot(n, tuoi))); }

function datLich() {
  if (hen) clearInterval(hen);
  const ms = chuKyMs();
  hen = setInterval(() => layTatCa(ms - 20000), ms);
}

function docLaiChung() {
  const c = docChung();
  for (const n of NGUON) apDungChung(n, c[n.id]);
}

function activate(context) {
  ctx = context;
  nho = context.globalState.get(KHOA_NHO, {}) || {};
  const lenh = 'hienThiQuota.lamMoi';
  context.subscriptions.push(
    vscode.commands.registerCommand(lenh, () => { layTatCa(0); }),
    vscode.commands.registerCommand(LENH_DUNG_RESET, dungReset)
  );
  for (const n of NGUON) {
    const it = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, n.uuTien);
    it.name = 'Quota ' + n.ten;
    muc[n.id] = it;
    context.subscriptions.push(it);
  }
  veTatCa();
  layTatCa(CACH_TOI_THIEU_MS);
  datLich();
  fs.watchFile(FILE_CHUNG, { interval: 5000 }, docLaiChung); // cua so khac vua hoi xong -> hien ngay
  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((s) => {
      if (s.focused && Date.now() - lanFocusCuoi > CACH_TOI_THIEU_MS) { lanFocusCuoi = Date.now(); layTatCa(CACH_TOI_THIEU_MS); }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('hienThiQuota')) return;
      if (e.affectsConfiguration('hienThiQuota.chuKyGiay')) datLich();
      veTatCa();
      layTatCa(CACH_TOI_THIEU_MS);
    }),
    { dispose() { if (hen) clearInterval(hen); fs.unwatchFile(FILE_CHUNG, docLaiChung); } }
  );
}

function deactivate() { if (hen) clearInterval(hen); fs.unwatchFile(FILE_CHUNG, docLaiChung); }

module.exports = { activate, deactivate };
