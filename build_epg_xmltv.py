#!/usr/bin/env python3
"""Fetch Sichuan Unicom's channelPram JSON and emit XMLTV for rtp2httpd/Kodi/APTV."""
import gzip
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = 'http://101.207.176.6/SCIPTV/channel_pram/1/{date}/channelPram.json?apkCode=4524'
TZ = timezone(timedelta(hours=8))


def fetch_json(date):
    req = urllib.request.Request(BASE.format(date=date), headers={'User-Agent': 'iptv-epg-builder/1.0'})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.load(r)


def main():
    days = int(sys.argv[1]) if len(sys.argv) > 1 else 7
    ahead = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    today = datetime.now(TZ).date()
    dates = [(today + timedelta(days=i)).strftime('%Y%m%d') for i in range(-days, ahead + 1)]

    names = json.loads((ROOT / 'channels.json').read_text(encoding='utf-8'))

    programmes = []
    seen = set()
    channels_seen = set()
    stats = {}
    for date in dates:
        data = fetch_json(date)
        if data.get('statu') != 200 or not isinstance(data.get('retValues'), list):
            raise RuntimeError(f'{date}: unexpected response')
        day_count = 0
        for item in data['retValues']:
            cid = item.get('channelId')
            if not cid:
                continue
            for p in item.get('toDay') or []:
                try:
                    start = datetime.strptime(p['StartDate'] + p['StartTime'], '%Y%m%d%H%M%S').replace(tzinfo=TZ)
                    stop = start + timedelta(seconds=int(p['Duration']))
                except (KeyError, ValueError):
                    continue
                title = p.get('ProgramName') or ''
                key = (cid, start, stop, title)
                if key in seen:
                    continue
                seen.add(key)
                channels_seen.add(cid)
                programmes.append((cid, start, stop, title, p.get('ProgramCode', '')))
                day_count += 1
        stats[date] = day_count

    programmes.sort(key=lambda x: (x[1], x[0]))
    tv = ET.Element('tv', {'generator-info-name': 'Sichuan Unicom official channelPram -> XMLTV'})
    for cid in sorted(channels_seen):
        ch = ET.SubElement(tv, 'channel', {'id': cid})
        ET.SubElement(ch, 'display-name').text = names.get(cid, cid)
    for cid, start, stop, title, _ in programmes:
        pe = ET.SubElement(tv, 'programme', {
            'start': start.strftime('%Y%m%d%H%M%S %z'),
            'stop': stop.strftime('%Y%m%d%H%M%S %z'),
            'channel': cid,
        })
        ET.SubElement(pe, 'title').text = title
    ET.indent(tv, space='  ')
    xml = b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n' + ET.tostring(tv, encoding='utf-8') + b'\n'
    (ROOT / 'epg.xml').write_bytes(xml)
    (ROOT / 'epg.xml.gz').write_bytes(gzip.compress(xml, compresslevel=9, mtime=0))
    print('dates', dates[0], '..', dates[-1], 'requested', len(dates))
    print('fetch ok', len(stats), 'programmes', len(programmes), 'channels', len(channels_seen), 'xml_bytes', len(xml), 'gz_bytes', (ROOT / 'epg.xml.gz').stat().st_size)
    print('per_date', stats)
    # Re-parse as a check.
    root = ET.parse(ROOT / 'epg.xml').getroot()
    assert root.tag == 'tv' and len(root.findall('channel')) == len(channels_seen)
    assert len(root.findall('programme')) == len(programmes)
    times = root.findall('programme')
    print('sample', times[0].attrib, times[0].findtext('title'))


if __name__ == '__main__':
    main()
