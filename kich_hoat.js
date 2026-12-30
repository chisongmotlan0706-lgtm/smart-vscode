// Khoá Smart VScode bằng 1 mật khẩu chung (Sếp chốt 30/12/2026): ai có mật khẩu của Sếp thì mới dùng được.
//  - Bộ cài nằm trong extension nhưng đã mã hoá (bo_cai.bin, AES-256-GCM). Không có mật khẩu thì không mở ra được.
//  - Mật khẩu KHÔNG nằm trong extension, chỉ có muối và mã kiểm tra (ban.json). Kiểm ngay trên máy, không cần mạng, không gửi đi đâu.
//  - Nhập đúng 1 lần: máy cất khoá suy ra từ mật khẩu (không cất mật khẩu). Bản mới cùng mật khẩu thì tự mở, không hỏi lại.
//  - Sếp đổi mật khẩu rồi phát hành: máy nào lên bản đó cũng phải nhập mật khẩu mới.
//  - Máy đã dùng từ trước: có 7 ngày để nhập, trong lúc đó mọi thứ chạy như cũ.
//  - Máy phát hành (Case 09, có đúng khoá ký) luôn mở.
// File này không dùng gì của VS Code để thử được riêng.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PHUT = 60 * 1000;
const NGAY = 24 * 60 * PHUT;
const GIA_HAN = 7 * NGAY;

