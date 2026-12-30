# 四川联通 IPTV EPG

从四川联通机顶盒使用的 `channelPram` 接口生成的 XMLTV 节目单和 M3U 播放列表，供 rtp2httpd、Kodi、APTV、TiviMate 等播放器使用。

**本仓库包含节目单、原始 EPG JSON 与生成的 M3U 播放列表，不包含账号或 Cookie。**

## 订阅地址（保持不变）

- gzip（推荐）：<https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz>
- 明文 XML：<https://loukky.github.io/sichuan-unicom-epg/epg.xml>
- M3U（带本仓库 EPG）：<https://loukky.github.io/sichuan-unicom-epg/sccu-iptv-epg.m3u>
- M3U（使用 gotonas EPG）：<https://loukky.github.io/sichuan-unicom-epg/sccu-iptv.m3u>

GitHub Pages 暂不可用时可使用以下 raw 地址：

- gzip（推荐）：<https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/epg.xml.gz>
- 明文 XML：<https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/epg.xml>
- M3U（带本仓库 EPG）：<https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/sccu-iptv-epg.m3u>
- M3U（使用 gotonas EPG）：<https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/sccu-iptv.m3u>

## 配合 rtp2httpd 使用

节目单不单独配置进 rtp2httpd，而是写在你自己的 M3U 第一行，再把该 M3U 交给 rtp2httpd：

```m3u
#EXTM3U x-tvg-url="https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz"
```

XMLTV 的频道 `id` 使用官方 `ChannelId`，与现有四川 M3U 的 `tvg-id` 一致。XMLTV 只含频道名、节目名和起止时间（`+0800`）；当前为 67 个频道，只覆盖官方返回节目单的频道。

## 数据流程

```text
Build EPG（GitHub Actions，手动或定时触发）
  -> 从上游获取数据
  -> 整理、校验并更新仓库
  -> 部署 GitHub Pages，订阅地址不变

Build IPTV（GitHub Actions，手动或每天定时触发）
  -> 从上游获取频道数据
  -> 整理、校验并生成 M3U 播放列表
  -> 更新仓库并部署 GitHub Pages
```

`Build EPG`（`.github/workflows/build-epg.yml`）按工作流中的定时计划运行，也可以在 Actions 页面手动运行。GitHub 的定时任务可能因平台负载延迟。任一接口请求、响应校验或 XMLTV 构建失败都会使工作流失败，不会改动或提交仓库里的正式数据。频道清单未变化而 EPG 有更新时仍会提交 EPG 更新，反之亦然；两者都有变化时合并在同一次提交中。

`Build IPTV`（`.github/workflows/build-iptv.yml`）每天北京时间 03:17 定时运行，也可以手动运行。采集和生成先在临时目录完成并校验，成功后更新 `sccu-iptv.m3u` 和 `sccu-iptv-epg.m3u` 并部署；失败时不改动仓库，内容没有变化时不创建提交。

两个工作流共用 `.github/workflows/deploy-pages.yml` 部署 Pages，且只在文件实际有变化并成功推送后才上传站点文件和部署；没有更新时直接跳过部署。

脚本只使用 Python 标准库和 Node.js 内置模块，工作流不需要安装第三方包。两个工作流共用 `epg-pages` 并发组，避免提交和 Pages 部署互相竞争。

## source/epg.json 格式

顶层是以 `YYYYMMDD` 日期为键的对象，值是当天接口返回的**完整原始 JSON**（不裁剪字段）：

```json
{
  "20261216": {
    "statu": 200,
    "comment": "成功",
    "retValues": [
      {
        "channelId": "34236c9b-890a-49a9-88ee-ea7b4c4207ae",
        "toDay": [
          {
            "StartDate": "20261216",
            "StartTime": "000000",
            "Duration": "240",
            "ProgramName": "对话"
          }
        ]
      }
    ]
  },
  "20261217": {
    "statu": 200,
    "comment": "成功",
    "retValues": []
  }
}
```

- 日期键覆盖过去 7 天、今天和未来 3 天，共 11 个。
- 节目时间为北京时间，`Duration` 单位为秒；转换脚本据此生成 `+0800` 的 XMLTV 起止时间。
- `source/channels.json` 保留官方 `ChannelId` 到频道名称的映射，不包含播放地址；转换不依赖上游接口也能补齐频道名。
- 采集器每次整文件覆盖 `source/epg.json` 和 `source/channels.json`，由 GitHub 保存历史版本。

## 本地生成与测试

需要 Python 3，无第三方依赖。`build_epg_xmltv.py` 不带参数时读取仓库的 `source/` 并写入仓库根目录；传入目录参数时读取 `<目录>/source/`，只向该目录写入 `epg.xml` 和 `epg.xml.gz`：

```bash
python3 build_epg_xmltv.py
python3 -m unittest -v test_build_epg.py
```

脚本输出 `epg.xml` 和 `epg.xml.gz`，保持原有 XMLTV 格式、频道映射、北京时间处理和秒级时长换算，并在结束前重新解析 XML 自检。`test_build_epg.py` 用内置示例 JSON 在临时目录测试解析、频道名映射、起止时间、GZIP 一致性及异常源校验。

如需在本地试跑采集：

```bash
python3 epg-sync.py --output-dir /tmp/epg-stage
python3 build_epg_xmltv.py /tmp/epg-stage
```

采集和构建结果只写入 `/tmp/epg-stage`，不会直接改动仓库文件。

## 声明

非官方项目，与四川联通无关。节目单数据来自运营商公开可访问的接口，版权归原权利人所有；仅供个人学习与自用，接口可能随时变更或停止。
