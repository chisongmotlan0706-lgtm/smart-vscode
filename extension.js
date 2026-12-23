// Smart VScode by Quam (Sếp chốt 04/12/2026): mang Bộ Cài AI trong extension + tự cập nhật.
//  - Gộp luôn 2 extension phụ cũ (Sếp chốt 04/12/2026: chỉ 1 extension duy nhất), mã nằm trong thư mục tien_ich/:
//    Tự động Accept (Antigravity), Hiển thị quota Claude/Codex/Antigravity, Đồng bộ Telegram, Cập nhật khi mở (chỉ VS Code).
//    Máy còn extension phụ cũ thì gỡ đi; lần mở đó phần trùng chưa chạy (tránh trùng lệnh), lần mở sau chạy đủ.
//  - Gói sẵn bộ cài (thư mục kit/, đã xoá sạch key). Mỗi máy: bản mới -> chép bộ cài ra %LOCALAPPDATA%\BoCaiAI\bo_cai
//    (KHÔNG BAO GIỜ đè file API KEY của máy), chép phần chạy ngầm (cầu nối Telegram, hook...), vá cấu hình, ghi phien_ban.json.
//    Cầu nối Telegram thấy file mới thì tự chạy lại lúc rảnh và báo 1 dòng "đã lên bản ...".
//  - Tự nhận bản mới: CHỈ lúc vừa mở VS Code (1 lần mỗi lần mở), tải ngầm từ kho GitHub công khai, kiểm chữ ký Ed25519 + sha256,
//    cài vào VS Code nhưng TUYỆT ĐỐI KHÔNG tự khởi động lại VS Code: lần mở VS Code sau mới dùng bản mới.
//  - Máy phát hành (Case 09, có khoá ký trong %LOCALAPPDATA%\BoCaiAI\khoa_phat_hanh) giữ thư mục bộ cài gốc, không chép đè.
const vscode = require('vscode');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

const KHO_GITHUB = 'chisongmotlan0706-lgtm/smart-vscode';
const KHOA_CONG_KHAI = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAg7D6rBWoj+yQvKs5Hsl5ZMsV/2fVAlTsPV5T2eEQLug=\n-----END PUBLIC KEY-----\n';
const TEN_KEY = '03. API KEY (Sep sua o day).txt';
const MUC_KEY = ['GEMINI', 'GOOGLE CLOUD', 'OPENROUTER'];
const PHUT = 60 * 1000;
const CHO_KIEM_TRA = 20 * 1000; // vừa mở VS Code 20 giây mới xem bản mới (không làm chậm lúc mở)

let kenh, D, thanh, ctxG;

function duongDan() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const RIENG = path.join(local, 'BoCaiAI');
  return {
    RIENG,
    BO_CAI: path.join(RIENG, 'bo_cai'),
    F_PB: path.join(RIENG, 'phien_ban.json'),
    F_THU_MUC: path.join(RIENG, 'thu_muc_bo_cai.txt'),
    F_KEY_CU: path.join(RIENG, 'thu_muc_key_cu.txt'),
    F_LOG: path.join(RIENG, 'smart_vscode.log'),
    KHOA_PH: path.join(RIENG, 'khoa_phat_hanh', 'rieng.pem'),
  };
}

function ghi(s) {
  const dong = new Date().toLocaleString('vi-VN') + '  ' + s;
  try { kenh && kenh.appendLine(dong); } catch (e) { /* bỏ qua */ }
  try {
    fs.mkdirSync(D.RIENG, { recursive: true });
    try { if (fs.statSync(D.F_LOG).size > 1024 * 1024) fs.renameSync(D.F_LOG, D.F_LOG + '.cu'); } catch (e) { /* chưa có */ }
    fs.appendFileSync(D.F_LOG, dong + '\r\n');
  } catch (e) { /* bỏ qua */ }
}

const docText = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch (e) { return null; } };
const docJson = (f, mac) => { const t = docText(f); if (t == null) return mac; try { const o = JSON.parse(t); return o == null ? mac : o; } catch (e) { return mac; } };
const laThuMuc = (d) => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } };
const cungDuong = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const bam = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function ghiNguyenTu(f, du) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tam = f + '.smartvs-tam';
  fs.writeFileSync(tam, du);
  try { fs.renameSync(tam, f); } catch (e) { try { fs.unlinkSync(tam); } catch (e2) { /* bỏ qua */ } throw e; }
}

