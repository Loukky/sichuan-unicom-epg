#!/usr/bin/env node
// 抓取四川 21 个地市（含 3 个自治州）的本地频道，合并为 JSON 与 M3U。
// 仓库版：上游地址从 UPSTREAM_HOST 读取，所有输出只写入 --output-dir 指定的暂存目录。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const LOGO_BASE = 'http://101.207.176.6';

function parseOutputDir(argv) {
  const i = argv.indexOf('--output-dir');
  if (i < 0 || !argv[i + 1]) {
    throw new Error('缺少参数: --output-dir');
  }
  return resolve(argv[i + 1]);
}

function loadUpstreamBase() {
  const value = (process.env.UPSTREAM_HOST || '').trim();
  if (!value) throw new Error('缺少环境变量: UPSTREAM_HOST');
  if (/[\s\0]/.test(value)) throw new Error('环境变量包含非法字符: UPSTREAM_HOST');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('环境变量格式错误: UPSTREAM_HOST');
  }
  if (!/^https?:$/.test(url.protocol) || url.search || url.hash) {
    throw new Error('环境变量格式错误: UPSTREAM_HOST');
  }
  return value.replace(/\/+$/, '');
}

const BASE = loadUpstreamBase();
const OUTPUT = parseOutputDir(process.argv.slice(2));
const RAW = join(OUTPUT, 'raw');

function redact(message) {
  const host = new URL(BASE).host;
  return String(message).split(BASE).join('[UPSTREAM_HOST]').split(host).join('[UPSTREAM_HOST]');
}

// ClassId 多数是地市邮编；眉山、广安、巴中的实际接口值不是主城区邮编。
const AREAS = [
  ['成都', '610000'],
  ['自贡', '643000'],
  ['攀枝花', '617000'],
  ['泸州', '646000'],
  ['德阳', '618000'],
  ['绵阳', '621000'],
  ['广元', '628000'],
  ['遂宁', '629000'],
  ['内江', '641000'],
  ['乐山', '614000'],
  ['南充', '637000'],
  ['眉山', '620010'],
  ['宜宾', '644000'],
  ['广安', '638500'],
  ['达州', '635000'],
  ['雅安', '625000'],
  ['巴中', '636600'],
  ['资阳', '641300'],
  ['阿坝', '624000'],
  ['甘孜', '626000'],
  ['凉山', '615000'],
];

async function fetchJson(url, file) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const data = JSON.parse(text);
      if (data.statu !== 200 || !Array.isArray(data.retValues)) {
        throw new Error('响应 statu/retValues 异常');
      }
      if (file) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, text);
      }
      return data;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise(r => setTimeout(r, 500 * attempt));
    }
  }
  throw new Error(`请求失败 ${redact(url)}: ${redact(lastErr?.message)}`);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const fetchedAt = new Date().toISOString();
const cityResults = await mapLimit(AREAS, 8, async ([name, code]) => {
  const url = `${BASE}/SCIPTV/channel_area/1/${code}/channel.json`;
  const data = await fetchJson(url, join(RAW, 'channel_area', code, 'channel.json'));
  const group = data.retValues[0];
  assert.ok(group, `${name}(${code}): retValues 为空`);
  assert.equal(group.ClassId, code, `${name} ClassId 不匹配`);
  assert.ok(Array.isArray(group.ChannelList) && group.ChannelList.length > 0, `${name}(${code}) 没有频道`);
  for (const c of group.ChannelList) {
    assert.ok(c.LiveUrl && c.ChannelId && c.Name, `${name} 频道字段缺失: ${JSON.stringify(c)}`);
  }
  assert.equal(new Set(group.ChannelList.map(c => c.ChannelId)).size, group.ChannelList.length, `${name} 存在重复 ChannelId`);
  return { name, code, group };
});

// channel.json 已同时包含 4K 与 HD，无需再合并 4K.json / hd.json。
const cityGroups = cityResults.map(({ name, group }) => ({ ...group, ClassName: name }));

