// Dong bo Telegram <-> VS Code (phan 3 trong tien ich gop cua Sep, ban 1.6.5).
// 1.6.5 (04/12/2026): Codex tu dong chi nap lai tab DANG MO, khong tu mo tab moi; nhan tin hieu "nhaCodex" tu cau noi
//   -> tam dong tab cuoc Codex dang bi VS Code khoa ghi de Telegram noi tiep duoc (loi "already has an active writer").
// Theo doi %LOCALAPPDATA%\BoCaiAI\vs_dong_bo.json:
//  1. Tu dong dong bo truc tiep vao DUNG khung chat AI tuong ung trong VS Code:
//     - Claude  -> sua entrypoint .jsonl + mo/nap lai dung phien trong khung chat Claude Code (Sidebar hoac Tab).
//     - Codex   -> mo/nap lai dung thread trong khung chat Codex (openai-codex://route/local/<id>).
//     - Gemini  -> chuyen khung chat Antigravity sang dung cuoc tro chuyen (ket hop hook PreInvocation hien tin).
//  2. Hien nhat ky chat Telegram live trong bang "📱 Dong bo Telegram" (loc theo AI + nut 1-cham mo dung khung chat AI).
//  3. Khi co cau hoi trac nghiem tu VS Code dang cho Sep bam tren Telegram -> hien nut "💻 Tra loi ngay tren VS Code".
'use strict';
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const HOME = os.homedir();
const RIENG = path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'BoCaiAI');
const F_TIN_HIEU = path.join(RIENG, 'vs_dong_bo.json');
const F_DA_BOM_PROMPT = path.join(RIENG, 'tg_da_bom_prompt.json');
const F_THU_MUC_ME = path.join(RIENG, 'thu_muc_me.txt');
const ONG = '\\\\.\\pipe\\BoCaiAI-telegram-2-chieu';

