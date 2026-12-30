// Smart VScode by Quam (Sếp chốt 04/12/2026): mang Bộ Cài AI trong extension + tự cập nhật.
//  - Gộp luôn 2 extension phụ cũ (Sếp chốt 04/12/2026: chỉ 1 extension duy nhất), mã nằm trong thư mục tien_ich/:
//    Tự động Accept (Antigravity), Hiển thị quota Claude/Codex/Antigravity, Đồng bộ Telegram, Cập nhật khi mở (chỉ VS Code).
//    Máy còn extension phụ cũ thì gỡ đi; lần mở đó phần trùng chưa chạy (tránh trùng lệnh), lần mở sau chạy đủ.
//  - Bộ cài (đã xoá sạch key). Mỗi máy: bản mới -> chép bộ cài ra %LOCALAPPDATA%\BoCaiAI\bo_cai
//    (KHÔNG BAO GIỜ đè file API KEY của máy), chép phần chạy ngầm (cầu nối Telegram, hook...), vá cấu hình, ghi phien_ban.json.
//    Cầu nối Telegram thấy file mới thì tự chạy lại lúc rảnh và báo 1 dòng "đã lên bản ...".
//  - Tự nhận bản mới: CHỈ lúc vừa mở VS Code (1 lần mỗi lần mở), tải ngầm từ kho GitHub công khai, kiểm chữ ký Ed25519 + sha256,
//    cài vào VS Code nhưng TUYỆT ĐỐI KHÔNG tự khởi động lại VS Code: lần mở VS Code sau mới dùng bản mới.
//  - Khoá bằng mật khẩu (Sếp chốt 30/12/2026): phải nhập mật khẩu của Sếp mới dùng được (kich_hoat.js, man_hinh_khoa.js).
//    Bộ cài trong extension (bo_cai.bin) đã mã hoá, nhập đúng mật khẩu mới mở ra được.
//  - Máy phát hành (Case 09, có khoá ký trong %LOCALAPPDATA%\BoCaiAI\khoa_phat_hanh) giữ thư mục bộ cài gốc, không chép đè.
const vscode = require('vscode');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { taoKichHoat } = require('./kich_hoat');
const manHinh = require('./man_hinh_khoa');

const KHO_GITHUB = 'chisongmotlan0706-lgtm/smart-vscode';
const KHOA_CONG_KHAI = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAg7D6rBWoj+yQvKs5Hsl5ZMsV/2fVAlTsPV5T2eEQLug=\n-----END PUBLIC KEY-----\n';
const TEN_KEY = '03. API KEY (Sep sua o day).txt';
const MUC_KEY = ['GEMINI', 'GOOGLE CLOUD', 'OPENROUTER'];
const PHUT = 60 * 1000;
const CHO_KIEM_TRA = 20 * 1000; // vừa mở VS Code 20 giây mới xem bản mới (không làm chậm lúc mở)