const localChannels = cityGroups.flatMap(g =>
  g.ChannelList.map(c => ({ ...c, City: g.ClassName })),
);
assert.equal(new Set(localChannels.map(c => c.ChannelId)).size, localChannels.length, '地市频道存在重复 ChannelId');

// 省级通用频道：channel.json 已同时返回 4K 与 HD。
const provinceUrl = `${BASE}/SCIPTV/channel/1/channel.json`;
const provinceData = await fetchJson(provinceUrl, join(RAW, 'channel', 'channel.json'));
const allGroup = provinceData.retValues.find(g => g.ClassName === '全部');
assert.ok(allGroup, '省级频道缺少“全部”分组');
const provinceChannels = allGroup.ChannelList;
assert.ok(Array.isArray(provinceChannels) && provinceChannels.length > 0, '省级频道列表为空');
for (const c of provinceChannels) {
  assert.ok(c.LiveUrl && c.ChannelId && c.Name, `省级频道字段缺失: ${JSON.stringify(c)}`);
}
assert.equal(new Set(provinceChannels.map(c => c.ChannelId)).size, provinceChannels.length, '省级频道存在重复 ChannelId');
const provinceIds = new Set(provinceChannels.map(c => c.ChannelId));
for (const c of localChannels) {
  assert.ok(!provinceIds.has(c.ChannelId), `地市频道与省级频道 ChannelId 冲突: ${c.Name}`);
}

const mergedAll = {
  comment: '成功',
  statu: 200,
  retValues: [
    {
      ShowStyle: 0,
      ClassName: '省级频道',
      CustomTag: '',
      ClassId: 'province',
      ClassSort: 0,
      PlatformType: 'SCIPTV',
      ChannelList: provinceChannels,
      ClassType: 1,
    },
    ...cityGroups,
  ],
  meta: {
    sources: [
      'SCIPTV/channel/1/channel.json',
      'SCIPTV/channel_area/1/{areaCode}/channel.json',
    ],
    fetchedAt,
    province: provinceChannels.length,
    cities: AREAS.length,
    cityChannels: localChannels.length,
    total: provinceChannels.length + localChannels.length,
    note: '省级通用频道与 21 个地市频道均来自 channel.json，包含 4K 与 HD，按 ChannelId 去重',
  },
};
await writeFile(join(OUTPUT, '四川全部频道合并.json'), JSON.stringify(mergedAll, null, 2) + '\n');

// 生成两份当前 sccu-iptv 列表：普通版用 gotonas EPG、靠 tvg-name 匹配，不写 tvg-id；EPG 版用四川联通 EPG 和官方 ChannelId 作为 tvg-id。
const PLACEHOLDER = '${(b)yyyyMMddHHmmss}-${(e)yyyyMMddHHmmss}';
const EPG_URL = 'https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz';
const GOTONAS_EPG_URL = 'https://epg.gotonas.com/t.xml.gz';
const catchupUrlOf = raw => {
  if (!raw) return '';
  assert.ok(raw.includes('/PLTV/'), `liveTimeShiftUrl 不包含 PLTV: ${raw}`);
  return `${raw.replace(':80/', '/').replace('/PLTV/', '/TVOD/')}?playseek=${PLACEHOLDER}`;
};

const allRawChannels = [...provinceChannels, ...localChannels];

const variantRankOf = c => {
  if (/50P/i.test(c.Name) || c.charaType === 2) return 0;
  if (/25P/i.test(c.Name) || c.charaType === 1) return 1;
  return 0;
};
const DIGITAL_RE = /^(金鹰|卡酷|北京纪实科教|CHC|欢笑剧场|多彩文体|精彩影视|老故事|动漫秀场|中学生|乐游|书画|金色学堂|法治天地|财富天下|快乐垂钓)/;
const placementOf = (name, city) => {
  if (/^(CCTV|CGTN|CETV)/.test(name)) return ['央视', '央视'];
  if (city) return ['四川本地', '四川本地'];
  if (/^(SCTV|峨眉电影)/.test(name)) return ['四川本地', '卫视'];
  if (DIGITAL_RE.test(name)) return ['数字电视', '数字电视'];
  return ['卫视', '卫视'];
};

