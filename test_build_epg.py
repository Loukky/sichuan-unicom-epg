#!/usr/bin/env python3
"""Small stdlib test: example source JSON -> XMLTV and GZIP."""
import contextlib
import gzip
import importlib.util
import io
import json
import shutil
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CCTV2 = '34236c9b-890a-49a9-88ee-ea7b4c4207ae'
CCTV1 = 'b496f2e4-6a1a-4089-9c99-6fe7c3a9d320'


def sample_source():
    return {
        '20261222': {
            'statu': 200,
            'comment': '成功',
            'retValues': [
                {
                    'channelId': CCTV2,
                    'toDay': [
                        {'StartDate': '20261222', 'StartTime': '000000', 'Duration': '240', 'ProgramName': '对话', 'ProgramCode': 'A'},
                        {'StartDate': '20261222', 'StartTime': '000400', 'Duration': '2700', 'ProgramName': '第一时间', 'ProgramCode': 'B'},
                    ],
                },
                {
                    'channelId': CCTV1,
                    'toDay': [
                        {'StartDate': '20261222', 'StartTime': '010000', 'Duration': '60', 'ProgramName': '晚间新闻'},
                    ],
                },
            ],
        },
        '20261223': {
            'statu': 200,
            'comment': '成功',
            'retValues': [
                {
                    'channelId': CCTV2,
                    'toDay': [
                        {'StartDate': '20261223', 'StartTime': '060000', 'Duration': '120', 'ProgramName': '朝闻天下'},
                    ],
                },
            ],
        },
    }


class BuildEpgTest(unittest.TestCase):
    def setUp(self):
        self.work = ROOT / '.test-work'
        if self.work.exists():
            shutil.rmtree(self.work)
        (self.work / 'source').mkdir(parents=True)
        shutil.copyfile(ROOT / 'source' / 'channels.json', self.work / 'source' / 'channels.json')
        spec = importlib.util.spec_from_file_location('builder_under_test', ROOT / 'build_epg_xmltv.py')
        self.builder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.builder)
        self.builder.ROOT = self.work
        self.builder.SOURCE = self.work / 'source' / 'epg.json'

    def tearDown(self):
        shutil.rmtree(self.work, ignore_errors=True)

    def run_build(self, source):
        self.builder.SOURCE.write_text(json.dumps(source, ensure_ascii=False), encoding='utf-8')
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.builder.main()
        return out.getvalue(), self.work / 'epg.xml', self.work / 'epg.xml.gz'

    def test_example_builds_xml_and_gzip(self):
        output, xml_path, gz_path = self.run_build(sample_source())
        self.assertIn('source ok 2', output)
        xml = xml_path.read_bytes()
        self.assertEqual(gzip.decompress(gz_path.read_bytes()), xml)

        root = ET.fromstring(xml)
        self.assertEqual(root.tag, 'tv')
        self.assertEqual([c.get('id') for c in root.findall('channel')], sorted([CCTV1, CCTV2]))
        names = {c.get('id'): c.findtext('display-name') for c in root.findall('channel')}
        self.assertEqual(names[CCTV1], 'CCTV-1高清')
        self.assertEqual(names[CCTV2], 'CCTV-2高清')

        programmes = root.findall('programme')
        self.assertEqual(len(programmes), 4)
        first = programmes[0]
        self.assertEqual(first.get('channel'), CCTV2)
        self.assertEqual(first.get('start'), '20261222000000 +0800')
        self.assertEqual(first.get('stop'), '20261222000400 +0800')
        self.assertEqual(first.findtext('title'), '对话')
        self.assertEqual(programmes[1].get('start'), '20261222000400 +0800')
        self.assertEqual(programmes[1].get('stop'), '20261222004900 +0800')
        self.assertEqual(programmes[2].get('channel'), CCTV1)
        self.assertEqual(programmes[2].get('start'), '20261222010000 +0800')
        self.assertEqual(programmes[3].get('start'), '20261223060000 +0800')

    def test_invalid_day_is_rejected_without_output(self):
        source = sample_source()
        source['20261223'] = {'statu': 500, 'retValues': []}
        with self.assertRaisesRegex(RuntimeError, '20261223: unexpected response'):
            self.run_build(source)
        self.assertFalse((self.work / 'epg.xml').exists())
        self.assertFalse((self.work / 'epg.xml.gz').exists())


if __name__ == '__main__':
    unittest.main()
