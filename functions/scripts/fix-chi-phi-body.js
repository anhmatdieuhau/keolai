#!/usr/bin/env node
/**
 * Vá THÂN BÀI chi-phi-trong-1-ha-keo-lai — khớp giá giâm hom AH1 (600đ/cây).
 *
 * Bối cảnh: PR #19 đã patch title/meta/CTA/FAQ với giá thật 600đ/cây (lẻ) / 550đ
 * (sỉ từ 1 vạn cây), nhưng thân bài (bản AI 07/08) vẫn tính giống theo cấy mô
 * 2.500–3.500đ/cây → 4,5–6 triệu/ha. Script này thay THÂN BÀI bằng bản đã sửa
 * (assets/chi-phi-trong-1-ha-keo-lai-body.html): giống 600đ × 1.700 cây ≈ 1 triệu,
 * recompute mọi tổng (vốn trực tiếp, đến khai thác, trọn chu kỳ, lãi ròng, ROI),
 * bỏ claim "cấy mô tốt hơn hom 20% / chết 15%→5%", vá kết luận cụt "...từ 89".
 *
 * GIỮ NGUYÊN title / meta / top-CTA / FAQ / bottom-CTA / JSON-LD của PR #19
 * (chỉ thay vùng thân bài giữa top-CTA và FAQ). KHÔNG đụng field khác ngoài html.
 *
 * An toàn: backup html cũ → article_backups_v4/{slug} trước khi ghi.
 * Chạy:    node scripts/fix-chi-phi-body.js [--force]
 * Ghi:     node scripts/fix-chi-phi-body.js --commit
 * Rollback:ROLLBACK=1 node scripts/fix-chi-phi-body.js --commit
 *
 * LƯU Ý (routing, deploy): URL public hiện bị static export cũ shadow
 * (keolai-next/out) — cần xóa MDX khỏi bản build + deploy hosting thì bài mới
 * thực sự hiển thị (xem mô tả PR).
 */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

admin.initializeApp({ projectId: 'keolai-63ec1' });
const db = admin.firestore();

const SLUG = 'chi-phi-trong-1-ha-keo-lai';
const BACKUP_COLLECTION = 'article_backups_v4';
const ASSET = path.join(__dirname, 'assets', `${SLUG}-body.html`);
const TITLE_PATCHED = 'Chi Phí Trồng 1 Ha Keo Lai 2026 — Đầu Tư & Lợi Nhuận (Kèm Bảng Giá Giống)';

const args = process.argv.slice(2);
const commit = args.includes('--commit');
const force = args.includes('--force');
const rollback = process.env.ROLLBACK === '1';

// ─── Chuỗi số học đã recompute (in ra để kiểm bằng mắt — KHÔNG bịa số) ───
const RECOMPUTE_CHAIN = [
  '1.700 cây × 600đ = 1.020.000đ → giống 1 ha ≈ 1 triệu (lẻ; sỉ 550đ từ 1 vạn — ghi chú)',
  '10,8 (làm đất) + 1,02 (giống) = 11,82 ≈ 11,8 triệu (đất + giống năm đầu)',
  '11,8 + 20 (phân bón + vật tư) = 31,8 ≈ 32 triệu (vốn đầu tư trực tiếp)',
  '11,8 + 20 + 34,5 (chăm sóc) = 66,3 ≈ 66 triệu (đến khi khai thác; ≈11 triệu/năm)',
  '11,8 + 20 + 34,5 + 50 (khai thác + vận chuyển) = 116,3 triệu (trọn gói chu kỳ)',
  '116,3 × 0,8 = 93,0 và × 0,75 = 87,2 → 87–93 triệu (hộ tự làm chăm sóc + khai thác)',
  '208 − 116,3 = 91,7 triệu (lãi ròng; ≈15,3 triệu/năm)',
  '208 − 93,0 = 115,0 triệu (lãi ròng hộ tự làm; ≈19,2 triệu/năm)',
  '91,7 / 116,3 = 78,8% ≈ 79% (ROI; 100 đồng → 179 đồng)',
  '91,7 − 18 (chi phí cơ hội đất 6 năm) = 73,7 triệu',
];

