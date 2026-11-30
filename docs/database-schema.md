> Historical design/progression document. Some schemas and components below have been retired. See [current Assets architecture](asset-items.md) and the migrations for the implemented contracts.

# Fabula 数据库结构设计

> 2026-10-15 更新：后续产品链路已确定为 **Asset → Fragment → Plot**。A/B 的组合素材、顺序采访和同一白板 Folder 网格见 [当前实现说明](capture-and-folders.md)。本文旧 P4 memories 方案为历史设计，不直接作为下一阶段迁移依据。

状态：与[技术架构](technical-architecture.md)配套的逻辑及字段设计。P0–P3 本地迁移已执行；后续章节为目标结构，尚未执行生产迁移。实际字段以 `supabase/migrations/` 为准。阶段定义见[实施计划](implementation-plan.md)。

## 1. 通用规则

- 主键默认 `uuid`；时间点用 `timestamptz`，故事日期用可空 `date`。用户 ID 引用 `auth.users(id)`，主人公没有账号要求。
- 除关系表外，默认有 `created_at`；可变实体还有 `updated_at`、`version bigint >= 1`，版本每次更新递增。
- 项目内的业务表均带 `project_id uuid NOT NULL`；被引用表提供 `UNIQUE(project_id, id)`，跨表关系使用复合外键，禁止连接不同项目的材料。
- 内容字段和角色用 `text + CHECK` 限定值；对 JSONB 做应用层结构验证并存 `schema_version`，不能用 JSONB 承担应由外键保护的实体关系。
- 正式原件、标注内容、片段锚点和稿件内容版本保持不可变。删除单独走受控生命周期，不做意外级联销毁。
- 所有查询以 `project_id` 开始约束，数据库角色和 RLS 按架构方案实施；这里只列权限目标，不提供不完整的生产授权脚本。

## 2. 关系图

```mermaid
erDiagram
    PROJECTS ||--o{ PROJECT_MEMBERS : authorizes
    PROJECTS ||--o{ ASSETS : contains
    ASSETS ||--o{ ASSET_FILES : stores
    ASSETS ||--o{ ASSET_ANNOTATIONS : describes
    ASSETS ||--o{ EXCERPTS : anchors
    MEMORIES ||--o{ MEMORY_SOURCES : uses
    EXCERPTS ||--o{ MEMORY_SOURCES : supports
    CHAPTERS ||--o{ CHAPTER_MEMORIES : organizes
    MEMORIES ||--o{ CHAPTER_MEMORIES : contributes
    CHAPTERS ||--o{ CHAPTER_REVISIONS : versions
    CHAPTER_REVISIONS ||--o{ CHAPTER_CITATIONS : cites
    EXCERPTS ||--o{ CHAPTER_CITATIONS : supports
    PROJECTS ||--o{ BOARDS : presents
    BOARDS ||--o{ BOARD_ITEMS : positions
    PROJECTS ||--o{ JOBS : schedules
    JOBS ||--o{ AI_RUNS : attempts
    PROJECTS ||--o{ PROJECT_EVENTS : changes
```

图省略邀请、幂等回执和导入记录。全部目标共 20 张应用表，按阶段逐步引入；身份直接使用 Auth，不另造账号密码表。

## 3. 项目与身份

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `projects` / P1 | `id`, `title text`, `subject_name text`, `created_by uuid`, `locale text`, `timezone text`, `ai_enabled bool`, `status text`, `change_seq bigint default 0`, `version`, 时间戳 | `status = active / archived / deleting`；默认 AI 关闭，开启前说明用途；owner 权限以成员表为准 |
| `project_members` / P1 | `project_id`, `user_id uuid`, `role text`, `joined_at`, `revoked_at?` | PK `(project_id,user_id)`；角色 `owner/editor/contributor/viewer`；确保至少一位有效 owner，由事务维护 |
| `project_invites` / P1 | `id`, `project_id`, `token_hash text`, `role text`, `created_by uuid`, `expires_at`, `redeemed_by uuid?`, `redeemed_at?`, `revoked_at?`, `created_at` | `UNIQUE(token_hash)`；一次性兑换，授予 `editor/contributor/viewer`；不存原 token |

成员撤销不能删除其上传材料；作者账号删除时仍保留项目材料的归属，作者可脱敏或置空，不能从 `auth.users` 级联删除资产。