// Mật khẩu -> khoá 32 byte. Cố ý nặng (khoảng 1 giây, 128 MB) để không dò mật khẩu hàng loạt được.
function layKhoa(matKhau, muoi) {
  return new Promise((xong, hong) => crypto.scrypt(String(matKhau).trim().normalize('NFC'), Buffer.from(muoi, 'hex'), 32,
    { N: 131072, r: 8, p: 4, maxmem: 256 * 1024 * 1024 }, (loi, k) => (loi ? hong(loi) : xong(k))));
}
const nhanh = (khoa, viec) => crypto.createHmac('sha256', khoa).update('smart-vscode|' + viec).digest();
const maKiem = (khoa) => nhanh(khoa, 'kiem').toString('hex');
function maHoa(b, khoa) {
  const so = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', nhanh(khoa, 'bo_cai'), so);
  const t = Buffer.concat([c.update(b), c.final()]);
  return Buffer.concat([so, c.getAuthTag(), t]);
}
function giaiMa(b, khoa) {
  const d = crypto.createDecipheriv('aes-256-gcm', nhanh(khoa, 'bo_cai'), b.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

// moi: { rieng, muoi, kiem, khoa_phat_hanh (PEM), bayGio? }
function taoKichHoat(moi) {
  const F = path.join(moi.rieng, 'kich_hoat.json');
  const F_CO_KHOA = path.join(moi.rieng, 'kich_hoat_khoa.txt'); // có file này = máy đang khoá (file .bat của bộ cài nhìn vào đây)
  const bayGio = moi.bayGio || Date.now;
  let laPH = null;

  // Chờ ngắn, dài ngắn ngẫu nhiên để nhiều cửa sổ không thử lại trùng nhịp. Tối đa khoảng 1,5 giây.
  const SO_LAN = 30;
  const nghi = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 + Math.floor(Math.random() * 60));
  // Chưa có file = máy mới. Có file mà đang bị phần mềm khác giữ: thử lại rồi báo lỗi, KHÔNG coi là máy mới (kẻo ghi đè mất khoá đã cất).
  function doc() {
    let t;
    for (let i = 0; ; i++) {
      try { t = fs.readFileSync(F, 'utf8'); break; }
      catch (e) { if (e.code === 'ENOENT') return {}; if (i >= SO_LAN) throw e; nghi(); }
    }
    try { const o = JSON.parse(t); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }
  function ghi(doi) {
    const o = Object.assign(doc(), doi);
    fs.mkdirSync(moi.rieng, { recursive: true });
    const tam = F + '.' + process.pid + '.tam';
    fs.writeFileSync(tam, JSON.stringify(o, null, 2));
    for (let i = 0; ; i++) { // cửa sổ khác đang đọc thì Windows không cho đổi tên: thử lại
      try { fs.renameSync(tam, F); break; } catch (e) { if (i >= SO_LAN) { try { fs.unlinkSync(tam); } catch (e2) { /* bỏ qua */ } throw e; } nghi(); }
    }
    return o;
  }

  // Máy phát hành: có khoá ký KHỚP với khoá công khai (tạo file giả không qua được)
  function laMayPhatHanh() {
    if (laPH === null) {
      try {
        const pem = fs.readFileSync(path.join(moi.rieng, 'khoa_phat_hanh', 'rieng.pem'), 'utf8');
        const xuat = (k) => k.export({ type: 'spki', format: 'der' }).toString('base64');
        laPH = xuat(crypto.createPublicKey(pem)) === xuat(crypto.createPublicKey(moi.khoa_phat_hanh));
      } catch (e) { laPH = false; }
    }
    return laPH;
  }

  // Khoá đã cất trên máy, chỉ trả về khi đúng với bản đang chạy. Cất theo mã kiểm tra: cửa sổ còn chạy bản cũ không bị khoá oan lúc đổi mật khẩu.
  function khoaTrenMay(o) {
    const h = o.mat_khau && o.mat_khau[moi.kiem];
    if (!/^[0-9a-f]{64}$/.test(String(h))) return null;
    const k = Buffer.from(h, 'hex');
    return maKiem(k) === moi.kiem ? k : null;
  }

  // Trạng thái hiện tại, chỉ đọc trên máy. mo = được dùng.
  function tinhTrang() {
    if (laMayPhatHanh()) return { mo: true, vi: 'phat_hanh' };
    const o = doc();
    if (khoaTrenMay(o)) return { mo: true, vi: 'mat_khau' };
    if (o.mat_khau) return { mo: false, vi: 'doi_mat_khau' };
    if (o.gia_han_den > bayGio()) return { mo: true, vi: 'gia_han', den: Math.min(o.gia_han_den, bayGio() + GIA_HAN) };
    return { mo: false, vi: 'chua' };
  }

  // Lần đầu chạy bản có khoá: máy đã dùng từ trước được 7 ngày. Chỉ tính 1 lần (moc: mốc đã nhớ ở chỗ khác, xoá file cũng không được tính lại).
  function batDau(daDungTuTruoc, moc) {
    const o = doc();
    return o.gia_han_den !== undefined ? o : ghi({ gia_han_den: moc !== undefined ? moc : daDungTuTruoc ? bayGio() + GIA_HAN : 0 });
  }

  async function nhapMatKhau(mk) {
    if (!String(mk || '').trim()) throw new Error('Bạn chưa nhập mật khẩu.');
    const k = await layKhoa(mk, moi.muoi);
    if (maKiem(k) !== moi.kiem) throw new Error('Mật khẩu chưa đúng. Bạn xem lại chữ hoa, chữ thường và ký tự cuối.');
    ghi({ mat_khau: Object.assign({}, doc().mat_khau, { [moi.kiem]: k.toString('hex') }) });
    return tinhTrang();
  }

  // Mở bộ cài đã mã hoá trong extension, bung ra thư mục. Trả về số file.
  function moKit(f, sha256, dich) {
    const k = khoaTrenMay(doc());
    if (!k) throw new Error('chưa nhập mật khẩu');
    const b = fs.readFileSync(f);
    if (crypto.createHash('sha256').update(b).digest('hex') !== sha256) throw new Error('bộ cài trong extension bị lỗi (sai mã kiểm tra), hãy cài lại extension');
    const goi = giaiMa(b, k);
    fs.rmSync(dich, { recursive: true, force: true });
    return bungKit(goi, dich);
  }

  // File cờ cho các file .bat của bộ cài. Không bao giờ ghi trên máy phát hành.
  function datCo(khoa) {
    try {
      if (khoa && !laMayPhatHanh()) { if (!fs.existsSync(F_CO_KHOA)) fs.writeFileSync(F_CO_KHOA, 'May nay chua nhap mat khau Smart VScode. Mo VS Code, bam nut Smart de nhap.\r\n'); }
      else fs.rmSync(F_CO_KHOA, { force: true });
    } catch (e) { /* lần sau */ }
  }

  return { laMayPhatHanh, tinhTrang, batDau, nhapMatKhau, moKit, datCo, doc, F };
}

// Gói bộ cài: gzip( [4 byte độ dài mục lục][mục lục JSON: [{ p, n }]][nội dung các file nối nhau] )
function goiKit(thuMuc) {
  const muc = [], ds = [];
  (function di(con) {
    for (const ten of fs.readdirSync(path.join(thuMuc, con)).sort()) {
      const rel = con ? con + '/' + ten : ten, f = path.join(thuMuc, rel);
      if (fs.statSync(f).isDirectory()) { di(rel); continue; }
      const b = fs.readFileSync(f); muc.push({ p: rel, n: b.length }); ds.push(b);
    }
  })('');
  const j = Buffer.from(JSON.stringify(muc), 'utf8'), dai = Buffer.alloc(4); dai.writeUInt32LE(j.length);
  return zlib.gzipSync(Buffer.concat([dai, j].concat(ds)), { level: 9 });
}
function bungKit(b, dich) {
  const t = zlib.gunzipSync(b, { maxOutputLength: 100 * 1024 * 1024 });
  const n = t.readUInt32LE(0), muc = JSON.parse(t.subarray(4, 4 + n).toString('utf8')), goc = path.resolve(dich) + path.sep;
  let o = 4 + n;
  if (muc.reduce((s, m) => s + m.n, o) !== t.length) throw new Error('gói bộ cài hỏng');
  for (const m of muc) {
    const f = path.resolve(dich, m.p);
    if (!f.startsWith(goc)) throw new Error('gói bộ cài có đường dẫn lạ');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, t.subarray(o, o + m.n)); o += m.n;
  }
  return muc.length;
}

module.exports = { taoKichHoat, goiKit, bungKit, layKhoa, maKiem, maHoa, giaiMa, NGAY };
