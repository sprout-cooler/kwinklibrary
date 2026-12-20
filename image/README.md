# image/ —— 自建镜像构建输入

只放**构建输入**，`releases/` 才是最终产物落点。

| 文件 | 作用 |
|---|---|
| `Dockerfile` | 基线 `crocodilestick/calibre-web-automated:v4.0.8` → 打补丁 → 换品牌串 → 注入版本 |
| `branding` | 覆盖 `/etc/s6-overlay/s6-rc.d/init-adduser/branding`，去掉 LinuxServer.io 品牌（合规要求） |
| `patch/douban-v4.0.8.patch` | 豆瓣主题补丁（5 个文件，见 `docs/豆瓣补丁设计.md`） |
| `patch/ingest-no-backup-v4.0.8.patch` | 入库策略补丁（`auto_backup_imports` 默认 0；确认入库后才删源文件） |

## 构建

```bash
# 构建与推送分离：先 --load，再 docker push，最后 imagetools create 合成多架构
docker buildx build --builder desktop-linux --network host \
  --platform linux/amd64 \
  --build-arg APP_VERSION=<版本> --build-arg CWA_REF=v4.0.8 \
  -f image/Dockerfile -t kwink/kwinklibrary:<版本> --load image
```

`--network host` 是必需的：构建期要 `apt-get install patch`，默认 buildkit 网络的 DNS 在部分环境会失败（实测踩过）。

## 构建期门禁（失败即中止，不允许静默跳过）

- 每个补丁先 `patch -p1 --dry-run` 再真打；
- 打完 `python3 -m py_compile` 校验 `helper.py` / `douban.py` / `search_metadata.py` / `ingest_processor.py`；
- `grep` 断言补丁标记存在、`auto_backup_imports SMALLINT DEFAULT 0` 已生效；
- 断言启动脚本与横幅里不再出现 `www.linuxserver.io` / 上游品牌句。

## 双架构

声明双架构就必须 amd64 + arm64 都推全，任一架构失败整次失败。
当前状态：**仅本地构建验证了 `linux/amd64`**；`arm64` 与 Docker Hub 推送**尚未执行**（凭据未就位）。
