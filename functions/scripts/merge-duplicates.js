#!/usr/bin/env node
/**
 * Việc 2 (12/08/2026) — Gộp/khóa bài trùng do auto-scheduler đẻ ra.
 *
 * ⚠️ PHÁT HIỆN 12/08: auto-scheduler KHÔNG đẻ URL mới — nó GHÉ ĐÈ bài static
 * đang rank (doc(slug).set() không merge, slug topic trùng static slug).
 * 14 bài static bị ghi đè 28/07→11/08 (VN). Vì vậy:
 *   - Không cần redirect cho chống mối/chọn đất (cùng URL, chỉ đổi nội dung)
 *     → quyết định "restore nội dung static hay giữ nội dung AI" nằm ở
 *       scripts/restore-overwritten-articles.js (người duyệt quyết).
 *   - Chỉ 1 cặp URL-trùng-thật cần 301: so-sanh-keo-lai-ah1-ah7 (06/22).
 *
 * Modes:
 *   node scripts/merge-duplicates.js              → discover (read-only, như cũ)
 *   node scripts/merge-duplicates.js --apply      → áp REDIRECTS bên dưới
 *   node scripts/merge-duplicates.js --block-topics [--commit]
 *       → khóa topic pending có slug trùng static (mặc định chỉ báo kế hoạch)
 *   ROLLBACK=1 node scripts/merge-duplicates.js   → strip redirectTo khỏi REDIRECTS
 */
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

admin.initializeApp({ projectId: 'keolai-63ec1' });
const db = admin.firestore();

const STATIC_SLUGS = new Set(
  JSON.parse(fs.readFileSync(path.join(__dirname, '../static-article-slugs.json'), 'utf8'))
);

// ─── Cặp ĐÃ XÁC NHẬN (12/08/2026 — từ discovery thực tế) ───
// 2c. AH7/AH1: giữ static đang rank ← bản Firestore 06/22 (Not indexed, cùng topic)
const REDIRECTS = {
  'so-sanh-keo-lai-ah1-ah7': 'keo-lai-ah7-dac-tinh-va-so-sanh',
  // Đồng bộ doc với redirect CDN đã deploy (phase 1): doc chưa có redirectTo
  // → serveSitemap vẫn liệt kê URL dù CDN đã 301 (phát hiện khi verify 12/08).
  'cach-xu-ly-dat-truoc-khi-trong-keo': 'kinh-nghiem-xu-ly-dat-truoc-khi-trong-keo-giam-hom',
};
// (2a/2b/2d chống mối · chọn đất · chi phí = GHÉ ĐÈ cùng URL, không phải URL
//  trùng → xử lý bằng restore-overwritten-articles.js, không redirect.)

// ─── Canonical tuyệt đối (không được redirect đi) ───
const CANONICALS = new Set([
  'cach-chong-moi-cho-keo-lai',
  'cach-chon-dat-trong-keo-lai',
  'keo-lai-ah7-dac-tinh-va-so-sanh',
  'chi-phi-trong-1-ha-keo-lai',
  'bang-gia-cay-giong-keo-lai-2025',
]);

// ─── Nhóm keyword quét trùng (discover) ───
const CLUSTERS = [
  { canon: 'cach-chong-moi-cho-keo-lai', re: /chong.*moi|moi.*keo|moi.*goc|moi.*re/i, note: 'Chống mối' },
  { canon: 'cach-chon-dat-trong-keo-lai', re: /chon-dat|dat-trong-keo|dat-trong-cay/i, note: 'Chọn đất' },
  { canon: 'keo-lai-ah7-dac-tinh-va-so-sanh', re: /ah7|so-sanh.*ah1.*ah7/i, note: 'AH7/AH1' },
  { canon: 'chi-phi-trong-1-ha-keo-lai', re: /chi-phi|1-ha|1-hecta|bao-nhieu-tien/i, note: 'Chi phí 1ha' },
  { canon: 'bang-gia-cay-giong-keo-lai-2025', re: /bang-gia|mua-giong|gia-giong|cay-giong/i, note: 'Bảng giá giống' },
];