## 4. 原始材料与衍生内容

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `assets` / P1 | `id`, `project_id`, `kind text`, `title text?`, `original_text text?`, `created_by uuid?`, `client_capture_id uuid`, `captured_at timestamptz?`, `state text`, `current_transcript_id uuid?`, `transcript_version bigint`, `capture_context jsonb`, `deleted_at?`, `version`, 时间戳 | `kind = audio/image/text`；状态 `uploading/verifying/ready/failed/deleting/deleted/missing`；`UNIQUE(project_id,client_capture_id)`；text 才有不可变 `original_text`，媒体 ready 需有已验证 original 文件 |
| `asset_files` / P1 | `id`, `project_id`, `asset_id uuid`, `variant text`, `bucket text`, `object_key text`, `mime_type text`, `byte_size bigint`, `sha256 text?`, `duration_ms bigint?`, `width int?`, `height int?`, `state text`, `verified_at?`, `created_at` | `variant = original/thumbnail/playback`；`state = pending/verified/deleting/deleted/missing`；`UNIQUE(bucket,object_key)`；每个 Asset 最多一个 original；字节和尺寸非负 |
| `asset_annotations` / P2，AI 元数据 P3 | `id`, `project_id`, `asset_id uuid`, `kind text`, `revision int`, `text_content text`, `origin text`, `created_by uuid?`, `ai_run_id uuid?`, `created_at` | `kind = transcript/caption/text_revision`；`origin = ai/human/import`；`UNIQUE(asset_id,kind,revision)`；每次修订追加，AI run 与 annotation 一对一；当前采用由 Asset 指针表达 |

`capture_context` 保存当时的引导问题原文、`card_key`、阶段和应用版本，便于理解录音。它不充当目前卡片位置或人物关系的权威数据。`captured_at` 与故事发生时间不同，设备时间未知时不伪造。

P3 的 `current_transcript_id` 使用 `(project_id,id,current_transcript_id)` 指向同 Asset 的不可变转写版本，`transcript_version` 是采用状态的乐观版本。通用图片/文字采用指针留待后续阶段。`ai_run_id` 和对应外键在 P3 加入。原始标注保留；AI 新结果先是 proposed，除首次自动展示外，不能自动覆盖人工采用版本。

后续 `segments` 可包含稳定段落 ID、文本、可空 `start_ms/end_ms/speaker_label`，时间统一相对原始文件。没有可靠时码时存空，不估造。首版不需要按单词查询，先用版本化 JSONB；需要逐段协作编辑或搜索时再拆段落表。

建议对象路径：`projects/{projectId}/assets/{assetId}/{fileId}.{ext}`，导出文件另用 `projects/{projectId}/exports/{jobId}/...`。每个新内容版本使用新路径，原件上传不允许 upsert 覆盖。Hash 用于完整性和重复提示，不能跨项目共用公开文件引用。

## 5. 片段与记忆事件

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `excerpts` / P4 | `id`, `project_id`, `asset_id uuid`, `file_id uuid?`, `annotation_id uuid?`, `anchor_kind text`, `start_ms bigint?`, `end_ms bigint?`, `start_offset int?`, `end_offset int?`, `region jsonb?`, `quote_snapshot text?`, `created_by uuid?`, `created_at` | 锚点 `whole_asset/audio_range/text_range/image_region`；指向同 Asset 的不可变文件/标注版本；正文选取与锚点不可变 |
| `memories` / P4 | `id`, `project_id`, `title text`, `summary text`, `date_label text?`, `date_start date?`, `date_end date?`, `date_precision text`, `date_basis text?`, `place_label text?`, `people_labels jsonb`, `review_status text`, `confirmed_by uuid?`, `confirmed_at?`, `created_by uuid?`, `deleted_at?`, `version`, 时间戳 | `date_precision = unknown/day/month/year/range/relative`；`date_basis = narrator/document/inferred`；`review_status = draft/confirmed/needs_review`；范围起止可空且开始不晚于结束 |
| `memory_sources` / P4 | `project_id`, `memory_id uuid`, `excerpt_id uuid`, `relation text`, `note text?`, `sort_order int`, `created_by uuid?`, `created_at` | PK `(project_id,memory_id,excerpt_id)`；`relation = supports/context/contradicts`，允许材料间矛盾被保留 |

