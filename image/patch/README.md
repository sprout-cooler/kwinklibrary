# image/patch/ —— 二创补丁目录

补丁只对**锁定的 CWA tag** 生成，文件名带基线版本；`image/Dockerfile` 用 `patch -p1` 应用到
`/app/calibre-web-automated`，先 `--dry-run` 再真打，失败即中止构建。

| 文件 | 主题 | 改动文件 |
|---|---|---|
| `douban-v4.0.8.patch` | 豆瓣检索与封面 | `cps/helper.py`、`cps/metadata_provider/douban.py`、`cps/search_metadata.py`、`cps/static/js/get_meta.js`、`cps/templates/book_edit.html` |
| `ingest-no-backup-v4.0.8.patch` | 入库策略（删源文件 + 不留备份） | `scripts/ingest_processor.py`、`scripts/cwa_schema.sql` |

豆瓣补丁的逐文件改动、降级顺序与实测结论见 [`docs/豆瓣补丁设计.md`](../../docs/豆瓣补丁设计.md)。

## 约定

1. **一补丁一主题**：豆瓣那套改动是一个主题；入库策略是另一个主题。
   不混在同一个文件里，便于上游合并后单独摘除。
2. **只对锁定 tag 生成**：文件名带 `<CWA_REF>`，让「这个补丁是给哪一版写的」一眼可见。
3. **不静默跳过**：Dockerfile 里不允许 `patch ... || true`。补丁没打上却构建成功，
   在页面上只表现为「豆瓣还是 418」「源文件还是被先删」，排查成本极高。
4. 上游升版时先 `patch --dry-run` 看冲突；冲突要人工处理并更新文件名里的版本号。

## 重新生成补丁

在临时目录放一份 `a/`（原文件）与 `b/`（改后文件），保持与上游一致的相对路径，然后：

```bash
git diff --no-index a b > out.patch
# 路径前缀修正为 a/… b/…，并确保整份补丁是 LF（不能带 CR，否则容器内 patch 会失败）
```