async function main() {
  if (!fs.existsSync(ASSET)) {
    console.error(`STOP: thiếu file body ${ASSET}`);
    process.exit(1);
  }

  if (rollback) {
    const backup = await db.collection(BACKUP_COLLECTION).doc(SLUG).get();
    if (!backup.exists) { console.error('Không có backup — không rollback được.'); process.exit(1); }
    const data = backup.data();
    if (commit) {
      await db.collection('articles').doc(SLUG).update({ html: data.html });
      await backup.ref.delete();
      console.log('ROLLED BACK: html cũ đã khôi phục từ article_backups_v4.');
    } else {
      console.log('[Kế hoạch] sẽ rollback html (cần --commit).');
    }
    process.exit(0);
  }

  // ── 1. Đọc bài hiện tại ──
  const snap = await db.collection('articles').doc(SLUG).get();
  if (!snap.exists) { console.error(`STOP: ${SLUG} không tồn tại.`); process.exit(1); }
  const data = snap.data();
  const oldHtml = data.html;

  // ── 2. Assert trạng thái đã patch PR #19 ──
  const errors = [];
  if (data.title !== TITLE_PATCHED) {
    errors.push(`Title khác PR #19: "${data.title}" — dừng, tránh ghi đè bản chưa patch.`);
  }
  const ctaCount = (oldHtml.match(/article-top-cta/g) || []).length;
  if (ctaCount !== 1) errors.push(`article-top-cta ×${ctaCount} (cần đúng 1).`);
  const faqCount = (oldHtml.match(/<section class="article-faq"/g) || []).length;
  if (faqCount !== 1) errors.push(`<section class="article-faq" ×${faqCount} (cần đúng 1).`);
  if (errors.length) {
    console.error('STOP — không ghi gì:');
    for (const e of errors) console.error('  - ' + e);
    process.exit(1);
  }

  // ── 3. Xác định vùng thân bài: [cuối div top-CTA … trước section FAQ] ──
  const ctaIdx = oldHtml.indexOf('article-top-cta');
  const regionStart = oldHtml.indexOf('</div>', ctaIdx) + '</div>'.length; // top-CTA không chứa div con (chỉ <p>)
  const regionEnd = oldHtml.indexOf('<section class="article-faq"', regionStart);
  if (regionStart < 0 || regionEnd < 0 || regionEnd <= regionStart) {
    console.error('STOP: không tìm được ranh giới vùng thân bài (top-CTA → FAQ).');
    process.exit(1);
  }
  const oldRegion = oldHtml.slice(regionStart, regionEnd);

  // Idempotency: đã vá rồi thì dừng (trừ --force)
  if (oldRegion.includes('<h2>Mở đầu</h2>') && !force) {
    console.error('Có vẻ thân bài ĐÃ vá (thấy <h2>Mở đầu</h2>). Dùng --force nếu muốn chạy lại, hoặc ROLLBACK=1.');
    process.exit(1);
  }

  const newBody = '\n' + fs.readFileSync(ASSET, 'utf8').trim() + '\n';
  const newHtml = oldHtml.slice(0, regionStart) + newBody + oldHtml.slice(regionEnd);

  // ── 4. Báo kế hoạch ──
  console.log(`Bài: ${SLUG}`);
  console.log(`  Title     : ${data.title}`);
  console.log(`  Anchors   : article-top-cta ×1 (idx ${ctaIdx}) · FAQ ×1 (idx ${regionEnd})`);
  console.log(`  Vùng thân bài cũ: ${oldRegion.length} ký tự (bản tĩnh) → ${newBody.length} ký tự (bản AI đã sửa)`);
  console.log(`  html      : ${oldHtml.length} → ${newHtml.length} ký tự (+${newHtml.length - oldHtml.length})`);
  console.log('\n  Chuỗi recompute (kiểm bằng mắt):');
  for (const line of RECOMPUTE_CHAIN) console.log(`    ✓ ${line}`);
  console.log('\n  KHÔNG đổi: title/meta/top-CTA/FAQ/bottom-CTA/JSON-LD (chỉ thay vùng thân bài).');

  if (!commit) {
    console.log('\nKHÔNG ghi (cần --commit). Chạy lại với --commit để áp dụng.');
    process.exit(0);
  }

  // ── 5. Backup + ghi ──
  await db.collection(BACKUP_COLLECTION).doc(SLUG).set({
    html: oldHtml,
    backedUpAt: admin.firestore.FieldValue.serverTimestamp(),
    note: 'fix-chi-phi-body pre-write (html trước khi vá thân bài)',
  });
  await db.collection('articles').doc(SLUG).update({ html: newHtml });
  console.log('\n✅ Đã ghi html + backup → article_backups_v4/chi-phi-trong-1-ha-keo-lai');
  console.log('   Deploy cần làm tiếp (xem mô tả PR): rebuild static export + firebase deploy --only hosting');
}

main().catch((e) => { console.error('❌', e); process.exit(1); });