音频片段必须满足 `0 <= start_ms < end_ms <= duration_ms`，跨表上限检查由用例/约束触发器完成。文字范围指向标注版本或原始文字，偏移统一为 Unicode code point、左闭右开，前端做 UTF-16 转换；校验截取结果等于 quote_snapshot。图片区域用归一化坐标并检查不超出图像。

约 1970 年代应保存人类可读的 `date_label` 和 `date_precision=range`；只有明确表达完整范围时才填边界，不能把人为边界当成事件确切日期。主人公叙述和 AI 推断由 `date_basis` 区分。

姓名先用人工确认的标签表达。只有确实需要跨事件人物消歧、关系图和批量合并时，才增加 `people` 与 `memory_people`，不在首版过早建立复杂人物库。

## 6. 章节与可追溯版本

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `chapters` / P5 | `id`, `project_id`, `title text`, `sort_order int`, `current_revision_id uuid?`, `approved_revision_id uuid?`, `approved_by uuid?`, `approved_at?`, `review_state text`, `deleted_at?`, `version`, 时间戳 | 确认指向具体版本；修订后状态为 `needs_review`，历史批准版本仍可查 |
| `chapter_memories` / P5 | `project_id`, `chapter_id uuid`, `memory_id uuid`, `sort_order int`, `created_at` | PK `(project_id,chapter_id,memory_id)`；同一事件可用于多章 |
| `chapter_revisions` / P5 | `id`, `project_id`, `chapter_id uuid`, `revision int`, `parent_revision_id uuid?`, `content jsonb`, `plain_text text`, `schema_version int`, `origin text`, `created_by uuid?`, `ai_run_id uuid?`, `created_at` | `UNIQUE(chapter_id,revision)`；`origin=human/ai/import`；content 为带稳定 block ID 的段落文档；plain_text 服务搜索/导出 |
| `chapter_citations` / P5 | `id`, `project_id`, `chapter_id uuid`, `revision_id uuid`, `block_id text`, `excerpt_id uuid`, `quote_snapshot text?`, `created_at` | `UNIQUE(revision_id,block_id,excerpt_id)`；引用必须属于该稿件版本存在的 block 和同项目片段 |

当前版本、批准版本、父版本都通过包含 `project_id/chapter_id` 的复合 FK 指向同章节。构建新章节先插入无指针的章节行，再插入初稿，最后更新指针，所有动作在一个事务内。

生成结果先成为候选 revision。只有用户接受、且 `expected current_revision_id` 仍匹配时才更新当前指针；确认另走显式命令。人工编辑后保存新 revision，关联仍成立的引用；内容大改的段落需重新复核，不能自动认为旧引用仍支持新文字。

来源修订后，旧引用继续绑定旧标注版本，同时提示相关章节复核。稿件中个人补写的内容允许暂时没有来源，界面标注待确认，不自动编造引用。首次实现只做稳定段落和普通文本编辑，富文本编辑器选型可另行决定。

## 7. 白板与引导上下文

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `boards` / P2 | `id uuid`, `project_id uuid`, `active_phase text`, `active_prompt jsonb?`, `version bigint`, `updated_at` | 每项目一块白板；`UNIQUE(project_id)`；保存当前手机引导上下文 |
| `board_items` / P2 | `id text`, `project_id uuid`, `board_id uuid`, `kind text`, `asset_id uuid?`, `payload jsonb`, `sort_order int`, `version bigint`, `deleted_at?` | PK `(board_id,id)`；`kind=asset/prompt`；Asset 与 board 使用同项目复合外键；删除摆放留下 tombstone |

P2 兼容现有渲染器：坐标、尺寸、静态卡路径、`parentCardId` 与 `gridCell` 在 payload 中。保存 RPC 验证 ID、坐标、父项与类型；实体 Asset 引用单独存列。memory/chapter 引用和专用布局列留待后续迁移。临时编辑、拖拽、缩放、连接状态及签名媒体 URL 不进入快照。

`read_board` 返回 `{id, version, document}`；`save_board(project, expected_version, command_id, document)` 在事务中检查整块白板版本、记录命令 hash/回执、写入项目游标。相同命令重试返回原结果，旧版本返回 `BOARD_CONFLICT`。整板冲突策略保守，不自动合并不同对象的并发编辑。Socket 只通知游标；客户端检查版本后读取完整快照，不宣称逐项增量同步。