// Chép file nếu nội dung khác. Trả về true nếu vừa chép.
function chepNeuKhac(nguon, dich) {
  const moi = fs.readFileSync(nguon);
  let cu = null; try { cu = fs.readFileSync(dich); } catch (e) { /* chưa có */ }
  if (cu && cu.equals(moi)) return false;
  ghiNguyenTu(dich, moi);
  return true;
}

function thuMucBoCai() {
  const d = (docText(D.F_THU_MUC) || '').trim();
  return d && laThuMuc(d) ? d : null;
}
function kitHienTai() {
  return thuMucBoCai() || (laThuMuc(path.join(D.BO_CAI, 'he_thong')) ? D.BO_CAI : null);
}

// File key có ít nhất 1 dòng key thật ở mục [GEMINI]/[OPENROUTER] không (không đọc ra, chỉ đếm)
function coKey(f) {
  const t = docText(f);
  if (!t) return false;
  let muc = '';
  for (const l of t.split(/\r?\n/)) {
    const s = l.trim();
    const m = /^\[(.+)\]$/.exec(s);
    if (m) { muc = m[1].trim().toUpperCase(); continue; }
    if (s && !s.startsWith('#') && MUC_KEY.includes(muc)) return true;
  }
  return false;
}

// Chép cả thư mục; boQua(rel) = true thì bỏ qua file đó. Trả về số file vừa chép mới.
function saoThuMuc(nguon, dich, boQua) {
  let so = 0;
  const di = (con) => {
    for (const ten of fs.readdirSync(path.join(nguon, con))) {
      const rel = con ? path.join(con, ten) : ten;
      const n = path.join(nguon, rel);
      if (fs.statSync(n).isDirectory()) { di(rel); continue; }
      if (boQua && boQua(rel)) continue;
      try { if (chepNeuKhac(n, path.join(dich, rel.replace(/\.vsix\.goi$/i, '.vsix')))) so++; } catch (e) { ghi('Không chép được ' + rel + ': ' + e.message); }
    }
  };
  di('');
  return so;
}

// Máy đã từng dùng thư mục bộ cài cũ (vd ổ G: dùng chung): Sếp sửa key ở đó thì mở VS Code em lấy về (file mới hơn mới lấy)
function hopKeyCu() {
  const cu = (docText(D.F_KEY_CU) || '').trim();
  if (!cu || cungDuong(cu, D.BO_CAI)) return;
  const fCu = path.join(cu, TEN_KEY), fMoi = path.join(D.BO_CAI, TEN_KEY);
  try {
    if (!fs.existsSync(fCu) || !fs.existsSync(fMoi) || !coKey(fCu)) return;
    if (fs.statSync(fCu).mtimeMs <= fs.statSync(fMoi).mtimeMs + 2000) return;
    if (chepNeuKhac(fCu, fMoi)) ghi('Đã lấy file API KEY mới hơn từ thư mục bộ cài cũ.');
  } catch (e) { ghi('Không lấy được file API KEY từ thư mục cũ: ' + e.message); }
}

function timNode() {
  return new Promise((xong) => {
    cp.execFile('node', ['-v'], { windowsHide: true, timeout: 15000 }, (loi) => xong(loi ? null : 'node'));
  });
}
async function chayNode(f) {
  const node = await timNode();
  const env = Object.assign({}, process.env);
  let lenh = node;
  if (!node) { lenh = process.execPath; env.ELECTRON_RUN_AS_NODE = '1'; }
  return new Promise((xong) => {
    cp.execFile(lenh, ['--no-warnings', f], { env, windowsHide: true, timeout: 5 * PHUT, cwd: path.dirname(f), maxBuffer: 4 * 1024 * 1024 },
      (loi, ra, raLoi) => {
        const t = (String(ra || '') + String(raLoi || '')).trim();
        ghi(path.basename(f) + ': ' + (t ? t.replace(/\r?\n/g, ' | ') : '(xong)') + (loi ? ' [lỗi: ' + loi.message + ']' : ''));
        xong(!loi);
      });
  });
}

function khoaFile(f, hetHan) {
  try { if (Date.now() - fs.statSync(f).mtimeMs > hetHan) fs.unlinkSync(f); } catch (e) { /* chưa có */ }
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); return true; } catch (e) { return false; }
}

