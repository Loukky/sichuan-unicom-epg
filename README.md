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
OpenWrt 路由器（crontab）
  -> 抓取过去 7 天、今天、未来 3 天共 11 份官方 channelPram 原始 JSON
  -> 合并为 source/epg.json，直接覆盖上传到本仓库
  -> GitHub Actions（push 到 source/epg.json 或手动触发）
  -> 运行 build_epg_xmltv.py 读取 source/epg.json
  -> 自动提交 epg.xml 和 epg.xml.gz
  -> GitHub Pages 更新，订阅地址不变
```

GitHub Actions 只读取仓库里的 `source/epg.json`，**不访问四川联通接口**，也不需要 `curl`、Cookie、Token 或任何 Secret。路由器负责采集，仓库负责转换成节目单。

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
- `channels.json` 保留官方 `ChannelId` 到频道名称的映射，不包含播放地址；转换不依赖上游接口也能补齐频道名。
- 每次上传都是整文件覆盖 `source/epg.json`，由 GitHub 保存历史版本。

## 路由器上传脚本（OpenWrt / ImmortalWrt）

`upload_epg_json.sh` 负责抓取 11 份 JSON、合并并通过 GitHub Contents API 覆盖 `source/epg.json`。只需 BusyBox、`curl`、`jq`，不需要在路由器安装 Python 或 git。要求路由器能同时访问官方 EPG 接口（`101.207.176.6:80`）和 `api.github.com:443`，系统时间准确（建议启用 NTP）。

1. 安装依赖：

   ```sh
   opkg update
   opkg install curl jq ca-bundle
   ```

2. 放置脚本（也可以从电脑 `scp upload_epg_json.sh root@路由器IP:/opt/sichuan-epg/`）：

   ```sh
   mkdir -p /opt/sichuan-epg
   cd /opt/sichuan-epg
   curl -fsSLO https://raw.githubusercontent.com/Loukky/sichuan-unicom-epg/main/upload_epg_json.sh
   chmod +x upload_epg_json.sh
   ```

3. 在 GitHub 创建 fine-grained PAT：只授权 `Loukky/sichuan-unicom-epg` 仓库，权限 `Contents: Read and write`。在路由器保存为仅 root 可读的环境文件（令牌不要提交进仓库或发给别人）：

   ```sh
   cat > /etc/sichuan-epg.env <<'EOF'
   GITHUB_TOKEN=github_pat_替换成你的令牌
   GITHUB_REPO=Loukky/sichuan-unicom-epg
   GITHUB_BRANCH=main
   EOF
   chmod 600 /etc/sichuan-epg.env
   ```

4. 手动测试：

   ```sh
   . /etc/sichuan-epg.env
   /opt/sichuan-epg/upload_epg_json.sh
   ```

   首次或内容变化时输出 `source/epg.json updated`，内容完全相同输出 `source/epg.json unchanged`。任何一天抓取或 JSON 校验失败都会在访问 GitHub 前退出，不覆盖线上已发布的数据。上传成功后，到仓库 Actions 的 `Build EPG` 查看构建与提交结果。

5. 每天北京时间约 08:07 自动运行。编辑 `/etc/crontabs/root` 加一行（不要删其他行）：

   ```text
   7 8 * * * . /etc/sichuan-epg.env && PATH=/usr/bin:/bin:/usr/sbin:/sbin /bin/sh /opt/sichuan-epg/upload_epg_json.sh >> /tmp/sichuan-epg-upload.log 2>&1
   ```

   启用 cron：

   ```sh
   /etc/init.d/cron enable
   /etc/init.d/cron restart
   ```

日志在 `/tmp/sichuan-epg-upload.log`（重启后清空）。Token 过期、权限不足或网络失败时上传失败，旧 `source/epg.json` 和线上 EPG 保留。可选环境变量：`EPG_TMP` 临时目录（默认 `/tmp/sichuan-epg-source`）、`EPG_UPSTREAM` 上游前缀、`GITHUB_API` API 地址。

## 本地生成与测试

需要 Python 3，无第三方依赖；读取 `source/epg.json` 前请确认文件已更新：

```bash
python3 build_epg_xmltv.py
python3 -m unittest -v test_build_epg.py
```

脚本输出 `epg.xml` 和 `epg.xml.gz`，保持原有 XMLTV 格式、频道映射、北京时间处理和秒级时长换算，并在结束前重新解析 XML 自检。`test_build_epg.py` 用内置示例 JSON 在临时目录测试解析、频道名映射、起止时间、GZIP 一致性及异常源校验。

## 声明

非官方项目，与四川联通无关。节目单数据来自运营商公开可访问的接口，版权归原权利人所有；仅供个人学习与自用，接口可能随时变更或停止。
