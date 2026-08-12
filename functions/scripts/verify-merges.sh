#!/bin/bash
# Verify merges 12/08/2026 — kiểm tra 301 redirect + canonical 200 + sitemap.
# Chạy TRƯỚC và SAU khi deploy. Exit code != 0 = có lỗi cần xem.
set -u

BASE="https://keolaigiamhom.vn"
FAIL=0
PASS=0

pass() { PASS=$((PASS+1)); echo "  ✅ $1"; }
fail() { FAIL=$((FAIL+1)); echo "  ❌ $1"; }

# ─── 1. 301 redirects (CDN hosting.redirects — cần deploy firebase.json) ───
echo "== 1. 301 redirects =="
for pair in \
  "mua-giong-keo-lai|bang-gia-cay-giong-keo-lai-2025" \
  "bang-gia-giong-keo-lai-2025|bang-gia-cay-giong-keo-lai-2025" \
  "so-sanh-keo-lai-ah1-ah7|keo-lai-ah7-dac-tinh-va-so-sanh" \
  "cach-xu-ly-dat-truoc-khi-trong-keo|kinh-nghiem-xu-ly-dat-truoc-khi-trong-keo-giam-hom" \
; do
  from="${pair%%|*}"; to="${pair##*|}"
  # Lưu ý: dùng -k bỏ qua chứng chỉ nếu test local; production có chứng chỉ hợp lệ
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/articles/$from/")
  redir=$(curl -s -o /dev/null -w '%{redirect_url}' --max-time 15 "$BASE/articles/$from/")
  if [ "$code" = "301" ] && echo "$redir" | grep -q "/articles/$to/"; then
    pass "$from → 301 → $to"
  else
    fail "$from → $code (redirect: $redir) — mong đợi 301 → $to"
  fi
done

# ─── 2. Canonical pages return 200 ───
echo ""
echo "== 2. Canonical pages =="
for slug in \
  "bang-gia-cay-giong-keo-lai-2025" \
  "keo-lai-ah7-dac-tinh-va-so-sanh" \
  "cach-chong-moi-cho-keo-lai" \
  "cach-chon-dat-trong-keo-lai" \
  "chi-phi-trong-1-ha-keo-lai" \
; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/articles/$slug/")
  if [ "$code" = "200" ]; then
    pass "$slug → 200"
  else
    fail "$slug → $code (mong đợi 200)"
  fi
done

# ─── 3. Sitemap: không chứa URL đã redirect ───
echo ""
echo "== 3. Sitemap (không chứa URL đã 301) =="
SITEMAP_URL="$BASE/sitemap.xml"
REDIRECTED_SLUGS="mua-giong-keo-lai bang-gia-giong-keo-lai-2025 so-sanh-keo-lai-ah1-ah7 cach-xu-ly-dat-truoc-khi-trong-keo"
TMP=$(mktemp)
curl -s --max-time 20 "$SITEMAP_URL" -o "$TMP"
if [ ! -s "$TMP" ]; then
  fail "Không tải được sitemap ($SITEMAP_URL)"
else
  for slug in $REDIRECTED_SLUGS; do
    if grep -q "/articles/$slug/" "$TMP"; then
      fail "Sitemap vẫn chứa URL đã redirect: $slug"
    else
      pass "Sitemap sạch: không có $slug"
    fi
  done
  # Mỗi URL chỉ xuất hiện 1 lần (không trùng)
  DUPS=$(grep -o '<loc>[^<]*</loc>' "$TMP" | sort | uniq -d | head -5)
  if [ -n "$DUPS" ]; then
    fail "Sitemap có URL trùng: $DUPS"
  else
    pass "Sitemap: không có URL trùng"
  fi
fi
rm -f "$TMP"

# ─── 4. Đếm URL trong sitemap (bản đồ "đang phục vụ" thật — serveSitemap
#      đã loại redirectTo/retired; listArticles bị giới hạn 6 bài nên không dùng) ───
echo ""
echo "== 4. Số URL đang phục vụ (sitemap) — trước merge: 78 (sau merge dự kiến 74) =="
LOCS=$(grep -o '<loc>[^<]*</loc>' "$TMP" 2>/dev/null | wc -l | tr -d ' ')
# $TMP là sitemap đã tải ở mục 3 — nếu mục 3 lỗi, tải lại
if [ -z "$LOCS" ] || [ "$LOCS" -eq 0 ]; then
  curl -s --max-time 20 "$SITEMAP_URL" -o "$TMP"
  LOCS=$(grep -o '<loc>[^<]*</loc>' "$TMP" 2>/dev/null | wc -l | tr -d ' ')
fi
if [ -n "$LOCS" ] && [ "$LOCS" -gt 0 ]; then
  echo "  Số URL trong sitemap: $LOCS (yêu cầu: SAU khi deploy phải GIẢM xuống 74 (redirect 2 bài bán hàng + so-sanh-keo-lai-ah1-ah7 + cach-xu-ly-dat))"
  pass "sitemap trả $LOCS URL"
else
  fail "Không đọc được sitemap để đếm URL"
fi

echo ""
echo "──────────────"
echo "PASS: $PASS | FAIL: $FAIL"
[ "$FAIL" -eq 0 ] && echo "✅ TẤT CẢ OK" || echo "❌ CÓ $FAIL LỖI — kiểm tra lại trước khi request indexing"
exit "$FAIL"