// ---------- Áp dụng bản đang chạy vào máy (chỉ khi bản trong extension khác bản máy đang dùng) ----------
async function apDung(ctx) {
  const pkg = ctx.extension ? ctx.extension.packageJSON : require(path.join(ctx.extensionPath, 'package.json'));
  const ban = pkg.version;
  const kitGoi = path.join(ctx.extensionPath, 'kit');
  const thongTin = docJson(path.join(ctx.extensionPath, 'ban.json'), {});
  if (!laThuMuc(kitGoi)) { ghi('Extension không có bộ cài kèm theo, bỏ qua.'); return null; }
  const laPH = fs.existsSync(D.KHOA_PH);
  hopKeyCu();
  const pb = docJson(D.F_PB, {});
  // Máy đã chạy bộ cài thì có thu_muc_bo_cai.txt. Thư mục trong đó có thể đang không vào được (vd ổ G: Google Drive chưa bật kịp)
  const cuGhi = (docText(D.F_THU_MUC) || '').trim();
  const daCai = !!cuGhi;
  const cu = cuGhi && laThuMuc(cuGhi) ? cuGhi : null;
  if (pb.ban === ban && (laPH || laThuMuc(path.join(D.BO_CAI, 'he_thong')))) return { doi: false, daCai };
  const fKhoa = path.join(D.RIENG, 'smart_vscode_dang_ap_dung.lock');
  if (!khoaFile(fKhoa, 10 * PHUT)) { ghi('Cửa sổ VS Code khác đang áp dụng bản mới.'); return null; }
  try {
    ghi('Áp dụng bản ' + ban + ' (máy đang dùng: ' + (pb.ban || 'chưa có') + ')' + (laPH ? ' [máy phát hành]' : ''));
    let kitDung = cu;
    if (!laPH) {
      fs.mkdirSync(D.BO_CAI, { recursive: true });
      const fKeyMoi = path.join(D.BO_CAI, TEN_KEY);
      const so = saoThuMuc(kitGoi, D.BO_CAI, (rel) => rel === TEN_KEY);
      ghi('Đã chép bộ cài ra ' + D.BO_CAI + ' (' + so + ' file mới/đổi).');
      // 2 file .vsix extension phụ của bản cũ: đã gộp vào Smart VScode, bỏ đi
      for (const f of ['auto-accept-hien-thi-quota-4ai.vsix', 'cap-nhat-khi-mo.vsix']) { try { fs.unlinkSync(path.join(D.BO_CAI, 'he_thong', f)); } catch (e) { /* không có */ } }
      if (!fs.existsSync(fKeyMoi)) {
        // File key của máy: lấy từ thư mục bộ cài đang dùng, không có thì từ bản cầu nối đang dùng, cuối cùng là mẫu trống
        const nguonKey = [cu && path.join(cu, TEN_KEY), path.join(D.RIENG, 'api_key.txt')].find((f) => f && coKey(f)) || path.join(kitGoi, TEN_KEY);
        fs.copyFileSync(nguonKey, fKeyMoi);
        ghi('Đã tạo file API KEY cho máy' + (nguonKey.startsWith(kitGoi) ? ' (mẫu trống).' : ' (giữ key máy đang dùng).'));
      }
      if (cuGhi && !cungDuong(cuGhi, D.BO_CAI)) {
        if (!fs.existsSync(D.F_KEY_CU)) ghiNguyenTu(D.F_KEY_CU, cuGhi);
        ghiNguyenTu(D.F_THU_MUC, D.BO_CAI);
        ghi('Bộ cài máy này giờ nằm ở ' + D.BO_CAI + ' (trước: ' + cuGhi + ').');
      }
      kitDung = D.BO_CAI;
    }
    if (daCai && kitDung) await capNhatMay(kitDung);
    ghiNguyenTu(D.F_PB, JSON.stringify({ ban, ghi_chu: thongTin.ghi_chu || '', luc: new Date().toISOString() }, null, 2));
    ghi('Xong bản ' + ban + '.');
    return { doi: true, daCai, banCu: pb.ban };
  } finally { try { fs.unlinkSync(fKhoa); } catch (e) { /* bỏ qua */ } }
}