const logical = new Map();
for (const c of allRawChannels) {
  const key = `${c.Caption || c.Name}|${c.Number}`;
  if (!logical.has(key)) logical.set(key, []);
  logical.get(key).push(c);
}

const CITY_ORDER = [
  '省级频道', '成都', '自贡', '攀枝花', '泸州', '德阳', '绵阳', '广元', '遂宁', '内江', '乐山',
  '南充', '眉山', '宜宾', '广安', '达州', '雅安', '巴中', '资阳', '阿坝', '甘孜', '凉山',
];
const entries = [];
for (const bucket of logical.values()) {
  bucket.sort((a, b) => variantRankOf(a) - variantRankOf(b));
  const first = bucket[0];
  const name = first.Caption || first.Name;
  const [group, section] = placementOf(name, first.City);
  const urls = [...new Set(bucket.map(c => {
    const m = String(c.multicastUrl || '').match(/^rtp:\/\/(?:@)?([\d.]+:\d+)$/);
    assert.ok(m, `${name} 缺少可用 multicastUrl: ${c.multicastUrl}`);
    const u = `rtp://${m[1]}`;
    if (bucket.length === 1) return u;
    return `${u}$${variantRankOf(c) === 0 ? '50P' : '25P'}`;
  }))];
  const base = name.replace(/\s*(?:4K|高清|超高清)$/i, '').trim();
  let family = base;
  if (section === '央视') {
    family = /^CETV/i.test(name) ? 'CETV' : /^CGTN/i.test(name) ? 'CGTN' : 'CCTV';
  } else if (section === '数字电视') {
    family = /^金鹰/.test(name) ? '金鹰' : /^CHC/i.test(name) ? 'CHC' : base;
  }
  const numbers = bucket.map(c => Number(c.Number)).filter(Number.isFinite);
  const order = numbers.length ? Math.min(...numbers) : 1e9;
  const city = first.City || '';
  let cityRank = CITY_ORDER.indexOf(city);
  if (cityRank < 0) cityRank = CITY_ORDER.length;
  let cityOrder = order;
  if (city === '成都') {
    const m = name.match(/CDTV-?(\d+)/i);
    if (m) cityOrder = Number(m[1]);
  }
  const timeShiftUrl = catchupUrlOf(bucket.map(c => c.liveTimeShiftUrl).find(Boolean));
  entries.push({
    name, group, section, bucket, urls, first, base, family, order, cityRank, cityOrder, timeShiftUrl,
    variantRank: /4K/i.test(name) ? 1 : 0,
    idx: entries.length,
  });
}

const GROUP_ORDER = ['央视', '卫视', '四川本地', '数字电视'];
const sectionRank = s => {
  const i = GROUP_ORDER.indexOf(s);
  return i < 0 ? GROUP_ORDER.length : i;
};
const cctvFamilyRank = f => (f === 'CCTV' ? 0 : f === 'CGTN' ? 1 : f === 'CETV' ? 2 : 3);
const familyMinOrder = new Map();
const familyKey = e => `${sectionRank(e.section)}|${e.family}`;
for (const e of entries) {
  const key = familyKey(e);
  const prev = familyMinOrder.get(key);
  if (prev === undefined || e.order < prev) familyMinOrder.set(key, e.order);
}
// 顺序沿用现有列表：央视 → 卫视（SCTV 地方台紧跟四川卫视，但分组仍为“四川本地”）→ 四川本地 → 数字电视。
entries.sort((a, b) =>
  sectionRank(a.section) - sectionRank(b.section)
  || (a.section === '央视'
    ? cctvFamilyRank(a.family) - cctvFamilyRank(b.family)
      || a.order - b.order
      || a.variantRank - b.variantRank
      || a.idx - b.idx
    : a.section === '四川本地'
      ? a.cityRank - b.cityRank
        || a.cityOrder - b.cityOrder
        || a.idx - b.idx
      : familyMinOrder.get(familyKey(a)) - familyMinOrder.get(familyKey(b))
        || a.order - b.order
        || a.variantRank - b.variantRank
        || a.idx - b.idx),
);

