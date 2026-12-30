// Màn hình nhập mật khẩu của Smart VScode.
'use strict';
const vscode = require('vscode');
const crypto = require('crypto');

let bang = null;

const CSS = `body{font-family:var(--vscode-font-family);font-size:15px;color:var(--vscode-foreground);display:flex;justify-content:center;padding:40px 16px}
main{width:100%;max-width:460px}h1{font-size:22px;margin:0 0 8px}p{line-height:1.55;margin:0 0 16px}label{display:block;margin:0 0 6px;font-weight:600}
#mk{box-sizing:border-box;width:100%;font:inherit;padding:10px 12px;margin:0 0 12px;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-widget-border,#8886));border-radius:4px}
input:focus-visible,button:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}
.hien{display:flex;align-items:center;gap:8px;font-weight:400;margin:0 0 18px;cursor:pointer}.hien input{width:16px;height:16px;margin:0}
button{font:inherit;font-weight:600;padding:10px 18px;border:0;border-radius:4px;cursor:pointer;color:var(--vscode-button-foreground);background:var(--vscode-button-background)}
button:hover{background:var(--vscode-button-hoverBackground)}button:disabled{opacity:.6;cursor:default}
.nho{font-size:13px;color:var(--vscode-descriptionForeground);margin-top:20px}#bao{min-height:1.5em;margin-top:16px}#bao.loi{color:var(--vscode-errorForeground)}`;

const JS = `const vs=acquireVsCodeApi(),$=(i)=>document.getElementById(i);
$('don').addEventListener('submit',(e)=>{e.preventDefault();$('gui').disabled=true;bao('Đang kiểm tra...');vs.postMessage({l:'mo',mk:$('mk').value})});
$('hien').addEventListener('change',()=>{$('mk').type=$('hien').checked?'text':'password'});
function bao(s,loi){$('bao').textContent=s||'';$('bao').className=loi?'loi':''}
addEventListener('message',(e)=>{const d=e.data;$('mo').textContent=d.mo;if(d.loi!==undefined){$('gui').disabled=false;bao(d.loi,true);$('mk').focus();$('mk').select()}});
vs.postMessage({l:'san'});$('mk').focus();`;

function chu(tt) {
  if (tt.vi === 'gia_han') return 'Từ nay Smart VScode cần mật khẩu. Máy này đã dùng từ trước nên vẫn chạy bình thường tới ' + new Date(tt.den).toLocaleDateString('vi-VN') + '. Bạn nhắn Quam để lấy mật khẩu và nhập trước ngày đó nhé.';
  if (tt.vi === 'doi_mat_khau') return 'Quam đã đổi mật khẩu. Bạn nhắn Quam để lấy mật khẩu mới rồi nhập vào đây.';
  return 'Bạn cần mật khẩu của Quam để dùng Smart VScode. Chưa có thì nhắn Quam.';
}

// moKhoa(matKhau): đúng thì xong, sai thì báo lỗi bằng câu cho người dùng đọc
function moManHinh(tt, moKhoa) {
  if (bang) { capNhat(tt); bang.reveal(); return; }
  const so = crypto.randomBytes(16).toString('hex');
  const b = bang = vscode.window.createWebviewPanel('smartVscodeKichHoat', 'Mở khoá Smart VScode', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
  b.onDidDispose(() => { if (bang === b) bang = null; });
  b.webview.onDidReceiveMessage(async (m) => {
    if (m.l === 'san') return capNhat(tt);
    if (m.l !== 'mo') return;
    try { await moKhoa(m.mk); dong(); }
    catch (e) { if (bang === b) b.webview.postMessage({ mo: chu(tt), loi: e.message }); }
  });
  b.webview.html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${so}'; script-src 'nonce-${so}'"><meta name="viewport" content="width=device-width"><title>Mở khoá Smart VScode</title><style nonce="${so}">${CSS}</style></head><body><main>
<h1>Mở khoá Smart VScode</h1><p id="mo"></p>
<form id="don"><label for="mk">Mật khẩu</label><input id="mk" type="password" maxlength="200" autocomplete="off" spellcheck="false" required>
<label class="hien"><input id="hien" type="checkbox">Hiện mật khẩu</label>
<button id="gui" type="submit">Mở khoá</button></form>
<p id="bao" role="status" aria-live="polite"></p>
<p class="nho">Chỉ cần nhập 1 lần trên mỗi máy. Mật khẩu được kiểm tra ngay trên máy này, không gửi đi đâu.</p>
</main><script nonce="${so}">${JS}</script></body></html>`;
}
function capNhat(tt) { if (bang) bang.webview.postMessage({ mo: chu(tt) }); }
function dong() { if (bang) bang.dispose(); }
module.exports = { moManHinh, capNhat, dong };