// Cầu nối Telegram chạy ngầm ngoài VS Code (node.exe, bật cùng Windows). Extension chỉ chép file mới vào máy; bản cầu nối
// trước 9.2.0 KHÔNG biết tự chạy lại khi file đổi, nên trên các máy khác nó cứ chạy mã cũ trong bộ nhớ tới khi tắt máy.
// Mỗi lần mở VS Code: cầu nối đang chạy mà cũ hơn file trên đĩa quá 10 phút (bản mới tự chạy lại lúc rảnh trong 30 giây)
// và đang rảnh (không có AI nào đang chạy dưới nó) thì tắt nó; file .vbs bật lại bản mới sau 15 giây, không thì em tự bật.
const CAU_CU_HON = 10 * PHUT;
function chayPS(lenh) {
  return new Promise((xong) => cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lenh],
    { windowsHide: true, timeout: 60000 }, (loi, ra) => xong(loi ? '' : String(ra || ''))));
}
const PS_CAU = "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" -ErrorAction SilentlyContinue | Where-Object { " +
  "$_.CommandLine -match 'BoCaiAI[\\\\/]telegram_2_chieu\\.js\"?\\s*$' })";
async function cauNoiDangChay() {
  const ra = await chayPS(PS_CAU + " | ForEach-Object { $p = $_; $con = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId=' + $p.ProcessId) " +
    "-ErrorAction SilentlyContinue | Where-Object { $_.Name -notin @('powershell.exe','conhost.exe') }).Count; " +
    "'' + $p.ProcessId + '|' + ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds() + '|' + $con }");
  return ra.split(/\r?\n/).map((d) => /^(\d+)\|(\d+)\|(\d+)/.exec(d.trim())).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), luc: Number(m[2]), con: Number(m[3]) }));
}
async function chayLaiCauNoiCu() {
  const fCau = path.join(D.RIENG, 'telegram_2_chieu.js');
  const fVbs = path.join(D.RIENG, 'telegram_2_chieu.vbs');
  if (!fs.existsSync(fCau) || !fs.existsSync(path.join(D.RIENG, 'telegram.json'))) return;
  const fKhoa = path.join(D.RIENG, 'smart_vscode_chay_lai_cau_noi.lock');
  if (!khoaFile(fKhoa, 5 * PHUT)) return;
  try {
    const sua = fs.statSync(fCau).mtimeMs;
    const ds = await cauNoiDangChay();
    const cu = ds.filter((x) => x.luc && x.luc < sua - CAU_CU_HON);
    if (!cu.length) return;
    if (cu.some((x) => x.con > 0)) { ghi('Cầu nối Telegram đang chạy bản cũ nhưng AI đang làm việc: lần mở VS Code sau em chạy lại.'); return; }
    for (const x of cu) { try { process.kill(x.pid); } catch (e) { /* đã tắt */ } }
    ghi('Cầu nối Telegram đang chạy bản cũ (bật từ ' + new Date(cu[0].luc).toLocaleString('vi-VN') + '): đã tắt để chạy bản mới.');
    await new Promise((r) => setTimeout(r, 25000));
    if (!(await cauNoiDangChay()).length && fs.existsSync(fVbs)) {
      cp.spawn('wscript.exe', [fVbs], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      ghi('Đã bật lại cầu nối Telegram.');
    }
  } catch (e) { ghi('Chưa chạy lại được cầu nối Telegram: ' + e.message); }
  finally { try { fs.unlinkSync(fKhoa); } catch (e) { /* bỏ qua */ } }
}

// Phần chạy ngầm của máy: giống bộ cài chép (cai_may_moi.ps1 mục 4, 6d) nhưng không hỏi gì, không gọi AI (không tốn quota)
async function capNhatMay(kit) {
  const he = path.join(kit, 'he_thong');
  const ds = [
    ['hook_dong_bo.js', 'hook_dong_bo.js', false],
    ['cau_hinh_chung.json', 'cau_hinh_chung.json', false],
    ['luu_moc_moi_ngay.ps1', 'luu_moc_moi_ngay.ps1', true],
    ['khoi_dong_context_mode.mjs', path.join('context-mode', 'khoi_dong_context_mode.mjs'), true],
    ['opusenc.exe', 'opusenc.exe', true],
    ['telegram_2_chieu.js', 'telegram_2_chieu.js', true], // chép cuối: cầu nối thấy file đổi là tự chạy lại lúc rảnh
  ];
  for (const [nguon, dich, chiKhiCo] of ds) {
    const n = path.join(he, nguon), d = path.join(D.RIENG, dich);
    if (!fs.existsSync(n) || (chiKhiCo && !fs.existsSync(d))) continue;
    try {
      if (nguon.endsWith('.json')) JSON.parse(docText(n));
      if (chepNeuKhac(n, d)) ghi('Đã cập nhật ' + dich);
    } catch (e) { ghi('Chưa cập nhật được ' + dich + ': ' + e.message); }
  }
  for (const f of ['sua_loi_codex.js', 'sua_cau_hinh.js']) if (fs.existsSync(path.join(he, f))) await chayNode(path.join(he, f));
}

function timLenhCode() {
  let d = vscode.env.appRoot;
  for (let i = 0; i < 5; i++) {
    for (const ten of ['code.cmd', 'cursor.cmd', 'antigravity.cmd', 'windsurf.cmd']) {
      const f = path.join(d, 'bin', ten);
      if (fs.existsSync(f)) return f;
    }
    d = path.dirname(d);
  }
  return null;
}
async function caiVsix(f) {
  try { await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(f)); return; }
  catch (e) { ghi('Cài trong VS Code không được (' + e.message + '), thử bằng lệnh code...'); }
  const lenh = timLenhCode();
  if (!lenh) throw new Error('không tìm thấy lệnh code.cmd');
  const env = {};
  for (const k of Object.keys(process.env)) if (!/^(VSCODE_|ELECTRON_)/i.test(k)) env[k] = process.env[k];
  await new Promise((xong, hong) => cp.exec('"' + lenh + '" --install-extension "' + f + '" --force', { env, windowsHide: true, timeout: 5 * PHUT },
    (loi, ra, raLoi) => (loi ? hong(new Error(String(raLoi || loi.message).trim())) : xong())));
}

