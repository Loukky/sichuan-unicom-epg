#!/bin/sh
# OpenWrt router: fetch 11 days of channelPram JSON, merge by date, then overwrite source/epg.json on GitHub.
set -eu

API="${GITHUB_API:-https://api.github.com}"
REPO="${GITHUB_REPO:-Loukky/sichuan-unicom-epg}"
BRANCH="${GITHUB_BRANCH:-main}"
UPSTREAM="${EPG_UPSTREAM:-http://101.207.176.6/SCIPTV/channel_pram/1}"
APK="${EPG_APK:-4524}"
WORK="${EPG_TMP:-/tmp/sichuan-epg-source}"
SOURCE_PATH="source/epg.json"

die() { echo "ERROR: $*" >&2; exit 1; }
for cmd in curl jq base64 sha1sum; do command -v "$cmd" >/dev/null 2>&1 || die "missing $cmd"; done
[ -n "${GITHUB_TOKEN:-}" ] || die "GITHUB_TOKEN is not set"

auth_header="Authorization: Bearer $GITHUB_TOKEN"
user_agent="User-Agent: sichuan-unicom-epg-router-uploader"

# 1. Fetch all 11 days and validate every response before touching GitHub.
mkdir -p "$WORK"
rm -f "$WORK"/*.json "$WORK"/*.b64
: > "$WORK/dates.txt"
now=$(date -u +%s)
for offset in -7 -6 -5 -4 -3 -2 -1 0 1 2 3; do
    epoch=$((now + 28800 + offset * 86400))
    date=$(date -u -d "@$epoch" +%Y%m%d)
    file="$WORK/$date.json"
    curl -fsS --connect-timeout 10 --max-time 25 --retry 2 --retry-delay 2 \
        -A 'sichuan-epg-router/1.0' -o "$file" \
        "$UPSTREAM/$date/channelPram.json?apkCode=$APK" || die "fetch failed: $date"
    jq -e '.statu == 200 and (.retValues | type == "array")' "$file" >/dev/null ||
        die "invalid upstream JSON: $date"
    printf '%s\n' "$date" >> "$WORK/dates.txt"
done

# 2. Merge the full raw responses as {"YYYYMMDD": {...}, ...} into source/epg.json.
{
    printf '{'
    first=1
    while IFS= read -r date; do
        [ "$first" -eq 1 ] || printf ','
        printf '"%s":' "$date"
        cat "$WORK/$date.json"
        first=0
    done < "$WORK/dates.txt"
    printf '}\n'
} > "$WORK/epg.json"
jq -e 'type == "object" and length == 11' "$WORK/epg.json" >/dev/null || die "invalid merged JSON"

# 3. Read the existing file sha so GitHub overwrites source/epg.json in place.
meta="$WORK/meta.json"
if ! code=$(curl -sS --max-time 60 -H "$auth_header" -H "$user_agent" -H 'Accept: application/vnd.github+json' \
    -o "$meta" -w '%{http_code}' "$API/repos/$REPO/contents/$SOURCE_PATH?ref=$BRANCH"); then
    die "GitHub metadata request failed"
fi
[ "$code" = 200 ] || die "GitHub metadata HTTP $code: $(head -c 300 "$meta" 2>/dev/null || true)"
old_sha=$(jq -r '.sha // empty' "$meta")
[ -n "$old_sha" ] || die "cannot read sha of $SOURCE_PATH"

size=$(wc -c < "$WORK/epg.json" | tr -d ' \r\n')
local_sha=$({ printf 'blob %s\0' "$size"; cat "$WORK/epg.json"; } | sha1sum | cut -d' ' -f1)
if [ "$old_sha" = "$local_sha" ]; then
    echo "$SOURCE_PATH unchanged"
    exit 0
fi

# 4. Stream base64 into the request body (no giant shell argument) and overwrite.
base64 < "$WORK/epg.json" | tr -d '\r\n' > "$WORK/epg.b64"
{
    printf '{"message":"Update EPG source %s","content":"' "$(date -u +%Y-%m-%d)"
    cat "$WORK/epg.b64"
    printf '","branch":"%s","sha":"%s"}' "$BRANCH" "$old_sha"
} > "$WORK/put.json"
response="$WORK/response.json"
if ! code=$(curl -sS --max-time 180 -X PUT -H "$auth_header" -H "$user_agent" \
    -H 'Accept: application/vnd.github+json' -H 'Content-Type: application/json' \
    --data-binary @"$WORK/put.json" -o "$response" -w '%{http_code}' \
    "$API/repos/$REPO/contents/$SOURCE_PATH"); then
    die "GitHub upload failed"
fi
case "$code" in
    200|201) echo "$SOURCE_PATH updated" ;;
    *) die "GitHub upload HTTP $code: $(head -c 300 "$response" 2>/dev/null || true)" ;;
esac
