#!/usr/bin/env node
/**
 * Việc 4 (12/08/2026) — Báo cáo nhóm nghi trùng. READ-ONLY, KHÔNG ghi gì.
 *
 * Quét toàn bộ Firestore `articles`, nhóm các bài cùng chủ đề, đề xuất canonical
 * cho từng nhóm (ưu tiên: static slug đang index > bài có traffic > bài cũ nhất).
 * Người quyết định xem báo cáo; KHÔNG tự gộp.
 *
 * Run:  node scripts/audit-duplicates.js [--json]
 * Output mặc định: bảng text. --json: ghi báo cáo ra audit-duplicates-report.json
 */
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

admin.initializeApp({ projectId: 'keolai-63ec1' });
const db = admin.firestore();

const STATIC_SLUGS = new Set(
  JSON.parse(fs.readFileSync(path.join(__dirname, '../static-article-slugs.json'), 'utf8'))
);

// ─── Nhóm chủ đề: regex trên slug — canonical ưu tiên theo thứ tự list ───
const CLUSTERS = [
  { name: 'Giá giống / mua giống', re: /bang-gia.*giong|gia.*giong|mua-giong|cay-giong/i, prefer: ['bang-gia-cay-giong-keo-lai-2025'] },
  { name: 'Giá gỗ', re: /gia-go|ban-go/i, prefer: ['gia-go-keo-lai-2025'] },
  { name: 'Chi phí 1ha', re: /chi-phi/i, prefer: ['chi-phi-trong-1-ha-keo-lai'] },
  { name: 'AH7 / so sánh giống', re: /ah7|so-sanh.*ah1.*ah7|ah1/i, prefer: ['keo-lai-ah7-dac-tinh-va-so-sanh', 'giong-keo-lai-ah1-dac-tinh'] },
  { name: 'Chống mối / sâu bệnh', re: /chong-moi|moi-|sau-benh|ri-sat|chet-heo|phong-tru/i, prefer: ['cach-chong-moi-cho-keo-lai'] },
  { name: 'Chọn đất / xử lý đất', re: /chon-dat|xu-ly-dat|lam-dat|bac-thang|doi-troc/i, prefer: ['cach-chon-dat-trong-keo-lai'] },
  { name: 'Mật độ trồng', re: /mat-do/i, prefer: ['mat-do-trong-keo-lai-toi-uu'] },
  { name: 'Bón phân', re: /bon-phan|phan-bon|npk|huu-co/i, prefer: ['bon-phan-cho-keo-lai'] },
  { name: 'Tỉa cành', re: /tia-canh|tia-thua/i, prefer: ['ky-thuat-tia-canh-tia-thua'] },
  { name: 'Tưới nước / vườn ươm', re: /tuoi|phun-suong|nho-giot|vuon-uom|uom-hom/i, prefer: ['he-thong-tuoi-nho-giot-vuon-uom', 'he-thong-phun-suong-vuon-uom', 'cach-uom-hom-keo-lai-tai-nha'] },
  { name: 'Xen canh / nông lâm', re: /xen-canh|ket-hop|chan-nuoi|nuoi-ong|nong-lam/i, prefer: ['trong-xen-canh-voi-keo-lai', 'trong-keo-lai-ket-hop-chan-nuoi', 'nuoi-ong-duoi-tan-keo-lai'] },
  { name: 'Vùng miền', re: /tay-nguyen|dong-nai|mien-trung|mien-bac|kinh-nghiem/i, prefer: ['trong-keo-lai-o-tay-nguyen', 'kinh-nghiem-trong-keo-lai-dong-nai'] },
  { name: 'FSC / chứng chỉ', re: /fsc|chung-chi/i, prefer: ['rung-trong-keo-lai-va-chung-chi-fsc'] },
  { name: 'Vay vốn / chính sách', re: /vay-von|chinh-sach|ho-tro/i, prefer: ['vay-von-trong-rung-keo-lai'] },
  { name: 'Thu hoạch / gỗ ứng dụng', re: /thu-hoach|khai-thac|go-keo-lai-dung/i, prefer: ['thoi-diem-thu-hoach-keo-lai', 'go-keo-lai-dung-lam-gi'] },
  { name: 'Mùa vụ / thời điểm', re: /mua-kho|mua-mua|thoi-diem|lich-trong|thang-6/i, prefer: ['ki-thuat-trong-keo-lai-mua-kho', 'thoi-diem-thu-hoach-keo-lai'] },
  { name: 'Phòng cháy / bão', re: /chay|chong-gio-bao|bao/i, prefer: ['phong-chay-chua-chay-rung-keo', 'keo-lai-chong-gio-bao'] },
];