let kenh, D, thanh, ctxG, KH;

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
  const thongTin = docJson(path.join(ctx.extensionPath, 'ban.json'), {});
  const laPH = KH.laMayPhatHanh();
  hopKeyCu();
  const pb = docJson(D.F_PB, {});
  // Máy đã chạy bộ cài thì có thu_muc_bo_cai.txt. Thư mục trong đó có thể đang không vào được (vd ổ G: Google Drive chưa bật kịp)
  const cuGhi = (docText(D.F_THU_MUC) || '').trim();
  const daCai = !!cuGhi;
  const cu = cuGhi && laThuMuc(cuGhi) ? cuGhi : null;
  if (pb.ban === ban && (laPH || laThuMuc(path.join(D.BO_CAI, 'he_thong')))) return { doi: false, daCai };
  if (!laPH && KH.tinhTrang().vi !== 'mat_khau') return { doi: false, daCai }; // đang trong 7 ngày gia hạn: dùng bộ cài đang có, nhập mật khẩu mới mở được bản mới
  const kitGoi = path.join(D.RIENG, 'bo_cai_dang_mo');
  const fKhoa = path.join(D.RIENG, 'smart_vscode_dang_ap_dung.lock');
  if (!khoaFile(fKhoa, 10 * PHUT)) { ghi('Cửa sổ VS Code khác đang áp dụng bản mới.'); return null; }
  try {
    ghi('Áp dụng bản ' + ban + ' (máy đang dùng: ' + (pb.ban || 'chưa có') + ')' + (laPH ? ' [máy phát hành]' : ''));
    let kitDung = cu;
    if (!laPH) {
      ghi('Đã mở bộ cài ' + ban + ' (' + KH.moKit(path.join(ctx.extensionPath, 'bo_cai.bin'), thongTin.kit_sha256, kitGoi) + ' file).');
      fs.mkdirSync(D.BO_CAI, { recursive: true });
      const fKeyMoi = path.join(D.BO_CAI, TEN_KEY);
      const so = saoThuMuc(kitGoi, D.BO_CAI, (rel) => rel === TEN_KEY);
      ghi('Đã chép bộ cài ra ' + D.BO_CAI + ' (' + so + ' file mới/đổi).');
      // 2 file .vsix extension phụ của bản cũ: đã gộp vào Smart VScode, bỏ đi
      for (const f of ['auto-accept-hien-thi-quota-4ai.vsix', 'cap-nhat-khi-mo.vsix', 'dong_goi.ps1']) { try { fs.unlinkSync(path.join(D.BO_CAI, 'he_thong', f)); } catch (e) { /* không có */ } }
      // Đóng gói gửi người khác: chỉ còn trên máy của Sếp
      try { fs.unlinkSync(path.join(D.BO_CAI, '05. DONG GOI GUI NGUOI KHAC.bat')); } catch (e) { /* không có */ }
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
  } finally {
    try { fs.rmSync(kitGoi, { recursive: true, force: true }); } catch (e) { /* lần sau */ }
    try { fs.unlinkSync(fKhoa); } catch (e) { /* bỏ qua */ }
  }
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
// So cả đường dẫn đầy đủ: máy có nhiều cầu nối (thư mục khác) thì chỉ đụng tới đúng cái của mình
const mauDuong = (f) => "'" + f.split(/[\\/]/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]').replace(/'/g, "''") + '"?\\s*$\'';
const psCau = () => "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" -ErrorAction SilentlyContinue | Where-Object { " +
  '$_.CommandLine -match ' + mauDuong(path.join(D.RIENG, 'telegram_2_chieu.js')) + ' })';
async function cauNoiDangChay() {
  const ra = await chayPS(psCau() + " | ForEach-Object { $p = $_; $con = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId=' + $p.ProcessId) " +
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
let thanhTT, thanhBan;
function hienThanh(trangThai, banCho) {
  if (!thanh) return;
  const ban = ctxG.extension ? ctxG.extension.packageJSON.version : '';
  if (trangThai) { thanhTT = trangThai; thanhBan = banCho; }
  trangThai = thanhTT; banCho = thanhBan;
  if (!dangMo) { thanh.text = '$(lock) Smart'; thanh.tooltip = 'Smart VScode by Quam: đang khoá.\nBấm để nhập mật khẩu'; thanh.show(); return; }
  thanh.text = trangThai === 'cho' ? '$(sparkle) Smart ↑' : '$(sparkle) Smart';
  thanh.tooltip = 'Smart VScode by Quam ' + ban + (trangThai === 'cho' ? '\nĐã tải bản ' + banCho + ', lần mở VS Code sau sẽ dùng.' : '') + '\nBấm để mở menu';
  thanh.show();
}

async function chayScript(ten, script, thamSo) {
  let kit = kitHienTai();
  if (!kit) { // vừa mở khoá mà bộ cài chưa bung xong: bung ngay
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Smart VScode: đang mở bộ cài...' }, () => apDung(ctxG)).then(null, (e) => ghi('Mở bộ cài lỗi: ' + e.message));
    kit = kitHienTai();
  }
  if (!kit) {
    if (KH.tinhTrang().vi === 'gia_han') return moKichHoat(); // máy cũ mất thư mục bộ cài: phải có mật khẩu mới mở được bộ cài trong extension
    vscode.window.showWarningMessage('Smart VScode: chưa mở được bộ cài. Bấm lại sau 1 phút, vẫn lỗi thì xem mục Xem nhật ký.'); return;
  }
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
  dongGoi: () => (KH.laMayPhatHanh() ? chayScript('Đóng gói', 'dong_goi.ps1') : undefined),
  khoiPhuc: () => chayScript('Khôi phục', 'khoi_phuc.ps1'),
  kiemTra: async () => {
    try { await kiemTraBanMoi(ctxG, true); }
    catch (e) { ghi('Kiểm tra bản mới lỗi: ' + e.message); vscode.window.showWarningMessage('Smart VScode: chưa kiểm tra được bản mới (' + e.message + ').'); }
  },
  nhatKy: () => kenh.show(),
  kichHoat: () => moKichHoat(),
  menu: async () => {
    if (!dangMo) return moKichHoat();
    const tt = KH.tinhTrang();
    const ds = [
      tt.vi === 'gia_han' && ['$(key) Nhập mật khẩu', 'Máy còn dùng được tới ' + new Date(tt.den).toLocaleDateString('vi-VN') + ', nhắn Quam để lấy mật khẩu', 'kichHoat'],
      ['$(tools) Cài máy / Cập nhật máy', 'Cài đủ AI, Telegram, sao lưu GitHub. Chạy lại bao nhiêu lần cũng được', 'caiMay'],
      ['$(folder-opened) Vào dự án', 'Tạo dự án mới, chuyển dự án cũ, cập nhật dự án', 'vaoDuAn'],
      ['$(key) Mở file API key', 'Dán key Gemini (đọc tin thoại Telegram). Lưu file là xong', 'moKey'],
      ['$(file-directory) Mở thư mục bộ cài', '', 'moThuMuc'],
      KH.laMayPhatHanh() && ['$(package) Đóng gói gửi người khác', 'Ra 1 file zip đã xoá sạch key', 'dongGoi'],
      ['$(history) Khôi phục như trước khi cài', '', 'khoiPhuc'],
      ['$(sync) Kiểm tra bản mới', 'Tải ngầm, lần mở VS Code sau mới dùng', 'kiemTra'],
      ['$(output) Xem nhật ký', '', 'nhatKy'],
    ].filter(Boolean);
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
  const CAN_MO = ['caiMay', 'vaoDuAn', 'moKey', 'moThuMuc', 'dongGoi', 'khoiPhuc']; // đang khoá thì các lệnh này mở màn hình nhập mật khẩu
  for (const id of Object.keys(LENH)) {
    const lam = CAN_MO.includes(id) ? (...a) => (dangMo ? LENH[id](...a) : moKichHoat()) : LENH[id];
    try { context.subscriptions.push(vscode.commands.registerCommand('smartVscode.' + id, lam)); }
    catch (e) { ghi('Lệnh smartVscode.' + id + ' đang do bản cũ giữ: ' + e.message); }
  }
  if (process.platform !== 'win32') { ghi('Smart VScode chỉ chạy trên Windows.'); return; }
  const thongTin = docJson(path.join(context.extensionPath, 'ban.json'), {});
  KH = taoKichHoat({ rieng: D.RIENG, muoi: thongTin.muoi, kiem: thongTin.kiem, khoa_phat_hanh: KHOA_CONG_KHAI });
  vscode.commands.executeCommand('setContext', 'smartVscode.mayPhatHanh', KH.laMayPhatHanh());
  thanh = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  thanh.command = 'smartVscode.menu';
  context.subscriptions.push(thanh);
  boQuaCu = goBanLeCu();
  try {
    const daDung = fs.existsSync(D.F_PB) || fs.existsSync(D.F_THU_MUC);
    const o = KH.laMayPhatHanh() ? {} : KH.batDau(daDung, context.globalState.get('giaHanDen'));
    if (o.gia_han_den !== undefined && context.globalState.get('giaHanDen') === undefined) await context.globalState.update('giaHanDen', o.gia_han_den);
  } catch (e) { ghi('Chưa đọc được trạng thái khoá: ' + e.message); }
  // Lần đầu phải bung bộ cài: không bắt VS Code đợi (bấm nút Smart lúc đó vẫn mở được menu)
  await Promise.race([nhip(), new Promise((r) => setTimeout(r, 3000))]);
  context.subscriptions.push({ dispose: () => clearInterval(henNhip) });
  henNhip = setInterval(nhip, 10000);
  if (vuaMoVSCode(context)) {
    setTimeout(() => {
      kiemTraBanMoi(context, false).catch((e) => ghi('Chưa xem được bản mới: ' + e.message));
    }, CHO_KIEM_TRA);
  } else ghi('Cửa sổ mở thêm / tải lại: không xem bản mới (chỉ xem lúc vừa mở VS Code).');
}

// ---------- Khoá bằng mật khẩu ----------
let dangMo = null; // null: chưa biết, true: đang dùng được, false: đang khoá
let henNhip, dangNhip = false, loiCuoi = '', boQuaCu = new Set(), nguCanh = null, kitXong = false, kitSau = 0, viCuoi = '';

function moKichHoat() {
  if (!KH) return; // không phải Windows
  try {
    const tt = KH.tinhTrang();
    if (tt.vi === 'phat_hanh' || tt.vi === 'mat_khau') { vscode.window.showInformationMessage('Smart VScode: máy này đã mở khoá.'); return; }
    manHinh.moManHinh(tt, async (mk) => { await KH.nhapMatKhau(mk); setTimeout(nhip, 0); });
  } catch (e) { ghi('Không mở được màn hình nhập mật khẩu: ' + e.message); }
}

// Mỗi 10 giây xem trạng thái trên máy (không gọi mạng): cửa sổ khác vừa mở khoá, hoặc hết 7 ngày, thì mở/khoá theo.
async function nhip() {
  if (dangNhip) return;
  dangNhip = true;
  try {
    const tt = KH.tinhTrang();
    if (viCuoi && viCuoi !== 'mat_khau' && tt.vi === 'mat_khau') { manHinh.dong(); vscode.window.showInformationMessage('Smart VScode: đã mở khoá máy này.'); kitSau = 0; }
    if (tt.mo && dangMo !== true) await moRa(tt);
    else if (!tt.mo && dangMo !== false) await khoaLai(tt);
    else if (tt.vi !== viCuoi) manHinh.capNhat(tt);
    viCuoi = tt.vi;
    if (tt.mo && !kitXong && Date.now() > kitSau) { kitSau = Date.now() + 5 * PHUT; await apDungVaChao(); }
    loiCuoi = '';
  } catch (e) { if (e.message !== loiCuoi) ghi('Khoá: ' + e.message); loiCuoi = e.message; }
  finally { dangNhip = false; }
}

// Mở: chạy các phần của extension trong ngữ cảnh riêng, để lúc khoá lại thì dọn được sạch
async function moRa(tt) {
  dangMo = true;
  ghi('Khoá: đang mở, ' + { phat_hanh: 'máy phát hành', mat_khau: 'đã nhập đúng mật khẩu', gia_han: 'máy đã dùng từ trước, còn dùng tới ' + new Date(tt.den || 0).toLocaleString('vi-VN') }[tt.vi]);
  KH.datCo(false);
  hienThanh();
  nguCanh = Object.create(ctxG, { subscriptions: { value: [] } });
  chayTienIch(nguCanh, TIEN_ICH.filter((p) => !p.sauApDung), boQuaCu);
  kitSau = Date.now() + 5 * PHUT;
  await apDungVaChao();
  if (dangMo) chayTienIch(nguCanh, TIEN_ICH.filter((p) => p.sauApDung), boQuaCu);
  await doiCauNoi(false).catch((e) => ghi('Bật lại cầu nối lỗi: ' + e.message));
  chayLaiCauNoiCu().catch((e) => ghi('Chạy lại cầu nối lỗi: ' + e.message));
  const hom = new Date().toDateString();
  if (tt.vi === 'gia_han' && ctxG.globalState.get('nhacXin') !== hom) { // mỗi ngày nhắc 1 lần
    await ctxG.globalState.update('nhacXin', hom);
    vscode.window.showInformationMessage('Smart VScode: từ nay cần mật khẩu của Quam. Máy này vẫn dùng bình thường tới ' + new Date(tt.den).toLocaleDateString('vi-VN') + ', nhập mật khẩu trước ngày đó nhé.', 'Nhập mật khẩu')
      .then((c) => { if (c) moKichHoat(); });
  }
}
async function khoaLai(tt) {
  const truoc = dangMo;
  dangMo = false;
  ghi('Khoá: ĐANG KHOÁ (' + { chua: 'chưa nhập mật khẩu', doi_mat_khau: 'Quam đã đổi mật khẩu' }[tt.vi] + ').');
  KH.datCo(true);
  hienThanh();
  for (const m of dangChay.splice(0)) { try { if (m.deactivate) m.deactivate(); } catch (e) { ghi('Tắt tiện ích lỗi: ' + e.message); } }
  if (nguCanh) { for (const s of nguCanh.subscriptions.splice(0).reverse()) { try { s.dispose(); } catch (e) { /* đã tắt */ } } nguCanh = null; }
  for (const p of TIEN_ICH) { try { delete require.cache[require.resolve(p.modul)]; } catch (e) { /* chưa nạp */ } }
  doiCauNoi(true).catch((e) => ghi('Tắt cầu nối lỗi: ' + e.message));
  if (truoc || (vscode.window.state && vscode.window.state.focused)) moKichHoat();
}

// Bộ cài: chép bản mới vào máy, rồi chào / báo. kitXong = false thì 5 phút sau nhip() thử lại.
async function apDungVaChao() {
  let kq = null;
  try { kq = await apDung(ctxG); kitXong = !!kq && KH.tinhTrang().vi !== 'gia_han'; }
  catch (e) { ghi('Áp dụng bản mới lỗi: ' + ((e && e.stack) || e)); return; }
  try {
    const ban = ctxG.extension ? ctxG.extension.packageJSON.version : '';
    if (ctxG.globalState.get('choBan') && soSanhBan(ctxG.globalState.get('choBan'), ban) <= 0) await ctxG.globalState.update('choBan', undefined);
    if (kq && kitXong && !kq.daCai && ctxG.globalState.get('daChao') !== ban) {
      await ctxG.globalState.update('daChao', ban);
      vscode.window.showInformationMessage('Smart VScode: máy này chưa cài bộ AI (Claude, Codex, Telegram, sao lưu GitHub). Cài ngay? Mất khoảng 5–15 phút.', 'Cài đặt', 'Để sau')
        .then((c) => { if (c === 'Cài đặt' && dangMo) LENH.caiMay(); });
    } else if (kq && kq.doi && kq.banCu && !fs.existsSync(path.join(D.RIENG, 'telegram.json'))) {
      vscode.window.showInformationMessage('Smart VScode đã lên bản ' + ban + '.'); // máy không có Telegram: báo 1 dòng ngay trong VS Code
    }
  } catch (e) { ghi('Lỗi: ' + e.message); }
}

// Khoá: cầu nối Telegram của máy này nghỉ (thay file .vbs bằng bản không làm gì, cất bản thật). Mở lại: trả file, bật lên.
// AI đang làm việc dưới cầu nối thì đợi làm xong mới tắt.
const DAU_VBS = "' BOCAIAI_DANG_KHOA";
let henCauNoi;
async function doiCauNoi(khoa) {
  clearTimeout(henCauNoi);
  if (KH.laMayPhatHanh()) return;
  const f = path.join(D.RIENG, 'telegram_2_chieu.vbs');
  const ds = [f, path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'BoCaiAI Telegram 2 chieu.vbs')]
    .map((x, i) => [x, path.join(D.RIENG, 'cau_noi_dang_khoa_' + i + '.vbs.luu')]);
  let doi = false;
  for (const [that, luu] of ds) {
    if (khoa) {
      if (!fs.existsSync(that)) continue;
      const goc = fs.readFileSync(that); // cất đúng phần vừa đọc (2 cửa sổ cùng khoá thì không cất nhầm bản rỗng)
      if (goc.includes(Buffer.from(DAU_VBS, 'utf16le'))) continue;
      fs.writeFileSync(luu, goc);
      ghiNguyenTu(that, Buffer.from('\ufeffWScript.Quit\r\n' + DAU_VBS + '\r\n', 'utf16le')); doi = true;
    } else if (fs.existsSync(luu)) {
      let goc; try { goc = fs.readFileSync(luu); fs.unlinkSync(luu); } catch (e) { if (!goc) continue; } // cửa sổ khác vừa trả rồi
      ghiNguyenTu(that, goc); doi = true;
    }
  }
  if (!khoa) { if (doi && fs.existsSync(f)) { cp.spawn('wscript.exe', [f], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); ghi('Đã bật lại cầu nối Telegram.'); } return; }
  const chay = await cauNoiDangChay();
  if (!chay.length) return;
  if (chay.some((x) => x.con > 0)) { ghi('Đang khoá: AI đang làm việc qua Telegram, đợi xong sẽ tắt cầu nối.'); henCauNoi = setTimeout(() => { if (dangMo === false) doiCauNoi(true).catch(() => {}); }, 2 * PHUT); return; }
  await chayPS("Get-CimInstance Win32_Process -Filter \"Name='wscript.exe'\" | Where-Object { " + ds.map(([x]) => '$_.CommandLine -match ' + mauDuong(x)).join(' -or ') + " } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }");
  for (const x of chay) { try { process.kill(x.pid); } catch (e) { /* đã tắt */ } }
  ghi('Đang khoá: đã tắt cầu nối Telegram.');
}

function deactivate() {
  for (const m of dangChay) { try { if (m.deactivate) m.deactivate(); } catch (e) { /* bỏ qua */ } }
}
module.exports = { activate, deactivate, _thu: { soSanhBan, coKey, duongDan } };