const chuan = (s) => String(s || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const cho = (ms) => new Promise((r) => setTimeout(r, ms));

let _thuMucMeCache = null;
function layThuMucMe() {
  if (_thuMucMeCache !== null) return _thuMucMeCache;
  try { _thuMucMeCache = chuan(fs.readFileSync(F_THU_MUC_ME, 'utf8').replace(/^\uFEFF/, '').trim()); } catch (e) { _thuMucMeCache = ''; }
  return _thuMucMeCache;
}

function khopWorkspace(d) {
  const fds = vscode.workspace.workspaceFolders || [];
  if (!d || !fds.length) return false;
  const a = chuan(d);
  const me = layThuMucMe();
  return fds.some((f) => {
    const b = chuan(f.uri.fsPath);
    if (a === b) return true;
    // Khong de cua so mo folder me (chua tat ca du an) nhan nham su kien cua tung du an con
    if (me && (b === me || a === me)) return false;
    return a.startsWith(b + '\\') || b.startsWith(a + '\\');
  });
}

function goiIPC(du) {
  return new Promise((resolve) => {
    let xong = false;
    const ket = (v) => { if (!xong) { xong = true; clearTimeout(hen); try { sk.destroy(); } catch (e) {} resolve(v); } };
    const hen = setTimeout(() => ket(false), 3000);
    const sk = net.createConnection(ONG, () => {
      try { sk.write(JSON.stringify(du) + '\n'); } catch (e) { ket(false); }
    });
    sk.on('data', () => ket(true));
    sk.on('error', () => ket(false));
    sk.on('close', () => ket(false));
  });
}

// Goi cau noi va doi cau tra loi (1 dong JSON); null neu cau noi khong chay / qua han
function goiIPCKetQua(du, ms) {
  return new Promise((resolve) => {
    let xong = false;
    let buf = '';
    const ket = (v) => { if (!xong) { xong = true; clearTimeout(hen); try { sk.destroy(); } catch (e) {} resolve(v); } };
    const hen = setTimeout(() => ket(null), ms || 20000);
    const sk = net.createConnection(ONG, () => {
      try { sk.write(JSON.stringify(du) + '\n'); } catch (e) { ket(null); }
    });
    sk.on('data', (c) => {
      buf += c.toString('utf8');
      const i = buf.indexOf('\n');
      if (i >= 0) { try { ket(JSON.parse(buf.slice(0, i))); } catch (e) { ket(null); } }
    });
    sk.on('error', () => ket(null));
    sk.on('close', () => { try { ket(JSON.parse(buf)); } catch (e) { ket(null); } });
  });
}

function tenAI(ai) {
  return ai === 'claude' ? 'Claude' : ai === 'codex' ? 'Codex' : ai === 'gemini' ? 'Antigravity' : 'AI';
}
function iconAI(ai) {
  return ai === 'claude' ? '✳️' : ai === 'codex' ? '🌀' : ai === 'gemini' ? '💎' : '🤖';
}
function gioVN(ms) {
  try { return new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
}
function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Tim file .jsonl cua phien Claude theo sessionId
function timFileClaude(sessionId) {
  if (!sessionId || /[\\/:*?"<>|]/.test(sessionId)) return '';
  try {
    const goc = path.join(HOME, '.claude', 'projects');
    if (!fs.existsSync(goc)) return '';
    for (const dir of fs.readdirSync(goc)) {
      const f = path.join(goc, dir, sessionId + '.jsonl');
      if (fs.existsSync(f)) return f;
    }
  } catch (e) {}
  return '';
}

// Lay tieu de (customTitle / aiTitle) cua phien Claude de nhan dung tab khi cung 1 cua so VS Code mo nhieu tab Claude
function layTieuDeClaude(sessionId) {
  const file = timFileClaude(sessionId);
  if (!file) return '';
  try {
    const fd = fs.openSync(file, 'r');
    let text = '';
    try {
      const n = fs.fstatSync(fd).size;
      const headLen = Math.min(65536, n);
      const b1 = Buffer.alloc(headLen);
      fs.readSync(fd, b1, 0, headLen, 0);
      text = b1.toString('utf8');
      if (n > headLen) {
        const tailLen = Math.min(65536, n - headLen);
        const b2 = Buffer.alloc(tailLen);
        fs.readSync(fd, b2, 0, tailLen, n - tailLen);
        text += '\n' + b2.toString('utf8');
      }
    } finally { fs.closeSync(fd); }
    let custom = '';
    let ai = '';
    for (const dong of text.split('\n')) {
      if (!dong.includes('Title')) continue;
      try {
        const j = JSON.parse(dong);
        if (j.customTitle) custom = String(j.customTitle).trim();
        else if (j.aiTitle) ai = String(j.aiTitle).trim();
      } catch (e) {}
    }
    return custom || ai;
  } catch (e) { return ''; }
}

// Dam bao moi dong trong phien Claude .jsonl deu co entrypoint "claude-vscode" de VS Code luon hien du tin tu Telegram
function suaEntrypointClaude(sessionId) {
  const file = timFileClaude(sessionId);
  if (!file) return false;
  try {
    const fd = fs.openSync(file, 'r');
    let canSua = false;
    try {
      const n = fs.fstatSync(fd).size;
      const headLen = Math.min(65536, n);
      const b1 = Buffer.alloc(headLen);
      fs.readSync(fd, b1, 0, headLen, 0);
      if (b1.toString('utf8').includes('"entrypoint":"sdk-cli"')) canSua = true;
      else if (n > headLen) {
        const tailLen = Math.min(65536, n);
        const b2 = Buffer.alloc(tailLen);
        fs.readSync(fd, b2, 0, tailLen, n - tailLen);
        if (b2.toString('utf8').includes('"entrypoint":"sdk-cli"')) canSua = true;
      }
    } finally { fs.closeSync(fd); }
    if (!canSua) return false;
    const noi = fs.readFileSync(file, 'utf8').replace(/"entrypoint":"sdk-cli"/g, '"entrypoint":"claude-vscode"');
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, noi, 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (e) { return false; }
}

function laPhienGeminiVSCode(phien) {
  if (!phien || /[\\/:*?"<>|]/.test(phien)) return false;
  try {
    if (fs.existsSync(path.join(HOME, '.gemini', 'antigravity-cli', 'conversations', phien + '.db'))) return false;
    return ['antigravity', 'antigravity-ide'].some((d) =>
      fs.existsSync(path.join(HOME, '.gemini', d, 'conversations', phien + '.db'))
    );
  } catch (e) { return false; }
}

// Ban sao cuoc trong kho cua tien ich Antigravity (VS Code) - co thi openConversation nap duoc
function coBanGeminiVSCode(phien) {
  if (!phien || /[\\/:*?"<>|]/.test(phien)) return false;
  return ['antigravity', 'antigravity-ide'].some((d) => {
    try { return fs.existsSync(path.join(HOME, '.gemini', d, 'conversations', phien + '.db')); } catch (e) { return false; }
  });
}
// Cuoc Gemini mo tu Telegram chi nam o kho CLI (agy): nho cau noi sao sang kho VS Code + ghep cap dong bo 2 chieu.
// Cau noi khong chay thi tu sao (lan bam sau cau noi se ghep cap).
async function duaGeminiSangVSCode(phien) {
  const res = await goiIPCKetQua({ op: 'gemini_mo_vs', phien }, 20000);
  if (res && (res.ok || res.lyDo)) return res;
  try {
    const goc = path.join(HOME, '.gemini');
    const fCli = path.join(goc, 'antigravity-cli', 'conversations', phien + '.db');
    if (!fs.existsSync(fCli)) return { ok: false, lyDo: 'khong_thay_cuoc' };
    let wal = 0; try { wal = fs.statSync(fCli + '-wal').size; } catch (e) {}
    if (wal > 0) return { ok: false, lyDo: 'dang_chay' };
    const fVs = path.join(goc, 'antigravity', 'conversations', phien + '.db');
    fs.mkdirSync(path.dirname(fVs), { recursive: true });
    const tam = fVs + '.' + process.pid + '.tmp';
    fs.copyFileSync(fCli, tam);
    fs.renameSync(tam, fVs);
    const bCli = path.join(goc, 'antigravity-cli', 'brain', phien);
    if (fs.existsSync(bCli)) fs.cpSync(bCli, path.join(goc, 'antigravity', 'brain', phien), { recursive: true, force: false, errorOnExist: false });
    return { ok: true, daCo: false, soTinCho: 0, khongGhep: true };
  } catch (e) { return { ok: false, lyDo: e.message }; }
}

function danhDauDaDongBoTrenVS(ai, phien) {
  if ((ai !== 'claude' && ai !== 'codex') || !phien) return;
  try {
    let st = { ids: {}, phienSynced: {} };
    try { st = JSON.parse(fs.readFileSync(F_DA_BOM_PROMPT, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {}
    if (!st || typeof st !== 'object') st = { ids: {}, phienSynced: {} };
    if (!st.phienSynced || typeof st.phienSynced !== 'object') st.phienSynced = {};
    st.phienSynced[ai + '|' + phien] = Date.now();
    const tmp = F_DA_BOM_PROMPT + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(st), 'utf8');
    fs.renameSync(tmp, F_DA_BOM_PROMPT);
  } catch (e) {}
  goiIPC({ op: 'vs_synced', ai, phien }).catch(() => {});
}

let dangSyncAI = Promise.resolve();
function dongBoVaoKhungAI(ai, phien, opt) {
  const run = async () => {
    opt = opt || {};
    const tuDong = !!opt.tuDong;
    const epTaiLai = !!opt.epTaiLai;
    if (!ai) return { ok: false, lyDo: 'thieu_ai' };

    if (ai === 'claude') {
      if (!phien) {
        if (!tuDong) { try { await vscode.commands.executeCommand('claude-vscode.sidebar.open'); } catch (e) {} }
        return { ok: false, lyDo: 'thieu_phien' };
      }
      suaEntrypointClaude(phien);
      try {
        // Neu dang mo tab editor Claude (claudeVSCodePanel): chi dong DUNG tab cua phien nay (khong bao gio dong nham tab Claude khac)
        const dsTabClaude = [];
        for (const grp of vscode.window.tabGroups.all) {
          for (const t of grp.tabs) {
            if (t.input instanceof vscode.TabInputWebview && t.input.viewType && t.input.viewType.includes('claudeVSCodePanel')) {
              dsTabClaude.push({ tab: t, col: grp.viewColumn });
            }
          }
        }
        const tieuDe = layTieuDeClaude(phien).toLowerCase();
        let tabChon = null;
        if (tieuDe) {
          tabChon = dsTabClaude.find((x) => {
            const lbl = String(x.tab.label || '').trim().toLowerCase();
            return lbl && (lbl === tieuDe || (lbl.length >= 6 && tieuDe.length >= 6 && (lbl.includes(tieuDe.slice(0, 24)) || tieuDe.includes(lbl.slice(0, 24)))));
          }) || null;
        }
        if (!tabChon && dsTabClaude.length === 1 && epTaiLai) tabChon = dsTabClaude[0];
        if (tabChon) {
          try { await vscode.window.tabGroups.close(tabChon.tab); } catch (e) {}
          await cho(260);
          await vscode.commands.executeCommand('claude-vscode.editor.open', phien, undefined, tabChon.col, undefined, undefined, { programmatic: 'pin-to-panel' });
          danhDauDaDongBoTrenVS('claude', phien);
          return { ok: true, reloaded: true, where: 'tab Claude' };
        }
        // Che do Sidebar (mac dinh cua Sep) hoac mo tab rieng cho phien nay ma khong dong tab khac
        await vscode.commands.executeCommand('claude-vscode.editor.open', phien, undefined, undefined, undefined, undefined, { programmatic: 'honor-preferred-location' });
        if (epTaiLai) {
          // Nap lai webview de xoa cache cu trong Sidebar Claude (khong phai khoi dong lai ca VS Code)
          await cho(180);
          try { await vscode.commands.executeCommand('workbench.action.webview.reloadWebviewAction'); } catch (e) {}
          await cho(900);
          await vscode.commands.executeCommand('claude-vscode.editor.open', phien, undefined, undefined, undefined, undefined, { programmatic: 'honor-preferred-location' });
          danhDauDaDongBoTrenVS('claude', phien);
          return { ok: true, reloaded: true, where: 'sidebar Claude' };
        }
        return { ok: true, reloaded: false, where: 'sidebar Claude' };
      } catch (e) {
        return { ok: false, lyDo: e.message };
      }
    }

    if (ai === 'codex') {
      if (!phien) {
        if (!tuDong) { try { await vscode.commands.executeCommand('chatgpt.openSidebar'); } catch (e) {} }
        return { ok: false, lyDo: 'thieu_phien' };
      }
      try {
        const uri = vscode.Uri.parse('openai-codex://route/local/' + encodeURIComponent(phien));
        let tabCodex = null;
        let colCodex = undefined;
        for (const grp of vscode.window.tabGroups.all) {
          for (const t of grp.tabs) {
            if (t.input instanceof vscode.TabInputCustom && t.input.uri && t.input.uri.scheme === 'openai-codex' && t.input.uri.path.includes(phien)) {
              tabCodex = t;
              colCodex = grp.viewColumn;
              break;
            }
          }
          if (tabCodex) break;
        }
        // Tu dong (Telegram vua xong 1 luot): chi nap lai khi Sep dang mo tab cuoc nay. Khong tu mo tab moi, vi cuoc Codex mo
        // tren VS Code bi Codex khoa ghi, tin Telegram tiep theo phai cho VS Code nha khoa (1-2 phut) moi lam duoc.
        if (tuDong && !tabCodex) return { ok: true, reloaded: false, where: 'chua_mo' };
        if (tabCodex) {
          try { await vscode.window.tabGroups.close(tabCodex); } catch (e) {}
          await cho(260);
        }
        const openOpt = { preserveFocus: tuDong && !epTaiLai, preview: false };
        if (colCodex !== undefined) openOpt.viewColumn = colCodex;
        await vscode.commands.executeCommand('vscode.openWith', uri, 'chatgpt.conversationEditor', openOpt);
        if (tabCodex || epTaiLai) danhDauDaDongBoTrenVS('codex', phien);
        return { ok: true, reloaded: !!(tabCodex || epTaiLai), where: 'khung Codex' };
      } catch (e) {
        try { await vscode.commands.executeCommand('chatgpt.openSidebar'); } catch (e2) {}
        return { ok: false, lyDo: e.message };
      }
    }

    if (ai === 'gemini') {
      try {
        if (phien && laPhienGeminiVSCode(phien)) {
          await vscode.commands.executeCommand('antigravity.openConversation', phien);
          return { ok: true, reloaded: false, where: 'khung Antigravity' };
        }
        // Sep bam mo: cuoc chay tu Telegram (kho CLI) phai dua sang kho VS Code thi khung Antigravity moi nap duoc
        if (!tuDong && phien && /^[0-9a-f-]{36}$/i.test(phien)) {
          const kq = await duaGeminiSangVSCode(phien);
          if (kq.ok) {
            await vscode.commands.executeCommand('antigravity.openConversation', kq.vsId || phien);
            if (kq.soTinCho > 0) {
              vscode.window.showInformationMessage('📱 Cuộc này còn ' + kq.soTinCho + ' lượt trao đổi qua Telegram chưa hiện trong khung 💎 Antigravity: em sẽ tự nạp vào khi Sếp nhắn tiếp ở đây.');
            } else if (kq.dangChay) {
              vscode.window.showInformationMessage('📱 Cuộc này đang chạy tiếp trên Telegram: khi xong, phần mới sẽ tự nạp vào khung 💎 Antigravity lúc Sếp nhắn tiếp ở đây.');
            }
            return { ok: true, reloaded: !kq.daCo, where: 'khung Antigravity' };
          }
          if (kq.lyDo === 'dang_chay') {
            vscode.window.showWarningMessage('📱 Cuộc Gemini này đang chạy trên Telegram. Sếp đợi AI trả lời xong rồi bấm "Mở khung Antigravity" lại nhé.');
            return { ok: false, lyDo: 'dang_chay' };
          }
          if (kq.lyDo !== 'khong_thay_cuoc') vscode.window.showWarningMessage('📱 Chưa đưa được cuộc Gemini này vào khung Antigravity: ' + kq.lyDo);
        }
        if (!tuDong) {
          await vscode.commands.executeCommand('antigravity.panel.focus');
          return { ok: true, reloaded: false, where: 'khung Antigravity' };
        }
        return { ok: false, lyDo: 'phien_cli_rieng' };
      } catch (e) {
        return { ok: false, lyDo: e.message };
      }
    }

    return { ok: false, lyDo: 'ai_la' };
  };
  const p = dangSyncAI.then(run, run);
  dangSyncAI = p.catch(() => {});
  return p;
}

let timer = null;
let thanh = null;
let panel = null;
const daXemEv = new Set();
const daXemChat = new Set();
let soMoi = 0;
let daBaoAsk = '';
let sigCu = '';
let dangKiemTra = false;
let duLieuCuoi = null;
let mocXoa = 0;
let locAI = 'all';
let phienGanNhat = null; // { ai, phien, ten, luc }

function docTinHieu(force) {
  try {
    const st = fs.statSync(F_TIN_HIEU);
    const sig = st.mtimeMs + ':' + st.size;
    if (!force && sig === sigCu) return null;
    const parsed = JSON.parse(fs.readFileSync(F_TIN_HIEU, 'utf8').replace(/^\uFEFF/, ''));
    sigCu = sig;
    duLieuCuoi = parsed;
    return duLieuCuoi;
  } catch (e) { return null; }
}

function capNhatThanh() {
  if (!thanh) return;
  const duoiAI = phienGanNhat ? ' · ' + tenAI(phienGanNhat.ai) : '';
  thanh.text = soMoi > 0 ? '$(comment-discussion) Telegram (' + soMoi + ' mới' + duoiAI + ')' : '$(comment-discussion) Telegram';
  thanh.tooltip = soMoi > 0
    ? 'Có ' + soMoi + ' tin nhắn mới trao đổi qua Telegram cho dự án này. Bấm để xem hoặc đồng bộ vào khung chat AI.'
    : 'Mở bảng Đồng bộ Telegram ↔ 3 AI (Claude, Codex, Antigravity) cho dự án đang mở.';
  thanh.show();
}

function layTinChoWorkspace(j) {
  const ds = Array.isArray(j && j.tinChat) ? j.tinChat : [];
  const fds = vscode.workspace.workspaceFolders || [];
  return ds.filter((x) => x && (x.luc || 0) > mocXoa && (!fds.length || khopWorkspace(x.d)));
}

function taoHtmlPanel(j) {
  const tatCa = layTinChoWorkspace(j);
  const ds = locAI === 'all' ? tatCa : tatCa.filter((x) => x.ai === locAI);
  const cuoi = phienGanNhat || (tatCa.length ? tatCa[tatCa.length - 1] : null);
  const nhanNutChinh = cuoi
    ? '🔄 Đồng bộ vào khung ' + tenAI(cuoi.ai)
    : '🔄 Nạp mới khung chat AI';

  const dem = { all: tatCa.length, claude: 0, codex: 0, gemini: 0 };
  for (const x of tatCa) if (dem[x.ai] !== undefined) dem[x.ai]++;

  const tabs = [
    ['all', 'Tất cả (' + dem.all + ')'],
    ['claude', '✳️ Claude (' + dem.claude + ')'],
    ['codex', '🌀 Codex (' + dem.codex + ')'],
    ['gemini', '💎 Antigravity (' + dem.gemini + ')'],
  ].map(([k, lbl]) =>
    '<button class="pill' + (locAI === k ? ' active' : '') + '" data-cmd="filter" data-ai="' + k + '">' + escHtml(lbl) + '</button>'
  ).join('');

  const items = ds.length
    ? ds.map((x) => {
        const laSep = x.loai === 'sep';
        const tieuDe = laSep
          ? '👤 Sếp · ' + gioVN(x.luc) + ' · Telegram → ' + iconAI(x.ai) + ' ' + tenAI(x.ai)
          : iconAI(x.ai) + ' ' + tenAI(x.ai) + ' · ' + gioVN(x.luc) + (x.ten ? ' · ' + x.ten : '');
        const nutMo = x.phien
          ? '<button class="mini" data-cmd="openAI" data-ai="' + escHtml(x.ai) + '" data-phien="' + escHtml(x.phien) + '">↗ Mở khung ' + escHtml(tenAI(x.ai)) + '</button>'
          : '';
        return '<div class="row ' + (laSep ? 'sep' : 'ai') + '">' +
          '<div class="bubble">' +
          '<div class="meta"><span>' + escHtml(tieuDe) + '</span>' + nutMo + '</div>' +
          '<div class="body">' + escHtml(x.noi || '') + '</div>' +
          '</div></div>';
      }).join('')
    : '<div class="empty">Chưa có tin nhắn Telegram nào cho mục đang chọn trong 24 giờ qua.<br/>Khi Sếp nhắn trên điện thoại với Claude, Codex hoặc Antigravity, cầu nối sẽ tự đồng bộ vào đúng khung chat của AI đó và lưu nhật ký tại đây.</div>';

  return '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"/><style>' +
    'body{font-family:var(--vscode-font-family,Segoe UI,sans-serif);font-size:13px;color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:12px;}' +
    '.bar{position:sticky;top:0;background:var(--vscode-editor-background);padding:0 0 10px 0;margin-bottom:10px;border-bottom:1px solid var(--vscode-panel-border);display:flex;flex-direction:column;gap:8px;}' +
    '.top{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}' +
    '.top h3{margin:0 auto 0 0;font-size:14px;font-weight:600;}' +
    '.pills{display:flex;gap:6px;flex-wrap:wrap;}' +
    'button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:none;padding:5px 10px;border-radius:4px;cursor:pointer;font-size:12px;}' +
    'button:hover{background:var(--vscode-button-hoverBackground);}' +
    'button.sec{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);}' +
    'button.pill{background:var(--vscode-editorWidget-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border);padding:3px 9px;border-radius:12px;font-size:11px;}' +
    'button.pill.active{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border-color:transparent;}' +
    'button.mini{background:rgba(127,127,127,0.22);color:inherit;padding:2px 6px;border-radius:4px;font-size:10px;margin-left:8px;}' +
    '.row{display:flex;margin:10px 0;}' +
    '.row.sep{justify-content:flex-end;}' +
    '.row.ai{justify-content:flex-start;}' +
    '.bubble{max-width:90%;padding:9px 12px;border-radius:10px;line-height:1.45;white-space:pre-wrap;word-break:break-word;}' +
    '.row.sep .bubble{background:var(--vscode-button-background);color:var(--vscode-button-foreground);}' +
    '.row.ai .bubble{background:var(--vscode-editorWidget-background);border:1px solid var(--vscode-panel-border);}' +
    '.meta{font-size:11px;opacity:0.88;margin-bottom:4px;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:6px;}' +
    '.note{font-size:11px;opacity:0.8;margin-bottom:10px;padding:6px 8px;border-left:3px solid var(--vscode-button-background);background:var(--vscode-textBlockQuote-background);}' +
    '.empty{opacity:0.75;text-align:center;margin-top:40px;line-height:1.6;}' +
    '</style></head><body>' +
    '<div class="bar">' +
    '<div class="top"><h3>📱 Đồng bộ Telegram ↔ 3 AI</h3>' +
    '<button data-cmd="syncLatest">' + escHtml(nhanNutChinh) + '</button>' +
    '<button class="sec" data-cmd="copy">📋 Chép mới nhất</button>' +
    '<button class="sec" data-cmd="clear">🧹 Ẩn tin cũ</button></div>' +
    '<div class="pills">' + tabs + '</div>' +
    '</div>' +
    '<div class="note">Chat với AI nào trên Telegram sẽ tự đồng bộ vào đúng khung chat của AI đó trên VS Code (✳️ Claude, 🌀 Codex, 💎 Antigravity). Nếu khung Sidebar Claude đang mở sẵn phiên cũ chưa tự vẽ thêm tin mới, bấm nút xanh phía trên để nạp mới tức thì mà không cần tắt mở lại VS Code.</div>' +
    '<div id="list">' + items + '</div>' +
    '<script>const v=acquireVsCodeApi();document.addEventListener("click",(e)=>{const b=e.target.closest("button[data-cmd]");if(!b)return;v.postMessage({cmd:b.dataset.cmd,ai:b.dataset.ai||"",phien:b.dataset.phien||""});});window.scrollTo(0,document.body.scrollHeight);</script>' +
    '</body></html>';
}

function vePanel() {
  if (!panel) return;
  const j = duLieuCuoi || docTinHieu(true) || {};
  panel.webview.html = taoHtmlPanel(j);
}

function moPanel(context) {
  soMoi = 0;
  capNhatThanh();
  if (panel) {
    panel.reveal(vscode.ViewColumn.Beside, true);
    vePanel();
    return;
  }
  panel = vscode.window.createWebviewPanel(
    'bocaiTelegramSync',
    '📱 Đồng bộ Telegram',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, retainContextWhenHidden: true }
  );
  panel.webview.onDidReceiveMessage(async (m) => {
    if (!m) return;
    if (m.cmd === 'filter') {
      locAI = m.ai || 'all';
      vePanel();
    } else if (m.cmd === 'openAI') {
      await dongBoVaoKhungAI(m.ai, m.phien, { tuDong: false, epTaiLai: true });
    } else if (m.cmd === 'syncLatest') {
      const ds = layTinChoWorkspace(duLieuCuoi || docTinHieu(true) || {});
      const muc = phienGanNhat || (ds.length ? ds[ds.length - 1] : null);
      if (muc && muc.ai) {
        await dongBoVaoKhungAI(muc.ai, muc.phien, { tuDong: false, epTaiLai: true });
      } else {
        vscode.commands.executeCommand('workbench.action.webview.reloadWebviewAction');
      }
    } else if (m.cmd === 'copy') {
      const ds = layTinChoWorkspace(duLieuCuoi || docTinHieu(true) || {});
      if (!ds.length) return;
      const txt = ds.slice(-4).map((x) => (x.loai === 'sep' ? 'Sếp (' + gioVN(x.luc) + '): ' : tenAI(x.ai) + ' (' + gioVN(x.luc) + '): ') + x.noi).join('\n\n');
      await vscode.env.clipboard.writeText(txt);
      vscode.window.showInformationMessage('Đã chép đoạn trao đổi Telegram gần nhất.');
    } else if (m.cmd === 'clear') {
      mocXoa = Date.now();
      vePanel();
    }
  }, null, context ? context.subscriptions : []);
  panel.onDidDispose(() => { panel = null; });
  vePanel();
}

// Cau noi bao: Sep nhan Telegram vao 1 cuoc Codex dang mo tren VS Code nen Codex khoa ghi ("already has an active writer").
// Moi cua so VS Code co Codex rieng: cua so nao dang mo tab cuoc do thi tam dong tab, Codex nha khoa sau 1-2 phut
// (sua_loi_codex.js rut thoi gian giu cuoc khong mo tu 3 gio xuong 20 giay), cau noi tu chay lai tin cua Sep.
const daXemNhaCodex = new Set();
async function nhaKhoaCodex(j) {
  for (const x of [].concat(j.nhaCodex || [])) {
    if (!x || !x.id || daXemNhaCodex.has(x.id)) continue;
    daXemNhaCodex.add(x.id);
    if (!x.phien || Date.now() - (x.luc || 0) > 300000) continue;
    const ds = [];
    for (const grp of vscode.window.tabGroups.all) {
      for (const t of grp.tabs) {
        if (t.input instanceof vscode.TabInputCustom && t.input.uri && t.input.uri.scheme === 'openai-codex' && t.input.uri.path.includes(x.phien)) ds.push(t);
      }
    }
    if (!ds.length) continue;
    for (const t of ds) { try { await vscode.window.tabGroups.close(t); } catch (e) {} }
    vscode.window.showInformationMessage('📱 Sếp vừa nhắn Telegram vào cuộc 🌀 Codex' + (x.ten ? ' (' + x.ten + ')' : '') +
      ' đang mở ở đây, nên em tạm đóng tab cuộc này để Codex nhả khoá cho Telegram làm tiếp (khoảng 1-2 phút). Xong việc sẽ có thông báo kèm nút "🌀 Mở khung Codex" để Sếp xem tiếp.');
  }
}

async function kiemTra(khoiTao, context) {
  if (dangKiemTra) return;
  dangKiemTra = true;
  try {
  const j = docTinHieu(false);
  if (!j) return;
  await nhaKhoaCodex(j);
  const dsEv = Array.isArray(j.suKien) ? j.suKien : [];
  const dsChat = Array.isArray(j.tinChat) ? j.tinChat : [];
  if (khoiTao) {
    for (const ev of dsEv) if (ev && ev.id) daXemEv.add(ev.id);
    for (const c of dsChat) if (c && c.id) daXemChat.add(c.id);
    const cuaWS = dsEv.filter((ev) => ev && khopWorkspace(ev.d));
    if (cuaWS.length) {
      const cuoi = cuaWS[cuaWS.length - 1];
      phienGanNhat = { ai: cuoi.ai, phien: cuoi.phien, ten: cuoi.ten, luc: cuoi.luc };
    }
    if (j.pendingAsk && j.pendingAsk.askId) daBaoAsk = j.pendingAsk.askId;
    capNhatThanh();
    return;
  }
  let coChatMoi = false;
  for (const c of dsChat) {
    if (!c || !c.id || daXemChat.has(c.id)) continue;
    daXemChat.add(c.id);
    if (!khopWorkspace(c.d)) continue;
    coChatMoi = true;
    if (c.ai && c.phien) phienGanNhat = { ai: c.ai, phien: c.phien, ten: c.ten, luc: c.luc };
    if (!panel || !panel.visible) soMoi++;
  }
  if (coChatMoi) {
    capNhatThanh();
    vePanel();
  }
  for (const ev of dsEv) {
    if (!ev || !ev.id || daXemEv.has(ev.id)) continue;
    daXemEv.add(ev.id);
    if (!khopWorkspace(ev.d)) continue;
    phienGanNhat = { ai: ev.ai, phien: ev.phien, ten: ev.ten, luc: ev.luc };
    capNhatThanh();
    const ai = tenAI(ev.ai);
    const ic = iconAI(ev.ai);
    const dongSep = ev.sep ? 'Sếp: "' + ev.sep + '" → ' : '';

    // Tu dong dong bo thang vao DUNG khung chat cua AI tuong ung (Claude / Codex / Antigravity)
    const kqSync = await dongBoVaoKhungAI(ev.ai, ev.phien, { tuDong: true, epTaiLai: false });

    if (ev.ai === 'codex' && kqSync && kqSync.where === 'chua_mo') {
      const nutMo = '🌀 Mở khung Codex';
      vscode.window.showInformationMessage(
        '📱 Telegram vừa xong cuộc 🌀 Codex (' + (ev.ten || '') + '): ' + dongSep + (ev.tomTat || 'đã cập nhật'),
        nutMo, '📱 Xem nhật ký'
      ).then(async (chon) => {
        if (chon === nutMo) {
          soMoi = 0; capNhatThanh();
          await dongBoVaoKhungAI('codex', ev.phien, { tuDong: false, epTaiLai: false });
        } else if (chon === '📱 Xem nhật ký') {
          moPanel(context);
        }
      });
    } else if (ev.ai === 'claude' || ev.ai === 'codex') {
      const nutLamMoi = '🔄 Nạp mới khung ' + ai;
      const nhan = kqSync && kqSync.reloaded
        ? '📱 Đã đồng bộ trực tiếp vào khung ' + ic + ' ' + ai + ' (' + (ev.ten || '') + '): ' + dongSep + (ev.tomTat || 'đã cập nhật')
        : '📱 Tin mới từ Telegram đã chuyển vào khung ' + ic + ' ' + ai + ' (' + (ev.ten || '') + '): ' + dongSep + (ev.tomTat || 'đã cập nhật');
      vscode.window.showInformationMessage(nhan, nutLamMoi, '📱 Xem nhật ký').then(async (chon) => {
        if (chon === nutLamMoi) {
          soMoi = 0; capNhatThanh();
          await dongBoVaoKhungAI(ev.ai, ev.phien, { tuDong: false, epTaiLai: true });
        } else if (chon === '📱 Xem nhật ký') {
          moPanel(context);
        }
      });
    } else if (ev.ai === 'gemini') {
      vscode.window.showInformationMessage(
        coBanGeminiVSCode(ev.phien)
          ? '📱 Đã đồng bộ vào khung 💎 Antigravity (' + (ev.ten || '') + '): ' + dongSep + 'sẽ hiện ngay trong cuộc chat khi Sếp nhắn tiếp.'
          : '📱 Telegram vừa xong cuộc 💎 Gemini (' + (ev.ten || '') + '): ' + dongSep + (ev.tomTat || 'đã cập nhật') + ' — Sếp bấm "💎 Mở Antigravity" để đưa cuộc này vào khung Antigravity.',
        '💎 Mở Antigravity',
        '📱 Xem nhật ký'
      ).then(async (chon) => {
        if (chon === '💎 Mở Antigravity') {
          await dongBoVaoKhungAI('gemini', ev.phien, { tuDong: false, epTaiLai: false });
        } else if (chon === '📱 Xem nhật ký') {
          moPanel(context);
        }
      });
    }
  }
  const ask = j.pendingAsk;
  if (ask && ask.askId && ask.askId !== daBaoAsk && Date.now() - (ask.luc || 0) < 600000 && khopWorkspace(ask.d)) {
    daBaoAsk = ask.askId;
    vscode.window.showInformationMessage(
      '📱 Câu hỏi từ ' + tenAI(ask.ai) + ' đang chờ Sếp bấm trên Telegram: ' + (ask.cau || ''),
      '💻 Trả lời ngay trên VS Code'
    ).then(async (chon) => {
      if (chon === '💻 Trả lời ngay trên VS Code') {
        await goiIPC({ op: 'release_ask', askId: ask.askId });
      }
    });
  } else if (!ask) {
    daBaoAsk = '';
  }
  } finally { dangKiemTra = false; }
}

async function activate(context) {
  thanh = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  thanh.command = 'dongBoTelegram.moBang';
  const lenhMo = vscode.commands.registerCommand('dongBoTelegram.moBang', () => moPanel(context));
  const lenhDongBoAI = vscode.commands.registerCommand('dongBoTelegram.dongBoAI', async () => {
    const j = docTinHieu(true) || duLieuCuoi || {};
    const ds = layTinChoWorkspace(j);
    const muc = phienGanNhat || (ds.length ? ds[ds.length - 1] : null);
    if (muc && muc.ai) {
      soMoi = 0; capNhatThanh();
      await dongBoVaoKhungAI(muc.ai, muc.phien, { tuDong: false, epTaiLai: true });
    } else {
      vscode.window.showInformationMessage('Chưa có hội thoại Telegram nào cho dự án này để đồng bộ.');
    }
  });
  const lenhTaiLai = vscode.commands.registerCommand('dongBoTelegram.taiLai', async () => {
    soMoi = 0; capNhatThanh();
    if (phienGanNhat && phienGanNhat.ai) {
      await dongBoVaoKhungAI(phienGanNhat.ai, phienGanNhat.phien, { tuDong: false, epTaiLai: true });
    } else {
      vscode.commands.executeCommand('workbench.action.webview.reloadWebviewAction');
    }
  });
  context.subscriptions.push(thanh, lenhMo, lenhDongBoAI, lenhTaiLai);
  kiemTra(true, context);
  capNhatThanh();
  timer = setInterval(() => { kiemTra(false, context).catch(() => {}); }, 2500);
  context.subscriptions.push({ dispose: () => { if (timer) clearInterval(timer); } });
}

function deactivate() {
  if (timer) { clearInterval(timer); timer = null; }
  if (panel) { try { panel.dispose(); } catch (e) {} panel = null; }
}

module.exports = { activate, deactivate };
