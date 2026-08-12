#!/usr/bin/env node
/**
 * Việc 3 (12/08/2026) — Vá conversion bài chi-phi-trong-1-ha-keo-lai.
 *
 * Mục tiêu: money query "1 ha keo được bao nhiêu tiền" đứng 2 clicks 5 tuần.
 * Vá METADATA + CTA + FAQ trên bài ĐANG CÓ — không viết bài mới, không bịa số.
 *
 * Cần 4 input THẬT từ chủ vườn (không có → dừng, in [[CHỜ GIÁ]]):
 *   GIÁ_AH1   — giá 1 cây giống AH1 (vd: "2.500đ/cây")
 *   GIÁ_SỈ    — giá sỉ theo mốc số lượng (vd: "2.000đ/cây khi mua từ 1.000 cây")
 *   ZALO      — số Zalo/SĐT nhận đặt hàng (vd: "0907282960")
 *   VÙNG_GIAO — khu vực giao hàng (vd: "Đồng Nai, Bình Dương, TP.HCM, Lâm Đồng…")
 *
 * Patch (chỉ sửa html hiện tại, giữ nguyên mọi field khác):
 *   1. Title → "Chi Phí Trồng 1 Ha Keo Lai 2026 — Đầu Tư & Lợi Nhuận (Kèm Bảng Giá Giống)"
 *   2. Meta description → trả lời thẳng query, kèm giá thật + CTA
 *   3. CTA đầu bài: Zalo + link trang bán hàng canonical (bang-gia-cay-giong-keo-lai-2025)
 *   4. FAQ 5 câu money query (HTML + FAQPage JSON-LD)
 *   Đồng bộ og:title/og:description/twitter + articleSchema headline/description.
 *
 * An toàn: backup html cũ → article_backups_v3/{slug} trước khi ghi.
 * Run:  node scripts/patch-chi-phi-article.js [--commit]
 * Rollback: ROLLBACK=1 node scripts/patch-chi-phi-article.js --commit
 */
const admin = require('firebase-admin');

admin.initializeApp({ projectId: 'keolai-63ec1' });
const db = admin.firestore();

const SLUG = 'chi-phi-trong-1-ha-keo-lai';
const SALES_URL = 'https://keolaigiamhom.vn/articles/bang-gia-cay-giong-keo-lai-2025/';
const BACKUP_COLLECTION = 'article_backups_v3';

// ─── INPUT THẬT TỪ CHỦ VƯỜN — ĐỂ TRỐNG = CHỜ GIÁ ───
const GIÁ_AH1 = process.env.GIA_AH1 || '';
const GIÁ_SỈ = process.env.GIA_SI || '';
const ZALO = process.env.ZALO || '';
const VÙNG_GIAO = process.env.VUNG_GIAO || '';

const args = process.argv.slice(2);
const commit = args.includes('--commit');
const rollback = process.env.ROLLBACK === '1';

const NEW_TITLE = 'Chi Phí Trồng 1 Ha Keo Lai 2026 — Đầu Tư & Lợi Nhuận (Kèm Bảng Giá Giống)';
const NEW_DESCRIPTION = `Trồng 1 ha keo lai hết bao nhiêu tiền? Bảng chi phí giống ${GIÁ_AH1 ? `(${GIÁ_AH1}/cây)` : ''}, phân bón, nhân công ${GIÁ_SỈ ? `· giá sỉ ${GIÁ_SỈ}` : ''}. Đặt cây giống AH1 — gọi Zalo ${ZALO || '...'}.`;