// ---------- Các tiện ích gộp vào (trước là 2 extension riêng của Sếp, gộp 04/12/2026) ----------
// Mỗi phần chạy riêng: phần này lỗi không kéo phần kia chết theo.
const TIEN_ICH = [
  { ten: 'Tự động Accept', modul: './tien_ich/tu-dong-accept' },
  { ten: 'Hiển thị quota', modul: './tien_ich/hien-thi-quota' },
  { ten: 'Đồng bộ Telegram', modul: './tien_ich/dong-bo-telegram' },
  // Chỉ VS Code (chỉ VS Code tắt tự cập nhật extension). Có thể nạp lại phần tiện ích nên chạy sau khi chép bộ cài xong.
  { ten: 'Cập nhật khi mở', modul: './tien_ich/cap-nhat-khi-mo', chiVSCode: true, sauApDung: true },
];
// Extension riêng cũ -> các phần trùng tên lệnh với nó (2 bên cùng chạy thì VS Code báo lỗi trùng lệnh)
const BAN_LE_CU = {
  'trung.auto-accept-hien-thi-quota-4ai': ['Tự động Accept', 'Hiển thị quota', 'Đồng bộ Telegram'],
  'trung.tu-dong-accept-antigravity': ['Tự động Accept'],
  'trung.hien-thi-quota': ['Hiển thị quota'],
  'trung.cap-nhat-khi-mo': ['Cập nhật khi mở'],
};
const dangChay = [];

// Gỡ extension riêng cũ còn trên máy. Trả về các phần phải chờ lần mở VS Code sau (bản cũ vẫn đang chạy tới lúc đó).
function goBanLeCu() {
  const bo = new Set();
  for (const id of Object.keys(BAN_LE_CU)) {
    if (!vscode.extensions.getExtension(id)) continue;
    BAN_LE_CU[id].forEach((t) => bo.add(t));
    vscode.commands.executeCommand('workbench.extensions.uninstallExtension', id).then(
      () => ghi('Đã gỡ extension phụ cũ ' + id + ' (đã gộp vào Smart VScode, lần mở VS Code sau chạy đủ).'),
      (e) => ghi('Chưa gỡ được extension phụ cũ ' + id + ': ' + e.message));
  }
  return bo;
}

