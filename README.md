# 四川联通 IPTV EPG

从四川联通机顶盒使用的 `channelPram` 接口生成的 XMLTV 节目单，供 rtp2httpd、Kodi、APTV、TiviMate 等支持 XMLTV 的播放器使用。

**本仓库只有节目单和原始 EPG JSON，不包含播放源、M3U、回看地址、账号或 Cookie。**

## 订阅地址（保持不变）

- gzip（推荐）：<https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz>
- 明文 XML：<https://loukky.github.io/sichuan-unicom-epg/epg.xml>

GitHub Pages 暂不可用时可使用 [raw 地址](https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/epg.xml.gz)。

## 配合 rtp2httpd 使用

节目单不单独配置进 rtp2httpd，而是写在你自己的 M3U 第一行，再把该 M3U 交给 rtp2httpd：

```m3u
#EXTM3U x-tvg-url="https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz"
```

XMLTV 的频道 `id` 使用官方 `ChannelId`，与现有四川 M3U 的 `tvg-id` 一致。XMLTV 只含频道名、节目名和起止时间（`+0800`）；当前为 67 个频道，只覆盖官方返回节目单的频道。

## 数据流程

```text
采集器
  -> 抓取过去 7 天、今天、未来 3 天共 11 份官方 channelPram 原始 JSON
  -> 合并后整文件覆盖 source/epg.json
  -> 抓取最新省级和 21 个地市频道清单，只保留 ChannelId 与名称
  -> 覆盖 source/channels.json
  -> 两个源文件放在同一次提交中
  -> GitHub Actions（push 到 source/epg.json 或手动触发）
  -> 运行 build_epg_xmltv.py 读取 source/epg.json 和 source/channels.json
  -> 自动提交 epg.xml 和 epg.xml.gz
  -> 同一工作流部署 GitHub Pages，订阅地址不变
```

GitHub Actions 只读取仓库里的 `source/epg.json` 和 `source/channels.json`，**不访问四川联通接口**，也不需要 `curl`、Cookie、Token 或任何 Secret。

`Build EPG` 只在 `main` 分支的 `source/epg.json`、`build_epg_xmltv.py` 或工作流文件本身变化时触发，也可手动触发；`source/channels.json` 单独变化不触发构建，仅修改 README 等文档或 Dependabot 更新分支也不会运行构建或 Pages 部署。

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

需要 Python 3，无第三方依赖；读取 `source/epg.json` 前请确认文件已更新：

```bash
python3 build_epg_xmltv.py
python3 -m unittest -v test_build_epg.py
```

脚本输出 `epg.xml` 和 `epg.xml.gz`，保持原有 XMLTV 格式、频道映射、北京时间处理和秒级时长换算，并在结束前重新解析 XML 自检。`test_build_epg.py` 用内置示例 JSON 在临时目录测试解析、频道名映射、起止时间、GZIP 一致性及异常源校验。

## 声明

非官方项目，与四川联通无关。节目单数据来自运营商公开可访问的接口，版权归原权利人所有；仅供个人学习与自用，接口可能随时变更或停止。
