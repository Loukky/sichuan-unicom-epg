# 四川联通 IPTV EPG

从四川联通机顶盒使用的官方 `channelPram` 接口生成的 XMLTV 节目单，供 rtp2httpd、Kodi、APTV、TiviMate 等支持 XMLTV 的播放器使用。

**本仓库只有节目单，不包含播放源、M3U、回看地址、账号或 Cookie。**

## 订阅地址

- gzip（推荐）：<https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz>
- 明文 XML：<https://loukky.github.io/sichuan-unicom-epg/epg.xml>

GitHub Pages 暂不可用时可使用 [raw 地址](https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/epg.xml.gz)。

## 配合 rtp2httpd 使用

节目单不单独配置进 rtp2httpd，而是写在你自己的 M3U 第一行，再把该 M3U 交给 rtp2httpd：

```m3u
#EXTM3U x-tvg-url="https://loukky.github.io/sichuan-unicom-epg/epg.xml.gz"
```

XMLTV 的频道 `id` 使用的是官方 `ChannelId`，与现有四川 M3U 的 `tvg-id` 一致。

## 内容与更新

- 当前为 67 个频道；只覆盖官方接口实际返回节目单的频道，不是四川全部频道。
- 每次运行抓取过去 7 天、今天和未来 3 天；时间是北京时间（`+0800`）。
- 官方接口没有节目简介，因此 XMLTV 只包含频道名、节目名、开始与结束时间。
- 仓库里的节目单是生成时的快照。该接口只接受国内运营商网络访问，GitHub 托管 runner 实测连接超时，因此需要在本机运行脚本更新，而不是由 GitHub Actions 抓取。
- 上游接口或网络环境变化可能导致更新失败；失败时不要覆盖/推送旧的快照。

在本机重新生成（Python 3，无第三方依赖）：

```bash
python build_epg_xmltv.py 7 3
```

生成成功并确认 `epg.xml`、`epg.xml.gz` 有新时间段的节目后，提交并推送：

```bash
git add epg.xml epg.xml.gz
git commit -m "Update EPG"
git push
```

推送后 GitHub Pages 会自动重新发布，订阅地址不变。需要每天自动更新时，可用 Windows 任务计划程序定时执行生成和推送。

`channels.json` 保存官方 `ChannelId` 到频道名称的映射，不包含任何播放地址。

## 声明

非官方项目，与四川联通无关。节目单数据来自运营商公开可访问的接口，版权归原权利人所有；仅供个人学习与自用，接口可能随时变更或停止。