原始材料变为 ready 时由触发器创建稳定 `asset:<uuid>` 摆放；录音的转写更新原音频便签并追加标注。人工文本修改产生不可变 annotation revision。P3 的当前采用转写由 `assets.current_transcript_id` 标识，同时更新摆放 payload，使用白板版本通知其它页面；候选转写不改变摆放。

移除对象只移除摆放，原件保留；旧离线命令不能复活被删除的 item ID。

## 8. 后台任务与 AI 记录

P3 已实现：`jobs.queue_order` 提供任务展示/手工重试的稳定次序；项目启用 AI 后，ready audio 自动创建 transcribe 任务。Worker RPC 只授予 service_role，浏览器只能经权限核验请求、重试和修订。项目关闭 AI 会阻塞任务并使租约失效；重新开启后可手动重试。已有媒体不自动批量转写。

`claim_transcription_job` 固定原音引用及采用版本，`heartbeat_transcription_job` 续租；`finish_transcription_job` 事务追加 AI annotation、按基线决定首次采用并完成回执，旧租约不能写入。`fail_transcription_job` 按固定错误码退避或 blocked。`revise_transcript` 以采用状态版本防冲突；`accept_transcript` 显式选择不可变旧/新版本。AI 候选由未被 current 指针采用的 annotation 表达，不需要覆盖正文。

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `jobs` / P1，AI 类型 P3 | `id`, `project_id`, `type text`, `status text`, `dedupe_key text`, `input_refs jsonb`, `output_refs jsonb?`, `created_by uuid?`, `attempts int`, `max_attempts int`, `run_after timestamptz`, `lease_until?`, `lease_token uuid?`, `progress int?`, `error_code text?`, `error_summary text?`, `created_at`, `updated_at` | 状态 `queued/running/succeeded/failed/blocked/cancelled`；`UNIQUE(project_id,dedupe_key)`；输入含 schemaVersion 与不可变版本引用，正文不要藏在日志 |
| `ai_runs` / P3 | `id`, `project_id`, `job_id uuid`, `asset_id uuid`, `file_id uuid`, `lease_token uuid`, `baseline_version bigint`, `attempt_no int`, `provider text`, `model text`, `prompt_version text`, `input_snapshot jsonb`, `input_hash text`, `output jsonb?`, `usage jsonb?`, `duration_ms bigint?`, `status text`, `error_code text?`, `created_at`, `finished_at?` | `UNIQUE(job_id,attempt_no)`；P3 snapshot 保存原文件稳定引用、元数据/hash 及采用版本基线；output 引用 annotation，状态 running/succeeded/failed/abandoned；通过同项目同 Asset 复合外键连接，RLS 限制读取 |

任务类型首版只实现 `verify_upload/cleanup_upload/transcribe`，P5 加 `draft_chapter/export`。章节生成去重键包含 request ID 与输入快照 hash；用户明确“重新生成”应产生新请求。重试旧请求不能重复建立同一输出 revision。

Worker 领取后释放数据库事务，再调用外部服务。完成时比较 lease_token 和有效期，并用唯一键保护结果。外部 AI 调用可能在超时重试时重复计费，数据库幂等只能保证内部结果不重复，不能宣称端到端 exactly-once。

## 9. 变更、幂等和旧数据导入

| 表 / 阶段 | 字段 | 约束和含义 |
| --- | --- | --- |
| `project_events` / P1 | `project_id`, `seq bigint`, `event_type text`, `entity_type text`, `entity_id uuid?`, `entity_version bigint?`, `actor_id uuid?`, `visibility text`, `payload jsonb`, `created_at` | PK `(project_id,seq)`；与业务变更同事务；只包含同步所需摘要，不复制原始媒体/全文；保留期后使用快照恢复 |
| `command_receipts` / P1 | `project_id`, `actor_id uuid`, `command_id uuid`, `operation text`, `request_hash text`, `result jsonb`, `project_seq bigint`, `created_at` | PK `(project_id,actor_id,command_id)`；result 不存签名 URL；重试时重新验证身份及权限后返回稳定结果 |
| `legacy_imports` / P2 | `project_id`, `batch_id uuid`, `legacy_id text`, `source_hash text`, `target_asset_id uuid?`, `target_item_id text`, `status text`, `missing_reason text?` | PK `(project_id,batch_id,legacy_id)`；重复导入复用映射；缺失录音明确为 missing |