function chayTienIch(context, ds, boQua) {
  const laVSCode = /visual studio code/i.test(vscode.env.appName || '');
  (async () => {
    for (const p of ds) {
      if (p.chiVSCode && !laVSCode) continue;
      if (boQua.has(p.ten)) { ghi('Phần "' + p.ten + '": chờ lần mở VS Code sau (extension phụ cũ còn đang chạy).'); continue; }
      try { const m = require(p.modul); dangChay.push(m); await m.activate(context); }
      catch (e) { ghi('Phần "' + p.ten + '" không khởi động được: ' + ((e && e.stack) || e)); }
    }
  })().catch((e) => ghi('Lỗi tiện ích: ' + e.message));
}

// ---------- Tự nhận bản mới (chỉ lúc vừa mở VS Code) ----------
function taiVe(url, toiDa, lan = 0) {
  return new Promise((xong, hong) => {
    const yc = https.get(url, { headers: { 'User-Agent': 'smart-vscode' }, timeout: 60000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && lan < 6) {
        res.resume();
        return xong(taiVe(new URL(res.headers.location, url).toString(), toiDa, lan + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return hong(new Error('HTTP ' + res.statusCode)); }
      const ds = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > toiDa) { yc.destroy(new Error('file quá lớn')); return; } ds.push(c); });
      res.on('end', () => xong(Buffer.concat(ds)));
      res.on('error', hong);
    });
    yc.on('timeout', () => yc.destroy(new Error('hết giờ chờ mạng')));
    yc.on('error', hong);
  });
}
function soSanhBan(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

async function kiemTraBanMoi(ctx, thuCong) {
  const ban = ctx.extension ? ctx.extension.packageJSON.version : require(path.join(ctx.extensionPath, 'package.json')).version;
  const goc = 'https://github.com/' + KHO_GITHUB + '/releases';
  const vo = JSON.parse((await taiVe(goc + '/latest/download/ban_moi.json', 64 * 1024)).toString('utf8'));
  if (!crypto.verify(null, Buffer.from(String(vo.du_lieu), 'utf8'), KHOA_CONG_KHAI, Buffer.from(String(vo.chu_ky), 'base64'))) {
    throw new Error('chữ ký bản mới không đúng, không cài');
  }
  const d = JSON.parse(vo.du_lieu);
  if (d.ten !== 'smart-vscode' || !/^\d+\.\d+\.\d+$/.test(d.ban) || !/^[\w.-]+\.vsix$/.test(d.vsix) || !/^[0-9a-f]{64}$/.test(d.sha256)) throw new Error('thông tin bản mới sai dạng');
  if (soSanhBan(d.ban, ban) <= 0) {
    ghi('Đang là bản mới nhất (' + ban + ').');
    if (thuCong) vscode.window.showInformationMessage('Smart VScode: đang là bản mới nhất (' + ban + ').');
    return;
  }
  if (ctx.globalState.get('choBan') === d.ban) {
    ghi('Bản ' + d.ban + ' đã tải về, mở lại VS Code là dùng.');
    hienThanh('cho', d.ban);
    if (thuCong) vscode.window.showInformationMessage('Smart VScode: bản ' + d.ban + ' đã tải sẵn, lần mở VS Code sau sẽ dùng.');
    return;
  }
  ghi('Có bản mới ' + d.ban + ', đang tải ngầm...');
  const buf = await taiVe(goc + '/download/v' + d.ban + '/' + d.vsix, 200 * 1024 * 1024);
  if (bam(buf) !== d.sha256) throw new Error('file tải về bị lỗi (sai mã kiểm tra), không cài');
  const f = path.join(os.tmpdir(), 'smart-vscode-' + d.ban + '.vsix');
  fs.writeFileSync(f, buf);
  await caiVsix(f);
  await ctx.globalState.update('choBan', d.ban);
  ghi('Đã tải và cài bản ' + d.ban + '. Lần mở VS Code sau sẽ dùng (không tự khởi động lại).');
  hienThanh('cho', d.ban);
  if (thuCong) vscode.window.showInformationMessage('Smart VScode: đã tải bản ' + d.ban + '. Lần mở VS Code sau sẽ dùng, em không tự khởi động lại VS Code.');
}

// Mỗi lần mở VS Code chỉ xem 1 lần (mở thêm cửa sổ, tải lại cửa sổ: không xem). Tiến trình cha của phần tiện ích = tiến trình chính của lần mở.
function vuaMoVSCode(ctx) {
  const thuMuc = ctx.globalStorageUri.fsPath;
  const khoa = path.join(thuMuc, 'lan_mo_' + process.ppid + '.lock');
  try { if (Date.now() - fs.statSync(khoa).mtimeMs > 3 * 24 * 60 * PHUT) fs.unlinkSync(khoa); } catch (e) { /* chưa có */ }
  try { fs.mkdirSync(thuMuc, { recursive: true }); fs.writeFileSync(khoa, String(Date.now()), { flag: 'wx' }); }
  catch (e) { return false; }
  for (const f of fs.readdirSync(thuMuc)) {
    if (f.startsWith('lan_mo_') && path.join(thuMuc, f) !== khoa) { try { fs.unlinkSync(path.join(thuMuc, f)); } catch (e) { /* bỏ qua */ } }
  }
  return true;
}

// ---------- Nút trên thanh trạng thái + menu ----------
function hienThanh(trangThai, banCho) {
  if (!thanh) return;
  const ban = ctxG.extension ? ctxG.extension.packageJSON.version : '';
  thanh.text = trangThai === 'cho' ? '$(sparkle) Smart ↑' : '$(sparkle) Smart';
  thanh.tooltip = 'Smart VScode by Quam ' + ban + (trangThai === 'cho' ? '\nĐã tải bản ' + banCho + ', lần mở VS Code sau sẽ dùng.' : '') + '\nBấm để mở menu';
  thanh.show();
}

function chayScript(ten, script, thamSo) {
  const kit = kitHienTai();
  if (!kit) { vscode.window.showWarningMessage('Smart VScode: chưa có bộ cài trên máy. Mở lại VS Code để em chép bộ cài ra.'); return; }
  const f = path.join(kit, 'he_thong', script);
  if (!fs.existsSync(f)) { vscode.window.showWarningMessage('Smart VScode: thiếu file ' + f); return; }
  const t = vscode.window.createTerminal({ name: 'Smart VScode: ' + ten, shellPath: 'powershell.exe',
    shellArgs: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', f].concat(thamSo || []) });
  t.show();
}

const LENH = {
  caiMay: () => chayScript('Cài máy', 'cai_may_moi.ps1'),
  vaoDuAn: async () => {
    const chon = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false,
      openLabel: 'Chọn dự án', title: 'Chọn thư mục dự án (thư mục rỗng = tạo mới). Bấm Huỷ để gõ tên dự án mới hoặc cập nhật tất cả.' });
    chayScript('Vào dự án', 'vao_du_an.ps1', chon && chon[0] ? [chon[0].fsPath] : []);
  },
  moKey: async () => {
    const kit = kitHienTai();
    if (!kit) return vscode.window.showWarningMessage('Smart VScode: chưa có bộ cài trên máy.');
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(kit, TEN_KEY)));
  },
  moThuMuc: () => {
    const kit = kitHienTai();
    if (!kit) return vscode.window.showWarningMessage('Smart VScode: chưa có bộ cài trên máy.');
    vscode.env.openExternal(vscode.Uri.file(kit));
  },
  dongGoi: () => chayScript('Đóng gói', 'dong_goi.ps1'),
  khoiPhuc: () => chayScript('Khôi phục', 'khoi_phuc.ps1'),
  kiemTra: async () => {
    try { await kiemTraBanMoi(ctxG, true); }
    catch (e) { ghi('Kiểm tra bản mới lỗi: ' + e.message); vscode.window.showWarningMessage('Smart VScode: chưa kiểm tra được bản mới (' + e.message + ').'); }
  },
  nhatKy: () => kenh.show(),
  menu: async () => {
    const ds = [
      ['$(tools) Cài máy / Cập nhật máy', 'Cài đủ AI, Telegram, sao lưu GitHub. Chạy lại bao nhiêu lần cũng được', 'caiMay'],
      ['$(folder-opened) Vào dự án', 'Tạo dự án mới, chuyển dự án cũ, cập nhật dự án', 'vaoDuAn'],
      ['$(key) Mở file API key', 'Dán key Gemini (đọc tin thoại Telegram). Lưu file là xong', 'moKey'],
      ['$(file-directory) Mở thư mục bộ cài', '', 'moThuMuc'],
      ['$(package) Đóng gói gửi người khác', 'Ra 1 file zip đã xoá sạch key', 'dongGoi'],
      ['$(history) Khôi phục như trước khi cài', '', 'khoiPhuc'],
      ['$(sync) Kiểm tra bản mới', 'Tải ngầm, lần mở VS Code sau mới dùng', 'kiemTra'],
      ['$(output) Xem nhật ký', '', 'nhatKy'],
    ];
    const c = await vscode.window.showQuickPick(ds.map(([label, detail, id]) => ({ label, detail, id })), { title: 'Smart VScode by Quam' });
    if (c) LENH[c.id]();
  },
};

