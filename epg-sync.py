#!/usr/bin/env python3
"""Collect Sichuan Unicom EPG through the router proxy into a temporary directory.

Only the Python standard library is used. Cloudflare Access credentials come from
environment variables and are never written to disk or printed.
"""
import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

PROXY_BASE = "https://[REDACTED_UPSTREAM]/"
BASE_URL = (
    PROXY_BASE + "SCIPTV/channel_pram/1/"
    "{date}/channelPram.json"
)
CHANNELS_URL = PROXY_BASE + "SCIPTV/channel/1/channel.json"
AREA_CHANNELS_URL = PROXY_BASE + "SCIPTV/channel_area/1/{code}/channel.json"
REQUEST_TIMEOUT = 60
MAX_ATTEMPTS = 3
ACCESS_HEADERS = (
    ("CF_ACCESS_CLIENT_ID", "CF-Access-Client-Id"),
    ("CF_ACCESS_CLIENT_SECRET", "CF-Access-Client-Secret"),
)

BEIJING = timezone(timedelta(hours=8))

AREAS = (
    ("610000", "成都"),
    ("643000", "自贡"),
    ("617000", "攀枝花"),
    ("646000", "泸州"),
    ("618000", "德阳"),
    ("621000", "绵阳"),
    ("628000", "广元"),
    ("629000", "遂宁"),
    ("641000", "内江"),
    ("614000", "乐山"),
    ("637000", "南充"),
    ("620010", "眉山"),
    ("644000", "宜宾"),
    ("638500", "广安"),
    ("635000", "达州"),
    ("625000", "雅安"),
    ("636600", "巴中"),
    ("641300", "资阳"),
    ("624000", "阿坝"),
    ("626000", "甘孜"),
    ("615000", "凉山"),
)


def access_headers():
    headers = {}

    for env_name, header_name in ACCESS_HEADERS:
        value = os.environ.get(env_name, "").strip()

        if not value:
            raise RuntimeError("缺少环境变量: " + env_name)

        if any(ch in value for ch in "\r\n\0"):
            raise RuntimeError("环境变量包含非法字符: " + env_name)

        headers[header_name] = value

    return headers


def safe_error(error):
    message = str(error)

    for env_name, _ in ACCESS_HEADERS:
        secret = os.environ.get(env_name, "").strip()
        if secret:
            message = message.replace(secret, "[REDACTED]")

    return message


def http_request(url, method="GET", data=None, headers=None):
    req = urllib.request.Request(
        url,
        data=data,
        headers=headers or {},
        method=method
    )
    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as response:
        return response.read()


def fetch_json(url, label):
    last_error = None

    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            data = http_request(url, headers=access_headers())
            result = json.loads(data)

            if not isinstance(result, (dict, list)):
                raise ValueError("JSON 格式不正确")

            print("获取成功:", label, len(data), "bytes")
            return result

        except Exception as e:
            last_error = e
            print(
                "获取失败:",
                label,
                "第 " + str(attempt) + "/" + str(MAX_ATTEMPTS) + " 次:",
                safe_error(e)
            )
            if attempt < MAX_ATTEMPTS:
                delay = 3 * attempt
                print("等待", delay, "秒后重试")
                time.sleep(delay)

    raise RuntimeError(
        "无法获取数据: " + label + ": " + safe_error(last_error)
    )


def require_ok(result, label):
    if (
        not isinstance(result, dict)
        or result.get("statu") != 200
        or not isinstance(result.get("retValues"), list)
    ):
        raise ValueError("频道清单响应异常: " + label)

    return result["retValues"]


def merge_channels(names, channels, label):
    if not isinstance(channels, list) or not channels:
        raise ValueError("频道清单为空: " + label)

    for item in channels:
        cid = item.get("ChannelId") if isinstance(item, dict) else None
        name = item.get("Name") if isinstance(item, dict) else None

        if (
            not isinstance(cid, str)
            or not cid
            or not isinstance(name, str)
            or not name
        ):
            raise ValueError("频道字段缺失: " + label)

        if cid in names and names[cid] != name:
            raise ValueError("频道名称冲突: " + label + " " + cid)

        names[cid] = name


def fetch_channels():
    names = {}

    # 省级和地市的 channel.json 都已合并 4K.json + hd.json，格式与单类型文件相同。
    label = "channels/channel.json"
    groups = require_ok(fetch_json(CHANNELS_URL, label), label)
    all_groups = [
        group
        for group in groups
        if isinstance(group, dict) and group.get("ClassName") == "全部"
    ]

    if not all_groups:
        raise ValueError("频道清单缺少全部频道分组: " + label)

    for all_group in all_groups:
        merge_channels(names, all_group.get("ChannelList"), label)

    for code, area_name in AREAS:
        label = "channels/area/" + area_name
        url = AREA_CHANNELS_URL.format(code=code)

        groups = require_ok(fetch_json(url, label), label)
        group = groups[0] if groups else None

        if (
            not isinstance(group, dict)
            or group.get("ClassId") != code
        ):
            raise ValueError("地市频道分组异常: " + label)

        merge_channels(
            names,
            group.get("ChannelList"),
            label
        )

    if not names:
        raise RuntimeError("频道清单为空")

    return dict(sorted(names.items()))


def save_atomic(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    temp.write_bytes(content)
    temp.replace(path)


def collect_channels():
    names = fetch_channels()

    content = (
        json.dumps(
            names,
            ensure_ascii=False,
            indent=2,
            sort_keys=True
        ) + "\n"
    ).encode("utf-8")

    print("频道清单整理成功")
    print("频道数量:", len(names))
    print("数据大小:", len(content), "bytes")

    return content


def require_epg(result, label):
    if (
        not isinstance(result, dict)
        or result.get("statu") != 200
        or not isinstance(result.get("retValues"), list)
    ):
        raise ValueError("EPG 响应异常: " + label)

    return result


def fetch_day(day):
    return require_epg(fetch_json(BASE_URL.format(date=day), day), day)


def collect_epg(today):
    days = [
        (today + timedelta(days=i)).strftime("%Y%m%d")
        for i in range(-7, 4)
    ]

    print("采集范围:", days[0], "至", days[-1])

    result = {}

    for day in days:
        result[day] = fetch_day(day)

    content = json.dumps(
        result,
        ensure_ascii=False,
        separators=(",", ":")
    ).encode("utf-8")

    print("EPG JSON 整理成功")
    print("数据大小:", len(content), "bytes")

    return content


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="采集四川联通 EPG 和频道清单到临时目录"
    )
    parser.add_argument(
        "--output-dir",
        required=True,
        help="采集成功后写入该临时目录的 source/ 下，不直接修改仓库文件"
    )
    args = parser.parse_args(argv)

    access_headers()

    now = datetime.now(BEIJING)
    print("北京时间:", now.strftime("%Y-%m-%d %H:%M:%S"))
    print("代理入口:", PROXY_BASE)

    channel_content = collect_channels()
    epg_content = collect_epg(now.date())

    stage = Path(args.output_dir)
    save_atomic(stage / "source" / "channels.json", channel_content)
    save_atomic(stage / "source" / "epg.json", epg_content)

    print("临时目录写入成功:", stage)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print("任务失败:", safe_error(e))
        sys.exit(1)
