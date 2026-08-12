#!/usr/bin/env node
/**
 * Khôi phục 14 bài static bị auto-scheduler GHÉ ĐÈ (28/07→11/08/2026, VN).
 *
 * Phát hiện 12/08: scheduler ghi đè doc(staticSlug) bằng doc(slug).set() —
 * KHÔNG có URL trùng, chỉ đổi nội dung trên cùng URL. Google vẫn index URL
 * cũ (nội dung static), nên "giữ bản đang index" = khôi phục nội dung MDX
 * từ git HEAD.
 *
 * An toàn:
 *   - Trước khi ghi: backup html AI hiện tại vào collection `article_backups`
 *     (ROLLBACK=1 khôi phục được).
 *   - Chỉ UPDATE các field nội dung (title, description, html, source,
 *     publishedAt, publishedDate) — KHÔNG đụng weeklyViews/stats/redirectTo.
 *   - Html tái tạo bằng ĐÚNG buildArticlePage của production (extract từ
 *     functions/index.js, không drift) — y hệt importStaticMdxToFirestore.js.
 *
 * Run:  node scripts/restore-overwritten-articles.js [--commit]
 * Mặc định: báo kế hoạch. --commit: backup + ghi.
 * Rollback: ROLLBACK=1 node scripts/restore-overwritten-articles.js --commit
 *   (phục hồi html AI từ article_backups — cần commit để ghi)
 */
const admin = require('firebase-admin');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

admin.initializeApp({ projectId: 'keolai-63ec1' });
const db = admin.firestore();

const INDEX_PATH = path.join(__dirname, '../index.js');
// MDX bị xóa khỏi working tree sau đợt import 05/08 — chỉ còn ở git HEAD.
// Script tự extract từ git nếu thư mục không tồn tại (không đụng repo).
const REPO_ROOT = path.resolve(__dirname, '../../');
const MDX_DIR = path.join(os.tmpdir(), 'keolai-mdx-restore', 'keolai-next', 'content');
const SITE_URL = 'https://keolaigiamhom.vn';
const BACKUP_COLLECTION = 'article_backups';

/** Đảm bảo MDX static có trên đĩa — extract từ git HEAD nếu thiếu. */
function ensureMdxDir() {
  if (!fs.existsSync(path.join(MDX_DIR, 'cach-chong-moi-cho-keo-lai.mdx'))) {
    fs.rmSync(path.join(os.tmpdir(), 'keolai-mdx-restore'), { recursive: true, force: true });
    fs.mkdirSync(MDX_DIR, { recursive: true });
    const out = execSync('git archive HEAD keolai-next/content | tar -x -C ' + path.join(os.tmpdir(), 'keolai-mdx-restore'), {
      cwd: REPO_ROOT,
    });
    console.log('Đã extract MDX từ git HEAD →', MDX_DIR);
  }
}

const STATIC_SLUGS = new Set(
  JSON.parse(fs.readFileSync(path.join(__dirname, '../static-article-slugs.json'), 'utf8'))
);

const args = process.argv.slice(2);
const commit = args.includes('--commit');
const rollback = process.env.ROLLBACK === '1';

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`Không tìm thấy function ${name}`);
  const end = source.indexOf('\n}\n', start);
  if (end === -1) throw new Error(`Không tìm thấy kết thúc function ${name}`);
  return source.slice(start, end + 3);
}

function parseFrontmatter(raw) {
  const fm = {};
  for (const line of raw.split('\n')) {
    const m = line.match(/^([a-zA-Z]+):\s*(?:"([^"]*)"|(.*))$/);
    if (m) fm[m[1]] = (m[2] !== undefined ? m[2] : (m[3] || '')).trim();
  }
  return fm;
}

function mdxToHtml(md) {
  return md
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .split('\n\n')
    .map((block) => {
      block = block.trim();
      if (!block) return '';
      if (block.startsWith('<h')) return block;
      const lines = block.split('\n');
      if (lines.every((l) => /^[-*] /.test(l.trim()))) {
        return `<ul>${lines.map((l) => `<li>${l.trim().replace(/^[-*] /, '')}</li>`).join('')}</ul>`;
      }
      return `<p>${block.replace(/\n/g, ' ')}</p>`;
    })
    .join('\n');
}

function parseStats(str) {
  if (!str) return [];
  return str.split('|').map((pair) => {
    const [value, label] = pair.split(':').map((s) => s.trim());
    return { value: value || '', label: label || '' };
  });
}