async function activate(context) {
  ctxG = context;
  D = duongDan();
  kenh = vscode.window.createOutputChannel('Smart VScode');
  context.subscriptions.push(kenh);
  // Bản 9.1.0 mang mã cũ trungquam.smart-vscode (tên này trên Marketplace đã có người dùng): gỡ đi, chỉ giữ bản này.
  // Phải gỡ TRƯỚC khi đăng ký lệnh: bản cũ còn chạy thì đã giữ các lệnh smartVscode.*, đăng ký trùng là VS Code báo lỗi
  // và cả extension dừng (không gỡ được bản cũ, không bật Đồng bộ Telegram) ở mọi lần mở sau.
  const CU = 'trungquam.smart-vscode';
  const toi = String((context.extension && context.extension.id) || '').toLowerCase();
  if (toi && toi !== CU && vscode.extensions.getExtension(CU)) {
    vscode.commands.executeCommand('workbench.extensions.uninstallExtension', CU).then(() => ghi('Đã gỡ bản cũ ' + CU + ' (lần mở VS Code sau chạy đủ).'), (e) => ghi('Chưa gỡ được bản cũ: ' + e.message));
  }
  for (const id of Object.keys(LENH)) {
    try { context.subscriptions.push(vscode.commands.registerCommand('smartVscode.' + id, LENH[id])); }
    catch (e) { ghi('Lệnh smartVscode.' + id + ' đang do bản cũ giữ: ' + e.message); }
  }
  if (process.platform !== 'win32') { ghi('Smart VScode chỉ chạy trên Windows.'); return; }
  thanh = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  thanh.command = 'smartVscode.menu';
  context.subscriptions.push(thanh);
  hienThanh();
  const boQua = goBanLeCu();
  chayTienIch(context, TIEN_ICH.filter((p) => !p.sauApDung), boQua);
  let kq = null;
  try { kq = await apDung(context); } catch (e) { ghi('Áp dụng bản mới lỗi: ' + (e && e.stack || e)); }
  chayTienIch(context, TIEN_ICH.filter((p) => p.sauApDung), boQua);
  chayLaiCauNoiCu().catch((e) => ghi('Chạy lại cầu nối lỗi: ' + e.message));
  try {
    const ban = context.extension ? context.extension.packageJSON.version : '';
    if (context.globalState.get('choBan') && soSanhBan(context.globalState.get('choBan'), ban) <= 0) await context.globalState.update('choBan', undefined);
    if (kq && !kq.daCai && context.globalState.get('daChao') !== ban) {
      await context.globalState.update('daChao', ban);
      const c = await vscode.window.showInformationMessage('Smart VScode: máy này chưa cài bộ AI (Claude, Codex, Telegram, sao lưu GitHub). Cài ngay? Mất khoảng 5–15 phút.', 'Cài đặt', 'Để sau');
      if (c === 'Cài đặt') LENH.caiMay();
    } else if (kq && kq.doi && kq.banCu && !fs.existsSync(path.join(D.RIENG, 'telegram.json'))) {
      vscode.window.showInformationMessage('Smart VScode đã lên bản ' + ban + '.'); // máy không có Telegram: báo 1 dòng ngay trong VS Code
    }
  } catch (e) { ghi('Lỗi: ' + e.message); }
  if (vuaMoVSCode(context)) {
    setTimeout(() => {
      kiemTraBanMoi(context, false).catch((e) => ghi('Chưa xem được bản mới: ' + e.message));
    }, CHO_KIEM_TRA);
  } else ghi('Cửa sổ mở thêm / tải lại: không xem bản mới (chỉ xem lúc vừa mở VS Code).');
}

function deactivate() {
  for (const m of dangChay) { try { if (m.deactivate) m.deactivate(); } catch (e) { /* bỏ qua */ } }
}
module.exports = { activate, deactivate, _thu: { soSanhBan, coKey, duongDan } };
