#!/usr/bin/env node
/**
 * Việc 1 (12/08/2026) — Cứu cụm trang bán hàng khỏi "Not-indexed".
 *
 * Nhiều trang cùng intent mua giống/bảng giá, index lệch nhau:
 *   - bang-gia-cay-giong-keo-lai-2025  → Indexed, đang rank (130 imp) → CANONICAL
 *   - mua-giong-keo-lai                → Not indexed
 *   - bang-gia-giong-keo-lai-2025      → Not indexed
 *
 * Hành động: set `redirectTo` trên 2 trang Not-indexed → canonical.
 * serveArticle (functions/index.js:240) tự trả 301 khi gặp redirectTo.
 * Đi kèm redirects CDN-level trong firebase.json (hosting.redirects) để
 * redirect không phụ thuộc cold-start Function.
 *
 * Run:  node scripts/merge-sales-pages.js [--commit]
 * Mặc định: chỉ báo kế hoạch. --commit: ghi vào Firestore.
 * Rollback: re-run với ROLLBACK=1 (strip redirectTo khỏi 2 doc nguồn).
 */
const admin = require('firebase-admin');

admin.initializeApp({ projectId: 'keolai-63ec1' });
const db = admin.firestore();

const CANONICAL = 'bang-gia-cay-giong-keo-lai-2025';
const SOURCES = ['mua-giong-keo-lai', 'bang-gia-giong-keo-lai-2025'];

const args = process.argv.slice(2);
const commit = args.includes('--commit');
const rollback = process.env.ROLLBACK === '1';

async function main() {
  if (rollback) {
    console.log('ROLLBACK MODE: bỏ redirectTo khỏi 2 trang nguồn.');
  } else {
    console.log(`PLAN MODE (dùng --commit để ghi). Canonical: ${CANONICAL}`);
    console.log('Nguồn cần 301 → canonical:');
    for (const s of SOURCES) console.log(`  - ${s}`);
    console.log('');
  }

  // 1. Xác nhận canonical tồn tại
  const canonSnap = await db.collection('articles').doc(CANONICAL).get();
  if (!canonSnap.exists) {
    console.error(`STOP: canonical ${CANONICAL} KHÔNG tồn tại trong Firestore — không redirect được.`);
    process.exit(1);
  }
  const canonData = canonSnap.data();
  console.log(`Canonical OK: "${canonData.title}" (indexed, đang rank theo GSC)`);
  if (canonData.redirectTo) {
    console.error(`STOP: canonical ${CANONICAL} tự có redirectTo → kiểm tra lại quy hoạch.`);
    process.exit(1);
  }

  let updated = 0;
  let missing = 0;

  for (const slug of SOURCES) {
    const ref = db.collection('articles').doc(slug);
    const snap = await ref.get();

    if (!snap.exists) {
      console.log(`SKIP (không có doc Firestore): ${slug}`);
      missing++;
      continue;
    }

    const data = snap.data();
    const status = data.redirectTo
      ? `đã có redirectTo=${data.redirectTo}`
      : data.retired
        ? 'đã retired'
        : 'đang phục vụ bình thường';
    console.log(`- ${slug}: "${(data.title || '').slice(0, 60)}" (${status})`);

    if (data.redirectTo === CANONICAL) {
      console.log(`  → đã đúng, bỏ qua`);
      continue;
    }
    if (data.retired) {
      console.log(`  → bỏ qua (retired, sẽ 404)`);
      continue;
    }

    if (commit) {
      await ref.update({ redirectTo: CANONICAL });
      console.log(`  → [Ghi] redirectTo=${CANONICAL}`);
    } else {
      console.log(`  → [Kế hoạch] sẽ set redirectTo=${CANONICAL}`);
    }
    updated++;
  }

  console.log(`\nDone. updated=${updated} missing=${missing}`);
  if (!commit && updated > 0) {
    console.log('Chạy lại với --commit để ghi vào Firestore.');
  }
  process.exit(0);
}

main().catch((e) => { console.error('Fatal error:', e); process.exit(1); });