async function doRollback() {
  console.log('ROLLBACK MODE: phục hồi html AI từ article_backups...');
  const backups = await db.collection(BACKUP_COLLECTION).get();
  let restored = 0;
  for (const b of backups.docs) {
    const data = b.data();
    const ref = db.collection('articles').doc(b.id);
    if (!(await ref.get()).exists) { console.log(`SKIP (bài không tồn tại): ${b.id}`); continue; }
    if (commit) {
      await ref.update({
        title: data.title, description: data.description, html: data.html,
        source: 'auto-scheduler', publishedAt: data.publishedAt, publishedDate: data.publishedDate,
      });
      await b.ref.delete();
      restored++;
      console.log(`RESTORED AI: ${b.id}`);
    } else {
      console.log(`[Kế hoạch] sẽ restore: ${b.id}`);
      restored++;
    }
  }
  console.log(commit ? `\nĐã phục hồi ${restored} bài từ backup.` : `\nKế hoạch: ${restored} bài — chạy lại với --commit.`);
}

async function main() {
  if (rollback) { await doRollback(); process.exit(0); }

  ensureMdxDir();

  const source = fs.readFileSync(INDEX_PATH, 'utf8');
  const buildArticlePage = new Function('SITE_URL', `${extractFunction(source, 'buildArticlePage')}; return buildArticlePage;`)(SITE_URL);

  const snap = await db.collection('articles').get();
  const docs = snap.docs.map((d) => ({ slug: d.id, ...d.data() }));

  // Chỉ nhắm static slug đang bị auto-scheduler chiếm (không đụng retired/redirectTo)
  const overwritten = docs.filter(
    (d) => STATIC_SLUGS.has(d.slug) && d.source === 'auto-scheduler' && !d.retired && !d.redirectTo
  );

  if (!overwritten.length) { console.log('Không có static slug nào bị auto-scheduler chiếm.'); return; }
  console.log(`Tìm thấy ${overwritten.length} bài static bị ghi đè:\n`);

  const plan = [];
  for (const d of overwritten) {
    const mdxPath = path.join(MDX_DIR, `${d.slug}.mdx`);
    if (!fs.existsSync(mdxPath)) {
      console.error(`  ⚠️ THIẾU MDX: ${d.slug} — bỏ qua, không tự tạo nội dung.`);
      continue;
    }
    const raw = fs.readFileSync(mdxPath, 'utf8');
    const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n/);
    if (!fmMatch) { console.error(`  ⚠️ THIẾU frontmatter: ${d.slug}`); continue; }
    const fm = parseFrontmatter(fmMatch[1]);
    const contentHtml = mdxToHtml(raw.slice(fmMatch[0].length));
    const date = fm.date || '2026-03-29';
    const html = buildArticlePage({
      title: fm.title || d.slug,
      description: fm.description || '',
      keywords: fm.keywords || '',
      slug: d.slug,
      label: fm.label || 'Kỹ thuật',
      breadcrumb: fm.breadcrumb || (fm.title || d.slug).split('—')[0].trim(),
      date,
      content: contentHtml,
      stats: parseStats(fm.stats),
      image: fm.image || '',
    });

    const pubStr = d.publishedAt?.toDate?.()?.toISOString().slice(0, 10) || '?';
    const htmlDiff = html === d.html ? 'GIỐNG' : `khác ${Math.abs(html.length - d.html.length)} ký tự`;
    plan.push({ slug: d.slug, doc: d, fm, html, date });

    console.log(`▸ ${d.slug}`);
    console.log(`   AI hiện tại : "${(d.title || '').slice(0, 70)}" [${pubStr}] ${d.html?.length || 0} ký tự`);
    console.log(`   MDX restore : "${(fm.title || '').slice(0, 70)}" [${date}] ${html.length} ký tự → ${htmlDiff}`);
  }

  if (!plan.length) { console.log('Không có bài nào khôi phục được.'); return; }
  console.log(`\n${plan.length} bài sẵn sàng khôi phục — ${commit ? 'sẽ ghi' : 'KHÔNG ghi (cần --commit)'}.`);

  if (commit) {
    for (const p of plan) {
      const ref = db.collection('articles').doc(p.slug);
      // 1. Backup html AI hiện tại (đường rollback)
      await db.collection(BACKUP_COLLECTION).doc(p.slug).set({
        title: p.doc.title, description: p.doc.description, html: p.doc.html,
        publishedAt: p.doc.publishedAt, publishedDate: p.doc.publishedDate,
        source: p.doc.source, backedUpAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      // 2. Khôi phục nội dung static — update, KHÔNG set (giữ weeklyViews/stats)
      await ref.update({
        title: p.fm.title || p.slug,
        description: p.fm.description || '',
        html: p.html,
        source: 'mdx-import',
        publishedAt: admin.firestore.Timestamp.fromDate(new Date(p.date)),
        publishedDate: p.date,
      });
      console.log(`✅ ${p.slug} — đã khôi phục static + backup AI → article_backups/${p.slug}`);
    }
  }
}

main().catch((e) => { console.error('❌', e); process.exit(1); });
