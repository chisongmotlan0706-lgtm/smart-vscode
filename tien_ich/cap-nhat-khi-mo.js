// Phần "Cập nhật khi mở" của Smart VScode (trước là extension riêng trung.cap-nhat-khi-mo 1.3.0, gộp vào 04/12/2026; chỉ chạy trong VS Code).
// File khoá đặt tên cnkm_lan_mo_* để không đụng file khoá lan_mo_* của phần xem bản mới Smart VScode (cùng thư mục globalStorage).
// Cập nhật tiện ích chỉ lúc vừa mở VS Code (Sếp chốt 11/11/2026).
// VS Code đã tắt tự cập nhật (extensions.autoUpdate=false); tiện ích này chạy "code --update-extensions"
// đúng 1 lần cho mỗi lần mở VS Code, rồi khởi động lại phần tiện ích ngay lúc đầu để dùng bản mới.
// Mở cửa sổ mới hay tải lại cửa sổ khi VS Code đã chạy từ trước: không cập nhật gì cả.
// Bản 1.1.0: mỗi lần chạy đều vá lỗi "Codex could not start" (nới thời gian chờ giao diện Codex từ 30 giây lên 5 phút),
// kể cả bản Codex vừa cập nhật. Cùng cách vá với he_thong/sua_loi_codex.js của bộ cài.
// Bản 1.2.0 (Sếp chốt 23/11/2026): Sếp không đọc code. Mỗi lần chạy đều ẩn hẳn các dòng "3 tool calls", "Thought for 1s"
// trong khung chat Claude (đi cùng cài đặt claudeCode.focusView = true), kể cả bản Claude vừa cập nhật.
const vscode = require('vscode');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PHUT = 60 * 1000;
const CHI_CAP_NHAT_TRONG = 3 * PHUT;      // chỉ cập nhật nếu VS Code vừa mở chưa quá 3 phút
const CHI_KHOI_DONG_LAI_TRONG = 3 * PHUT; // quá 3 phút thì không tự nạp lại (tránh cắt ngang việc đang làm)

let kenh;
function ghi(s) { kenh.appendLine(new Date().toLocaleString('vi-VN') + '  ' + s); }

function lanMoVSCode() {
  // Tiến trình Code.exe chạy sớm nhất là tiến trình chính của lần mở này.
  const lenh = "Get-Process -Name Code -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1 | " +
    "ForEach-Object { '' + $_.Id + '|' + ([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds() }";
  return new Promise((xong) => {
    cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lenh],
      { windowsHide: true, timeout: 30000 }, (loi, ra) => {
        const m = /^(\d+)\|(\d+)/.exec(String(ra || '').trim());
        xong(loi || !m ? null : { id: m[1], batDau: Number(m[2]) });
      });
  });
}

function timLenhCode() {
  let d = vscode.env.appRoot;
  for (let i = 0; i < 5; i++) {
    const f = path.join(d, 'bin', 'code.cmd');
    if (fs.existsSync(f)) return f;
    d = path.dirname(d);
  }
  return null;
}

function danhSachPhienBan() {
  try {
    const f = path.join(os.homedir(), '.vscode', 'extensions', 'extensions.json');
    const ds = JSON.parse(fs.readFileSync(f, 'utf8'));
    const kq = {};
    for (const e of ds) kq[e.identifier.id.toLowerCase()] = e.version;
    return kq;
  } catch (e) { return {}; }
}