const esc = s => String(s ?? '').replaceAll('"', "'").replaceAll('\r', ' ').replaceAll('\n', ' ');
const logoSrc = c => {
  if (!c.ChannelLogo) return '';
  if (/^https?:\/\//.test(c.ChannelLogo)) return c.ChannelLogo;
  return `${LOGO_BASE}${c.ChannelLogo.startsWith('/') ? '' : '/'}${c.ChannelLogo}`;
};
function buildM3u(epgUrl, includeTvgId) {
  const lines = [`#EXTM3U x-tvg-url="${epgUrl}"`];
  let catchupCount = 0;
  for (const e of entries) {
    const attrs = [`tvg-name="${esc(e.name)}"`];
    if (includeTvgId) attrs.push(`tvg-id="${esc(e.first.ChannelId)}"`);
    const logo = logoSrc(e.first);
    if (logo) attrs.push(`tvg-logo="${esc(logo)}"`);
    if (e.timeShiftUrl) {
      attrs.push('catchup="default"', `catchup-source="${esc(e.timeShiftUrl)}"`);
      catchupCount++;
    }
    attrs.push(`group-title="${esc(e.group)}"`);
    lines.push(`#EXTINF:-1 ${attrs.join(' ')},${esc(e.name)}`, ...e.urls);
  }
  assert.equal(entries.length, logical.size, '合并后频道数量异常');
  assert.ok(entries.every(e => e.first.ChannelId && e.urls.length && e.urls.every(u => u.startsWith('rtp://'))), '频道缺少 ChannelId 或 rtp 线路');
  assert.ok(!lines.some(l => l.includes('{utc:') || l.includes('tvg-chno=')), '仍包含旧占位符或旧字段');
  assert.ok(includeTvgId || !lines.some(l => l.startsWith('#EXTINF') && l.includes(' tvg-id="')), '普通版不应写 tvg-id');
  return { text: lines.join('\n') + '\n', catchupCount };
}

const outputs = [
  {
    file: 'sccu-iptv.m3u',
    ...buildM3u(GOTONAS_EPG_URL, false),
  },
  {
    file: 'sccu-iptv-epg.m3u',
    ...buildM3u(EPG_URL, true),
  },
];
const upstreamHost = new URL(BASE).host;
if (upstreamHost !== new URL(LOGO_BASE).host) {
  for (const o of outputs) {
    assert.ok(!o.text.includes(upstreamHost), `${o.file} 不应包含上游代理地址`);
  }
}
await mkdir(OUTPUT, { recursive: true });
await Promise.all(outputs.map(o => writeFile(join(OUTPUT, o.file), o.text, 'utf8')));

console.log(`地市 ${cityGroups.length} 个，本地频道 ${localChannels.length} 个：`);
for (const g of cityGroups) {
  console.log(`  ${g.ClassName.padEnd(3, '　')} ${g.ClassId}  ${String(g.ChannelList.length).padStart(2)}  ${g.ChannelList.map(c => c.Name).join(' / ')}`);
}
console.log(`省级频道 ${provinceChannels.length} 个（channel.json，含可回看 ${provinceChannels.filter(c => c.LockUrl).length} 个）`);
console.log(`全部合并 ${allRawChannels.length} 个（地市可回看 ${localChannels.filter(c => c.LockUrl).length} 个）`);
console.log(`M3U: ${entries.length} 个频道，${entries.reduce((n, e) => n + e.urls.length, 0)} 条线路，${outputs[0].catchupCount} 条回看`);
for (const o of outputs) console.log(join(OUTPUT, o.file));