删除事件使用 tombstone 通知各设备，禁止旧离线操作使材料重新出现。当前 P2 直接以白板版本恢复快照；后续增量接口需在游标过期时返回 `RESNAPSHOT_REQUIRED`。变更日志用于同步和恢复，不将它扩展成首版完整事件溯源数据库。

## 10. 关键约束示例

以下片段说明迁移应实现的约束，需在所有相关表/唯一键建立后执行，不是可直接运行的完整迁移。

```sql
-- 同项目约束；被引用侧还需 UNIQUE(project_id, id)。
ALTER TABLE asset_files
  ADD CONSTRAINT asset_files_asset_fk
  FOREIGN KEY (project_id, asset_id) REFERENCES assets(project_id, id);

-- 片段的文件必须属于相同材料，不能仅检查 file_id 存在。
ALTER TABLE asset_files
  ADD CONSTRAINT asset_files_asset_identity UNIQUE (project_id, asset_id, id);
ALTER TABLE excerpts
  ADD CONSTRAINT excerpts_file_fk
  FOREIGN KEY (project_id, asset_id, file_id)
  REFERENCES asset_files(project_id, asset_id, id);

CREATE UNIQUE INDEX asset_files_one_original
  ON asset_files(project_id, asset_id) WHERE variant = 'original';

ALTER TABLE excerpts ADD CONSTRAINT valid_audio_range CHECK (
  anchor_kind <> 'audio_range' OR (
    file_id IS NOT NULL AND start_ms IS NOT NULL AND end_ms IS NOT NULL
    AND start_ms >= 0 AND end_ms > start_ms
  )
);

-- 提交新版本时，旧版本不匹配则影响零行，由用例转成 409。
UPDATE memories
SET summary = $1, version = version + 1, updated_at = now()
WHERE project_id = $2 AND id = $3 AND version = $4
RETURNING id, version;
```

同样实现 annotation → asset、memory_sources → excerpt/memory、chapter_citations → chapter/revision/excerpt、board_item → board/target 的复合 FK。可空的引用必须结合 kind/check 校验；FK 的 NULL 语义不能替代必填规则。

不可变表的普通角色不授予正文 UPDATE/DELETE，审核元数据使用受限命令；维护/删除角色单独授权。AI 任务引用 JSONB 中的实体 ID 由创建用例和执行时双重校验，已删除或版本不匹配时停止或作为旧输入候选处理。

## 11. 索引与查询边界

- `project_members(user_id,project_id)`，有效成员过滤 `revoked_at IS NULL`。
- `assets(project_id,created_at DESC,id)`，常规列表过滤 `deleted_at IS NULL`；列表使用稳定键集分页。
- `asset_files(project_id,asset_id)`、`asset_annotations(project_id,asset_id,kind,revision DESC)`。
- `excerpts(project_id,asset_id)`、`memory_sources(project_id,excerpt_id)`：支持查某素材影响哪些故事。
- `memories(project_id,date_start,id)`、`chapter_memories(project_id,memory_id)`。
- `chapters(project_id,sort_order,id)`、`chapter_citations(project_id,excerpt_id)`：支持章节排序和来源变更提醒。
- `board_items(project_id,board_id)`、`board_items(project_id,asset_id)`。
- `jobs(run_after,created_at)` 的 queued 部分索引；`jobs(lease_until)` 的 running 部分索引。
- `project_events` 主键支持增量读取；旧事件按既定保留策略清理。

第一版采用项目内标题、人工标签、转写文本的简单检索；中文分词与语义检索通过真实材料评估后选型，不能假定默认全文检索配置具备合适的中文效果。JSONB 只在确实查询其中字段时增加索引。

## 12. 内容删除与恢复

原件和被引用版本禁止普通外键 cascade。项目删除任务先禁用访问/AI，再按引用顺序清除引用、AI 快照、稿件、文件与项目记录。单素材删除需展示受影响故事/章节，允许先移入回收站；彻底删除时执行清理任务，保留不含私人内容的 tombstone。

恢复演练应同时验证数据库行、对象实际存在、原文件 hash、章节引用和权限。对象存储删除和数据库提交是两套系统，清理任务必须可重入，对账负责发现孤立对象或缺失文件。