// Vá lỗi "Codex could not start": Codex chỉ chờ giao diện 30 giây (3e4), máy bận thì quá giờ. Đổi đúng 2 con số thành 3e5.
// Trả về số bản Codex vừa vá (0 nếu đã vá từ trước hoặc không có gì để vá). Sao lưu file gốc: extension.js.bak-original.
// Bản 1.3.0 (Sếp chốt 04/12/2026): vá thêm "khoá ghi" cuộc Codex. VS Code giữ khoá cuộc Codex đã nạp tới 3 GIỜ sau khi
// đóng tab nên Telegram không nối tiếp được ("already has an active writer"). Rút còn 20 giây (2e4). Cùng cách vá với sua_loi_codex.js.
const VA_CODEX = [
  {
    mau: /(receivedWebviewMessage:this\.receivedWebviewMessage,timeoutMs:)(?:3e4|30000)(\}\)\},)(?:3e4|30000)\)/g,
    thay: '$13e5$23e5)',
    xong: 'đã nới thời gian chờ giao diện từ 30 giây lên 5 phút.',
  },
  {
    mau: /(var [A-Za-z_$][\w$]*=)3\*60\*60\*1e3(,[A-Za-z_$][\w$]*=15e3,[A-Za-z_$][\w$]*=10,[A-Za-z_$][\w$]*=class\{constructor\(t\)\{this\.params=t;let\{events:r\}=this\.params,n=r\.addConversationStateCallback)/g,
    thay: '$12e4$2',
    xong: 'cuộc Codex đóng tab thì nhả khoá ghi sau 20 giây thay vì 3 giờ (Telegram nối tiếp được).',
  },
];
function vaCodex(kho) {
  let vua = 0;
  let ds = [];
  try { ds = fs.readdirSync(kho).filter((d) => d.toLowerCase().startsWith('openai.chatgpt-')); } catch (e) { return 0; }
  for (const d of ds) {
    const f = path.join(kho, d, 'out', 'extension.js');
    try {
      if (!fs.existsSync(f)) continue;
      let t = fs.readFileSync(f, 'utf8');
      let doi = 0;
      for (const v of VA_CODEX) {
        const n = (t.match(v.mau) || []).length;
        if (n === 0) continue; // đã vá từ trước, hoặc bản Codex mới đổi cách viết
        if (n !== 1) { ghi('Codex ' + d + ': có ' + n + ' chỗ giống nhau, không dám vá tự động.'); continue; }
        t = t.replace(v.mau, v.thay);
        ghi('Codex ' + d + ': ' + v.xong);
        doi++;
      }
      if (!doi) continue;
      const bak = f + '.bak-original';
      if (!fs.existsSync(bak)) fs.copyFileSync(f, bak);
      fs.writeFileSync(f, t, 'utf8');
      vua++;
    } catch (e) { ghi('Codex ' + d + ': lỗi khi vá: ' + e.message); }
  }
  return vua;
}

// Ẩn dòng gấp gọn của chế độ Focus view trong khung chat Claude: thêm 1 đoạn CSS vào cuối webview/index.css.
// Trả về số bản Claude vừa vá (0 nếu đã vá từ trước). Sao lưu file gốc: index.css.bak-original.
const DAU_CLAUDE = '/* BoCaiAI: an dong cong cu */';
const CSS_CLAUDE = '\n' + DAU_CLAUDE + '\n[data-testid="focus-fold-row"],[class*="focusFoldRow_"]{display:none!important}\n';
function vaClaude(kho) {
  let vua = 0;
  let ds = [];
  try { ds = fs.readdirSync(kho).filter((d) => d.toLowerCase().startsWith('anthropic.claude-code-')); } catch (e) { return 0; }
  for (const d of ds) {
    const f = path.join(kho, d, 'webview', 'index.css');
    try {
      if (!fs.existsSync(f)) continue;
      const t = fs.readFileSync(f, 'utf8');
      if (t.includes(DAU_CLAUDE)) continue;
      const bak = f + '.bak-original';
      if (!fs.existsSync(bak)) fs.copyFileSync(f, bak);
      fs.writeFileSync(f, t + CSS_CLAUDE, 'utf8');
      ghi('Claude ' + d + ': đã ẩn các dòng công cụ trong khung chat.');
      vua++;
    } catch (e) { ghi('Claude ' + d + ': lỗi khi vá: ' + e.message); }
  }
  return vua;
}

function chayCapNhat(lenhCode) {
  const env = {};
  for (const k of Object.keys(process.env)) {
    if (!/^(VSCODE_|ELECTRON_)/i.test(k)) env[k] = process.env[k];
  }
  return new Promise((xong) => {
    cp.exec('"' + lenhCode + '" --update-extensions', { env, windowsHide: true, timeout: 10 * PHUT, maxBuffer: 4 * 1024 * 1024 },
      (loi, ra, raLoi) => xong({ loi, ra: String(ra || '') + String(raLoi || '') }));
  });
}

async function activate(context) {
  kenh = vscode.window.createOutputChannel('Cập nhật khi mở VS Code');
  context.subscriptions.push(kenh, vscode.commands.registerCommand('capNhatKhiMo.xemNhatKy', () => kenh.show()));
  try {
    if (process.platform !== 'win32') return;
    const kho = path.dirname(context.extensionPath);
    let vaMoi = vaCodex(kho) + vaClaude(kho);
    const lan = await lanMoVSCode();
    if (!lan) { ghi('Không đọc được thời điểm mở VS Code, bỏ qua.'); return; }
    const daMo = Date.now() - lan.batDau;
    if (daMo > CHI_CAP_NHAT_TRONG) {
      ghi('VS Code đã mở từ ' + Math.round(daMo / PHUT) + ' phút trước: không cập nhật giữa chừng.');
      if (vaMoi) {
        const chon = await vscode.window.showInformationMessage('Đã vá Codex/Claude (sửa lỗi Codex, ẩn dòng công cụ trong khung chat Claude). Có hiệu lực từ lần mở VS Code sau.', 'Nạp lại ngay');
        if (chon === 'Nạp lại ngay') vscode.commands.executeCommand('workbench.action.restartExtensionHost');
      }
      return;
    }
    // Nhiều cửa sổ cùng mở lại một lúc: chỉ 1 cửa sổ được làm (tạo được file khoá).
    const thuMuc = context.globalStorageUri.fsPath;
    fs.mkdirSync(thuMuc, { recursive: true });
    const khoa = path.join(thuMuc, 'cnkm_lan_mo_' + lan.id + '_' + lan.batDau + '.lock');
    try { fs.writeFileSync(khoa, String(Date.now()), { flag: 'wx' }); }
    catch (e) { ghi('Lần mở này đã có cửa sổ khác lo cập nhật.'); return; }
    for (const f of fs.readdirSync(thuMuc)) {
      if (f.startsWith('cnkm_lan_mo_') && path.join(thuMuc, f) !== khoa) { try { fs.unlinkSync(path.join(thuMuc, f)); } catch (e) { /* bỏ qua */ } }
    }
    const lenhCode = timLenhCode();
    if (!lenhCode) { ghi('Không tìm thấy lệnh code.cmd, bỏ qua.'); return; }
    ghi('VS Code vừa mở: đang cập nhật các tiện ích...');
    const truoc = danhSachPhienBan();
    const kq = await chayCapNhat(lenhCode);
    ghi(kq.ra.trim() || '(không có thông báo)');
    if (kq.loi) ghi('Lỗi khi cập nhật: ' + kq.loi.message);
    const sau = danhSachPhienBan();
    const doi = Object.keys(sau).filter((id) => truoc[id] && truoc[id] !== sau[id]).map((id) => id + ' ' + truoc[id] + ' → ' + sau[id]);
    vaMoi += vaCodex(kho) + vaClaude(kho); // Codex, Claude vừa lên bản mới thì bản vá cũ mất: vá lại trước khi nạp lại
    if (!doi.length && !vaMoi) { ghi('Không có tiện ích nào cần cập nhật.'); return; }
    if (doi.length) ghi('Đã cập nhật: ' + doi.join('; ')); else ghi('Không có tiện ích nào cần cập nhật.');
    const viec = doi.length ? 'Đã cập nhật ' + doi.length + ' tiện ích' : 'Đã vá Codex/Claude';
    if (Date.now() - lan.batDau > CHI_KHOI_DONG_LAI_TRONG) {
      ghi('Đã quá ' + CHI_KHOI_DONG_LAI_TRONG / PHUT + ' phút từ lúc mở: không khởi động lại, bản mới dùng từ lần mở VS Code sau.');
      const chon = await vscode.window.showInformationMessage(viec + '. Bản mới sẽ dùng từ lần mở VS Code sau.', 'Nạp lại ngay');
      if (chon === 'Nạp lại ngay') vscode.commands.executeCommand('workbench.action.restartExtensionHost');
      return;
    }
    vscode.window.showInformationMessage(viec + '. Đang nạp lại tiện ích để dùng bản mới...');
    setTimeout(() => vscode.commands.executeCommand('workbench.action.restartExtensionHost'), 2500);
  } catch (e) {
    ghi('Lỗi: ' + (e && e.stack || e));
  }
}

function deactivate() {}
module.exports = { activate, deactivate };