function norm(s) {
  return (s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ');
}

async function main() {
  const args = process.argv.slice(2);
  const wantJson = args.includes('--json');

  const snap = await db.collection('articles').get();
  const docs = snap.docs.map(d => {
    const data = d.data();
    return {
      slug: d.id,
      title: data.title || '',
      publishedDate: data.publishedAt?.toDate?.()?.toISOString().slice(0, 10) || data.publishedDate || null,
      source: data.source || 'import',
      redirectTo: data.redirectTo || null,
      retired: data.retired || false,
      weeklyViews: data.weeklyViews ?? null,
      weeklyUsers: data.weeklyUsers ?? null,
      isStatic: STATIC_SLUGS.has(d.id),
    };
  });

  const live = docs.filter(d => !d.redirectTo && !d.retired);
  const groups = [];
  const assigned = new Set();

  for (const c of CLUSTERS) {
    const hits = live.filter(d => c.re.test(norm(d.slug).replace(/ /g, '-')));
    if (hits.length < 2) continue;
    hits.forEach(h => assigned.add(h.slug));

    // Đề xuất canonical: ưu tiên static → traffic cao → đăng sớm
    let canon = hits.find(h => h.isStatic) ||
      [...hits].sort((a, b) => (b.weeklyViews || 0) - (a.weeklyViews || 0))[0] ||
      hits[0];
    // Nhưng nếu cluster có `prefer` và slug đó có trong hits → dùng prefer
    const preferred = c.prefer.find(p => hits.some(h => h.slug === p));
    if (preferred) canon = hits.find(h => h.slug === preferred);

    groups.push({
      cluster: c.name,
      canonical: canon.slug,
      canonicalReason: canon.isStatic
        ? 'static slug (đang index)'
        : canon.weeklyViews > 0
          ? `traffic cao nhất (${canon.weeklyViews} views/tuần)`
          : 'đăng sớm nhất',
      members: hits
        .map(h => ({
          slug: h.slug,
          title: h.title.slice(0, 70),
          publishedDate: h.publishedDate,
          source: h.source,
          weeklyViews: h.weeklyViews,
          isStatic: h.isStatic,
          suggested: h.slug === canon.slug ? 'CANONICAL' : 'redirect → canonical',
        }))
        .sort((a, b) => (a.suggested === 'CANONICAL' ? -1 : 1)),
    });
  }

  // Các bài chưa rơi vào nhóm nào (độc lập) — chỉ liệt kê nếu trùng title gần nhau
  const unassigned = live.filter(d => !assigned.has(d.slug));

  const report = {
    generatedAt: new Date().toISOString(),
    totalArticles: docs.length,
    liveArticles: live.length,
    groups: groups.sort((a, b) => b.members.length - a.members.length),
    unassignedCount: unassigned.length,
  };

  if (wantJson) {
    const outPath = path.join(__dirname, 'audit-duplicates-report.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`Đã ghi: ${outPath}`);
    console.log(`Nhóm nghi trùng: ${groups.length} | Bài độc lập: ${unassigned.length} / ${live.length}`);
    for (const g of groups) {
      console.log(`\n▸ ${g.cluster} (${g.members.length} bài) — canonical đề xuất: ${g.canonical}`);
      for (const m of g.members) {
        console.log(`   ${m.suggested === 'CANONICAL' ? '★ KEEP' : '  →'} ${m.slug} [${m.publishedDate}] views=${m.weeklyViews ?? '-'} ${m.isStatic ? '(static)' : ''}`);
      }
    }
    process.exit(0);
  }

  // ── Text report ──
  console.log(`Tổng articles: ${docs.length} | Đang phục vụ: ${live.length} | Nhóm nghi trùng: ${groups.length}\n`);
  for (const g of groups) {
    console.log(`▸ ${g.cluster} — ${g.members.length} bài`);
    console.log(`  Canonical đề xuất: ${g.canonical} (${g.canonicalReason})`);
    for (const m of g.members) {
      const tag = m.suggested === 'CANONICAL' ? '★ KEEP ' : '  301→ ';
      console.log(`   ${tag}${m.slug}  [${m.publishedDate}] src=${m.source} views=${m.weeklyViews ?? '-'} ${m.isStatic ? 'static' : ''}`);
    }
    console.log('');
  }
  console.log(`Bài độc lập (ngoài nhóm): ${unassigned.length}`);
}

main().catch((e) => { console.error('Fatal error:', e); process.exit(1); });
