// Tu dong bam "Accept" cac thay doi Gemini (Google Antigravity) vua sua file — Sep chot 22/10/2026: toan quyen, khong hoi.
// Antigravity khong co cong tac tat buoc duyet, chi co lenh accept tung file -> theo doi file vua doi roi goi lenh do.
// 1.0.1: theo doi ca file Gemini sua tren dia ma chua mo (antigravity.autoOpenFiles mac dinh false), goi them lenh accept dang song song.
'use strict';
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const FILE_LOG = path.join(process.env.LOCALAPPDATA || '', 'TrungAI', 'tu_dong_accept_antigravity.log');
const LENH_ACCEPT = ['antigravity.inlineDiff.acceptAll', 'antigravity.sideBySide.acceptAll'];
const CHO_MS = [1500, 5000, 15000]; // thu lai vai lan vi Antigravity dang ky thay doi hoi tre
const NHO_FILE_MS = 60000;
const BO_QUA = /[\\/](\.git|node_modules|\.ai_viec|\.runtime|\.venv|__pycache__)[\\/]/;

const fileVuaDoi = new Map(); // uri -> lan doi cuoi
const henGio = new Map();
let lenhCo = LENH_ACCEPT;

function ghiLog(s) {
  try { fs.mkdirSync(path.dirname(FILE_LOG), { recursive: true }); fs.appendFileSync(FILE_LOG, new Date().toISOString() + ' ' + s + '\n'); } catch (e) { /* bo qua */ }
}

function batKhong() {
  return vscode.workspace.getConfiguration('tuDongAccept').get('batTuDong', true);
}

async function acceptFile(uri) {
  for (const lenh of lenhCo) {
    try {
      await vscode.commands.executeCommand(lenh, uri);
    } catch (e) {
      ghiLog('loi ' + lenh + ' ' + uri.fsPath + ': ' + (e && e.message));
    }
  }
}

function hen(uri) {
  if (!batKhong() || uri.scheme !== 'file' || BO_QUA.test(uri.fsPath)) return;
  const k = uri.toString();
  fileVuaDoi.set(k, { uri, luc: Date.now() });
  for (const t of henGio.get(k) || []) clearTimeout(t);
  henGio.set(k, CHO_MS.map((ms) => setTimeout(() => acceptFile(uri), ms)));
}

async function activate(context) {
  ghiLog('bat dau');
  try {
    const tatCa = await vscode.commands.getCommands(true);
    lenhCo = LENH_ACCEPT.filter((l) => tatCa.includes(l));
    ghiLog('lenh accept co: ' + (lenhCo.join(', ') || 'khong co (chua cai Antigravity?)'));
  } catch (e) { /* giu danh sach mac dinh */ }
  const theoDoi = vscode.workspace.createFileSystemWatcher('**/*');
  context.subscriptions.push(
    theoDoi,
    theoDoi.onDidChange(hen),
    theoDoi.onDidCreate(hen),
    vscode.workspace.onDidOpenTextDocument((d) => hen(d.uri)),
    vscode.workspace.onDidChangeTextDocument((e) => { if (e.contentChanges.length) hen(e.document.uri); }),
    vscode.window.onDidChangeVisibleTextEditors((eds) => eds.forEach((ed) => hen(ed.document.uri)))
  );
  // Quet lai dinh ky cac file vua doi trong 1 phut, phong khi bo lo su kien
  const quet = setInterval(() => {
    if (!batKhong()) return;
    const bayGio = Date.now();
    for (const [k, v] of fileVuaDoi) {
      if (bayGio - v.luc > NHO_FILE_MS) fileVuaDoi.delete(k);
      else acceptFile(v.uri);
    }
  }, 10000);
  context.subscriptions.push({ dispose: () => clearInterval(quet) });
}

function deactivate() {
  for (const ds of henGio.values()) ds.forEach(clearTimeout);
}

module.exports = { activate, deactivate };