function faqHtml() {
  return `
<section class="article-faq" style="margin-top:56px">
<h2>Hỏi đáp nhanh về chi phí và lợi nhuận trồng keo</h2>
<h3>1 ha keo được bao nhiêu tiền?</h3>
<p>Tùy chu kỳ khai thác: rừng keo lai 5 năm bình quân thu khoảng 120–150 tấn gỗ/ha, 7 năm thu khoảng 200–250 tấn/ha — doanh thu phụ thuộc giá gỗ từng thời điểm và chất lượng giống. Đây là bài toán được tính chi tiết ngay trong bài viết này, kèm chi phí đầu tư ban đầu từng khoản.</p>
<h3>Trồng 1 ha keo lai tốn bao nhiêu chi phí ban đầu?</h3>
<p>Chi phí khép tán 2 năm đầu gồm: giống${GIÁ_AH1 ? ` (giá AH1 ${GIÁ_AH1})` : ''}, làm đất, bón lót, phân thúc, thuốc bảo vệ thực vật và nhân công — được phân tích đầy đủ trong bài dưới đây.</p>
<h3>Giống keo lai AH1 giá bao nhiêu một cây?</h3>
<p>Giá giống AH1 hiện tại là ${GIÁ_AH1 || '…'}${GIÁ_SỈ ? `; mua số lượng lớn được giá sỉ ${GIÁ_SỈ}.` : '.'} Liên hệ Zalo ${ZALO || '…'} để báo giá sỉ theo số lượng thực tế của vườn bạn.</p>
<h3>Mua giống keo lai AH1 ở đâu, giao những vùng nào?</h3>
<p>Vườn Ươm Cây Giống Ngọc Sơn (Trảng Bom, Đồng Nai) giao giống AH1 chất lượng cao tại ${VÙNG_GIAO || '…'}. Đặt hàng qua Zalo ${ZALO || '…'} hoặc xem bảng giá tại <a href="${SALES_URL}">trang bảng giá giống</a>.</p>
<h3>1 ha keo trồng bao lâu thì thu hoạch được?</h3>
<p>Keo lai thường thu hoạch ở năm thứ 5–7. Trồng đúng kỹ thuật, giống tốt có thể khai thác sớm hơn; xem chi tiết chu kỳ và kế hoạch chi phí trong bài.</p>
</section>`;
}

function faqSchema() {
  const faq = [
    ['1 ha keo được bao nhiêu tiền?',
      'Tùy chu kỳ khai thác: rừng keo lai 5 năm bình quân thu khoảng 120–150 tấn gỗ/ha, 7 năm thu khoảng 200–250 tấn/ha — doanh thu phụ thuộc giá gỗ từng thời điểm và chất lượng giống. Xem bảng tính chi tiết trong bài.'],
    ['Trồng 1 ha keo lai tốn bao nhiêu chi phí ban đầu?',
      `Chi phí khép tán 2 năm đầu gồm: giống${GIÁ_AH1 ? ` (giá AH1 ${GIÁ_AH1})` : ''}, làm đất, bón lót, phân thúc, thuốc bảo vệ thực vật và nhân công — được phân tích đầy đủ trong bài.`],
    ['Giống keo lai AH1 giá bao nhiêu một cây?',
      `Giá giống AH1 hiện tại là ${GIÁ_AH1 || '…'}${GIÁ_SỈ ? `; mua số lượng lớn được giá sỉ ${GIÁ_SỈ}.` : '.'} Liên hệ Zalo ${ZALO || '…'} để báo giá sỉ theo số lượng.`],
    ['Mua giống keo lai AH1 ở đâu, giao những vùng nào?',
      `Vườn Ươm Cây Giống Ngọc Sơn (Trảng Bom, Đồng Nai) giao giống AH1 tại ${VÙNG_GIAO || '…'}. Đặt hàng qua Zalo ${ZALO || '…'} hoặc xem bảng giá tại trang bảng giá giống.`],
    ['1 ha keo trồng bao lâu thì thu hoạch được?',
      'Keo lai thường thu hoạch ở năm thứ 5–7. Trồng đúng kỹ thuật, giống tốt có thể khai thác sớm hơn.'],
  ];
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map(([q, a]) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  });
}