const args = process.argv.slice(2);
const modeApply = args.includes('--apply');
const modeBlockTopics = args.includes('--block-topics');
const commit = args.includes('--commit');
const rollback = process.env.ROLLBACK === '1';

function norm(s) {
  return (s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ');
}

function similarity(a, b) {
  const ta = new Set(norm(a).split(' ').filter(w => w.length > 2));
  const tb = new Set(norm(b).split(' ').filter(w => w.length > 2));
  if (!ta.size || !tb.size) return 0;
  const common = [...ta].filter(w => tb.has(w)).length;
  return common / Math.min(ta.size, tb.size);
}

async function discover() {
  console.log('== DISCOVER: quét articles tìm cặp nghi trùng (read-only) ==\n');
  const snap = await db.collection('articles').orderBy('publishedAt', 'desc').get();
  const docs = snap.docs.map(d => ({ slug: d.id, ...d.data() }));
  const live = docs.filter(d => !d.redirectTo && !d.retired);
  console.log(`Tổng articles: ${docs.length} | đang phục vụ: ${live.length}\n`);

  // Báo các static slug bị auto-scheduler ghi đè
  const overwritten = live.filter(d => STATIC_SLUGS.has(d.id) && d.source === 'auto-scheduler');
  if (overwritten.length) {
    console.log(`⚠️ ${overwritten.length} static slug ĐANG BỊ auto-scheduler GHÉ ĐÈ (cần restore/giữ AI):`);
    for (const d of overwritten) {
      const pub = d.publishedAt?.toDate?.()?.toISOString().slice(0, 10) || '?';
      console.log(`   ${d.slug}  [${pub}]`);
    }
    console.log('');
  }

  let found = 0;
  for (const c of CLUSTERS) {
    const hits = live.filter(d =>
      d.slug !== c.canon && (c.re.test(d.slug) || c.re.test(norm(d.title).replace(/\s+/g, '-')) || similarity(d.title, c.canon) > 0.35)
    );
    if (!hits.length) continue;
    found++;
    console.log(`▸ ${c.note} — canonical: ${c.canon}`);
    for (const h of hits) {
      if (STATIC_SLUGS.has(h.slug)) continue; // static slug chỉ là canonical của cluster khác
      const pub = h.publishedAt?.toDate?.()?.toISOString().slice(0, 10) || h.publishedDate || '?';
      const src = h.source || '?';
      const sim = Math.round(similarity(h.title, c.canon) * 100);
      console.log(`    ${h.slug}  [${pub}] src=${src} sim=${sim}%  "${(h.title || '').slice(0, 60)}"`);
    }
  }
  if (!found) console.log('Không thấy cặp nghi trùng nào ngoài canonical.');
}

async function applyRedirects() {
  const pairs = Object.entries(REDIRECTS);
  if (!pairs.length) { console.log('REDIRECTS trống.'); return; }
  console.log(`APPLY MODE: ${pairs.length} cặp redirect sẽ được set.`);
  for (const [from, to] of pairs) {
    const fromRef = db.collection('articles').doc(from);
    const toRef = db.collection('articles').doc(to);
    const [fromSnap, toSnap] = await Promise.all([fromRef.get(), toRef.get()]);
    if (!fromSnap.exists) { console.log(`SKIP (không tồn tại): ${from}`); continue; }
    if (!toSnap.exists) { console.error(`STOP (canonical không tồn tại): ${to}`); continue; }
    if (toSnap.data().redirectTo) { console.error(`STOP (canonical ${to} có redirectTo — không hợp lệ)`); continue; }
    if (CANONICALS.has(from)) { console.error(`STOP (${from} là canonical — không redirect được)`); continue; }
    await fromRef.update({ redirectTo: to });
    console.log(`OK: ${from} -> redirectTo=${to}`);
  }
}

async function rollbackRedirects() {
  for (const [from] of Object.entries(REDIRECTS)) {
    const ref = db.collection('articles').doc(from);
    const snap = await ref.get();
    if (!snap.exists) { console.log(`SKIP (không tồn tại): ${from}`); continue; }
    await ref.update({ redirectTo: admin.firestore.FieldValue.delete() });
    console.log(`ROLLED BACK: ${from}`);
  }
}

/**
 * Topic pending trùng CHỦ ĐỀ dù khác slug (đã đối chiếu 12/08/2026):
 *   p1  chi-phi-trong-1-hecta-keo-lai    ≡ chi-phi-trong-1-ha-keo-lai (static)
 *   p8  thu-hoach-keo-lai-dung-thoi-diem ≡ thoi-diem-thu-hoach-keo-lai (static)
 *   p5  trong-rung-keo-lai-dat-chung-chi-fsc ≡ rung-trong-keo-lai-va-chung-chi-fsc
 *       + chung-chi-fsc-cho-rung-keo-lai (đã đăng 04/03 → bài FSC thứ 3)
 */
const TOPIC_OVERLAPS = {
  'chi-phi-trong-1-hecta-keo-lai': 'trùng chủ đề chi-phi-trong-1-ha-keo-lai (static)',
  'thu-hoach-keo-lai-dung-thoi-diem': 'trùng chủ đề thoi-diem-thu-hoach-keo-lai (static)',
  'trong-rung-keo-lai-dat-chung-chi-fsc': 'trùng chủ đề FSC — đã có 2 bài FSC (static + 04/03)',
};

/**
 * Khóa topic pending trùng static (ngăn scheduler ghi đè tiếp).
 * Không xóa — set status='blocked' để còn khôi phục được. Chỉ giữ lại topic
 * không trùng (hiện không còn cái nào; người dùng sẽ tự thêm topic "giá AH1 sỉ").
 */
async function blockCollidingTopics() {
  const snap = await db.collection('topics').where('status', '==', 'pending').get();
  const pending = snap.docs.map(d => ({ slug: d.data().slug || d.id, ref: d.ref, data: d.data() }));
  if (!pending.length) { console.log('Không có topic pending nào.'); return; }

  console.log(`Kiểm tra ${pending.length} topic pending:`);
  const collisions = [];
  for (const t of pending) {
    const collide = STATIC_SLUGS.has(t.slug) || t.data.redirectTo || TOPIC_OVERLAPS[t.slug];
    const reason = STATIC_SLUGS.has(t.slug) ? 'slug trùng static article'
      : TOPIC_OVERLAPS[t.slug] ? TOPIC_OVERLAPS[t.slug]
      : t.data.redirectTo ? 'topic đã có redirectTo' : null;
    console.log(`  ${collide ? '⚠️ TRÙNG' : '  ok   '} [p${t.data.priority ?? '-'}] ${t.slug} ${reason ? `— ${reason}` : ''}`);
    if (collide) collisions.push({ ...t, reason });
  }

  if (!collisions.length) { console.log('\nKhông có topic pending nào trùng — queue an toàn.'); return; }
  console.log(`\n${collisions.length} topic pending trùng — ${commit ? 'sẽ set status=blocked' : 'KHÔNG ghi (cần --commit)'}:`);
  for (const c of collisions) console.log(`   → ${c.slug} (${c.reason})`);

  if (commit) {
    for (const c of collisions) {
      await c.ref.update({ status: 'blocked', blockedAt: admin.firestore.FieldValue.serverTimestamp(), blockedReason: c.reason });
      console.log(`BLOCKED: ${c.slug}`);
    }
  }
}

(async () => {
  if (rollback) await rollbackRedirects();
  else if (modeBlockTopics) await blockCollidingTopics();
  else if (modeApply) await applyRedirects();
  else await discover();
  process.exit(0);
})().catch((e) => { console.error('Fatal error:', e); process.exit(1); });