async function main() {
  if (rollback) {
    const backup = await db.collection(BACKUP_COLLECTION).doc(SLUG).get();
    if (!backup.exists) { console.error('Không có backup — không rollback được.'); process.exit(1); }
    const data = backup.data();
    if (commit) {
      await db.collection('articles').doc(SLUG).update({ html: data.html });
      await backup.ref.delete();
      console.log('ROLLED BACK: html cũ đã khôi phục.');
    } else {
      console.log('[Kế hoạch] sẽ rollback html.');
    }
    process.exit(0);
  }

  // ── 1. Kiểm tra input thật ──
  const missing = [];
  if (!GIÁ_AH1) missing.push('GIÁ_AH1 (giá 1 cây giống)');
  if (!GIÁ_SỈ) missing.push('GIÁ_SỈ (giá sỉ theo số lượng)');
  if (!ZALO) missing.push('ZALO (số Zalo/SĐT)');
  if (!VÙNG_GIAO) missing.push('VÙNG_GIAO (khu vực giao hàng)');
  if (missing.length) {
    console.log('[[CHỜ GIÁ]]');
    console.log(`Thiếu ${missing.length} input thật — DỪNG, không ghi gì (KHÔNG bịa số):`);
    for (const m of missing) console.log(`  - ${m}`);
    console.log('\nCách cung cấp:');
    console.log('  GIA_AH1="2.500đ/cây" GIA_SI="2.000đ/cây từ 1.000 cây" ZALO="0907282960" VUNG_GIAO="Đồng Nai, Bình Dương, TP.HCM" node scripts/patch-chi-phi-article.js --commit');
    process.exit(1);
  }

  // ── 2. Đọc bài hiện tại ──
  const snap = await db.collection('articles').doc(SLUG).get();
  if (!snap.exists) { console.error(`STOP: ${SLUG} không tồn tại.`); process.exit(1); }
  const data = snap.data();
  const oldHtml = data.html;
  const oldTitle = data.title;

  // ── 3. Patch html ──
  let html = oldHtml;

  // 3.1 Title + mọi chỗ lặp lại title cũ (h1, og:title, twitter, schema headline)
  if (oldTitle) html = html.split(oldTitle).join(NEW_TITLE);

  // 3.2 Meta description + og/twitter + schema description
  if (data.description) html = html.split(data.description).join(NEW_DESCRIPTION);

  // 3.3 CTA đầu bài (sau <main>): Zalo + link bán hàng canonical
  const ctaTop = `
<div class="article-top-cta" style="background:var(--surface-high);border:1px solid var(--outline-variant);border-radius:8px;padding:16px 20px;margin-bottom:28px">
<p style="margin:0 0 8px"><strong>Đặt mua giống keo lai AH1</strong> — giá ${GIÁ_AH1}, sỉ ${GIÁ_SỈ}.</p>
<p style="margin:0">📲 <a href="https://zalo.me/${ZALO}">Nhắn Zalo: ${ZALO}</a> · Giao tại ${VÙNG_GIAO} · <a href="${SALES_URL}">Xem bảng giá chi tiết</a></p>
</div>
`;
  html = html.replace('<main class="article-body">', `<main class="article-body">${ctaTop}`);

  // 3.4 CTA cuối bài: cập nhật số điện thoại + thêm link bảng giá
  html = html.replace(/<a href="tel:[0-9]+" class="cta-btn">[^<]*<\/a>/, `<a href="tel:${ZALO}" class="cta-btn">Gọi ${ZALO.slice(0, 4)}.${ZALO.slice(4, 7)}.${ZALO.slice(7)}</a>`);
  html = html.replace('<span class="cta-phone">Hoặc nhắn tin Zalo cùng số</span>',
    `<span class="cta-phone">Hoặc nhắn Zalo <a href="https://zalo.me/${ZALO}" style="color:#fff">${ZALO}</a> · <a href="${SALES_URL}" style="color:#fff">Bảng giá giống</a> · Giao ${VÙNG_GIAO}</span>`);

  // 3.5 FAQ section + FAQPage schema (trước </main> và trước </head>)
  html = html.replace('</main>', `${faqHtml()}\n</main>`);
  html = html.replace('</head>', `<script type="application/ld+json">${faqSchema()}</script>\n</head>`);

  // ── 4. Báo kế hoạch / ghi ──
  const addedChars = html.length - oldHtml.length;
  console.log(`Bài: ${SLUG}`);
  console.log(`  Title cũ   : ${oldTitle}`);
  console.log(`  Title mới  : ${NEW_TITLE}`);
  console.log(`  Meta cũ    : ${(data.description || '').slice(0, 80)}`);
  console.log(`  Meta mới   : ${NEW_DESCRIPTION.slice(0, 110)}`);
  console.log(`  FAQ        : 5 câu (đã chèn HTML + FAQPage JSON-LD)`);
  console.log(`  CTA        : Zalo ${ZALO} + link bảng giá (đầu bài & cuối bài)`);
  console.log(`  Kích thước : ${oldHtml.length} → ${html.length} ký tự (+${addedChars})`);

  if (!commit) {
    console.log('\nKHÔNG ghi (cần --commit). Chạy lại với --commit để áp dụng.');
    process.exit(0);
  }

  await db.collection(BACKUP_COLLECTION).doc(SLUG).set({
    html: oldHtml,
    title: oldTitle,
    backedUpAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await db.collection('articles').doc(SLUG).update({ html, title: NEW_TITLE });
  console.log('\n✅ Đã ghi (html + title) + backup html cũ → article_backups_v3/chi-phi-trong-1-ha-keo-lai');
}

main().catch((e) => { console.error('❌', e); process.exit(1); });
