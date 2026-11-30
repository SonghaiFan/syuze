> Historical design/progression document. Some schemas and components below have been retired. See [current Assets architecture](asset-items.md) and the migrations for the implemented contracts.

# Fabula 回忆录应用技术架构

状态：设计提案，2026-10-14。配套：[数据库结构](database-schema.md)、[逐步改造计划](implementation-plan.md)。

目标是让老人通过手机保存录音、照片和文字，家人在桌面整理生活事件，再利用 AI 编写有材料依据的回忆录。首版按家庭使用、跨网络访问、一位主要编辑者设计；一个项目对应一位主人公和一份回忆录，主人公可以没有登录账户。

## 1. 技术选型与部署

采用模块化单体：一个代码仓库，一个 Web 应用进程，一个后台任务进程，共享数据库。后台进程可以独立重启和扩容，领域规则仍在同一仓库维护。

| 部分 | 首版选择 | 职责及取舍 |
| --- | --- | --- |
| 手机与桌面 | 保留 Next.js、React、TypeScript | 两种交互入口，共用项目数据与 API；先交付响应式 Web，手机采集页增加本地待上传队列 |
| 白板 | 保留 Konva、现有 Fabula 卡片 | 作为材料和事件的整理视图；新增材料库和章节编辑入口 |
| 前端状态 | 保留 Zustand | 拆分服务端实体缓存、待提交操作、临时 UI 状态；通过明确选择器订阅 |
| 应用服务 | 保留常驻 Node 与 Socket.IO | HTTP 负责持久化命令和查询；Socket 负责变更通知和当前引导卡片提示 |
| 数据库 | PostgreSQL，由 Supabase 托管 | 存项目、权限、文本、关联关系、版本、任务、变更记录 |
| 身份 | Supabase Auth | 家人登录；老人首次由家人协助完成设备登录与加入项目，后续复用会话 |
| 文件 | Supabase Storage 私有桶 | 存原录音、照片、缩略图和导出物；数据库只存对象路径及元数据 |
| 后台任务 | Node worker + PostgreSQL jobs 表 | 转写、生成、文件核验、清理；首版复用数据库，控制状态和重试范围 |
| AI | 封装现有 Gemini 集成 | 转写、建议、写作是独立任务；模型 ID、提示词版本和结果来源可追踪 |
| 部署 | 支持长连接的常驻容器环境 | 首版一份镜像，以 web / worker 两个进程入口运行；TLS 由平台入口终止 |

应用容器供应商留到部署阶段选定，要求 HTTPS、WebSocket 转发、进程自动重启和日志。应用和数据库尽量部署在相近区域；数据区域、预算及 AI 服务地区需在开通资源前确定。这里不依赖本地磁盘保存正式材料。

保留现有 Next.js 主版本完成业务迁移，框架升级独立安排。首版不需要向量数据库、独立消息集群或多人文本 CRDT；触发条件分别是材料检索质量不足、数据库任务队列出现可测瓶颈、多人同段编辑成为实际需求。

```mermaid
flowchart TD
    M[手机采集页 + 本地待上传队列] -->|项目命令和查询| W[Next.js API + 应用服务]
    D[桌面材料库 / 白板 / 编辑器] -->|项目命令和查询| W
    A[Supabase Auth] -->|服务端验证身份| W
    W --> P[(PostgreSQL)]
    W -->|签发限定对象的上传许可| M
    M -->|断点续传| S[私有 Storage]
    W -->|核验对象| S
    J[后台 worker] -->|领取任务 / 保存结果| P
    J -->|读取授权材料| S
    J --> G[Gemini 适配器]
    P -->|持久变更日志| R[Web 进程中的事件转发器]
    R -->|Socket 通知| M
    R -->|Socket 通知| D
```

## 2. 数据归属与模块边界

- **Asset 原始材料**：录音、图片或原始文字；写入成功后原内容不覆盖。修订文字和转写产生新版本。
- **Excerpt 材料片段**：指向不可变文件或文本版本的时间段、文字范围、图片区域。
- **Memory 记忆事件**：人工整理的经历，可以有多个片段；同一片段可以支持多个事件。
- **Chapter 章节**：组织事件；每次明确保存或生成形成版本，引用绑定版本中的段落。
- **Board 白板**：保存摆放、分组和整理阶段；渲染对象引用领域 ID，不用图片地址充当身份。

Fabula 卡组中的 `assets` 是一个整理阶段，数据库中的 `assets` 是用户材料。静态卡片继续来自 `src/domain/fabula/cards.ts`，使用稳定 `card_key`；现有小说叙事卡片用于引导和组织，不能成为 AI 虚构主人公经历的依据。

逐步形成的代码结构：

```text
src/domain/             asset、memory、chapter、board 类型与纯规则
src/application/        保存材料、关联来源、提交稿件等用例
src/server/             auth、repositories、storage、ai、jobs、events
src/features/capture/   录音、拍照、文字、本地暂存与上传
src/features/library/   材料浏览、转写修订、来源选择
src/features/board/     Konva 视图、布局与拖拽
src/features/memoir/    事件、提纲、章节编辑和版本比较
src/features/sync/      命令队列、快照、版本冲突处理
src/app/                路由和薄 API 入口
src/worker/             独立进程入口
```

Route Handler 负责解析请求和身份验证，application 用例负责事务边界和业务规则，repository 负责参数化 SQL。纯领域模块不引用 React、Konva 或供应商 SDK。通过一个数据库连接上的真实事务提交多表操作，不把多次独立 REST 调用当作事务。

## 3. 录音保存流程

1. 手机生成 `client_capture_id`，把录音分块及录制元数据写入 IndexedDB，停止后组装可上传文件。清楚显示“仅保存在此设备”。
2. `POST /api/projects/:id/assets` 以幂等键预建 Asset 与 original 文件记录，服务端分配唯一对象路径并返回限定上传许可。
3. 手机直接上传至私有桶。弱网或大文件采用 TUS 断点续传；上传凭据过期后重新鉴权获取许可，复用原 Asset，不重新创建材料。
4. 手机请求 `POST /api/projects/:id/assets/:assetId/complete`。服务端核验路径归属、对象存在、大小和允许类型；完整解码/哈希核验较慢时通过任务完成，状态为 `verifying`。
5. 核验完成后，在同一数据库事务中将 Asset 标记 `ready`、记录变更、按项目 AI 开关创建转写任务。这时才能显示“已保存到项目”。
6. 桌面立即可查看和播放材料，转写显示“处理中”。AI 失败时保留已保存的原录音，允许重试或人工补充。
7. 手机收到持久保存确认后，按本地保留策略清理副本；停止录音或 Socket 发送成功都不算云端保存成功。

文本材料直接以同一幂等规则保存，无需文件上传。照片原件独立保存，缩略图作为派生文件；若只能获取浏览器压缩结果，标明为该次采集保存的文件，不能声称保留相机原件。

对象存储与数据库不能共用一个 ACID 事务：通过 `uploading → verifying → ready` 状态机、重复完成请求、过期上传清理任务和定期对象对账补偿失败。任何清理都先检查引用和任务状态，不能按文件年龄删除已使用的材料。

Supabase 官方支持私有桶授权访问和有时限的签名 URL，也支持 TUS 与签名上传。数据库保存稳定对象路径，不保存会过期的下载地址。[私有桶](https://supabase.com/docs/guides/storage/buckets/fundamentals)、[断点续传](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)。

手机浏览器的本地数据受配额和清理机制影响；请求持久存储、处理写入失败，并提供未上传录音导出。首版承诺前台采集和重开后恢复可用草稿，锁屏录音、浏览器被终止后的继续录制和后台上传需单独实机验证。若这些是必须能力，再安排原生采集客户端。[浏览器存储说明](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)。

## 4. 同步与并发

**P2 实现边界（2026-10-14）**：当前通过 Supabase RPC `read_board/save_board/import_board` 实现，版本检查粒度为整块白板。Socket 发送项目变更游标，客户端检查 `boards.version` 后取完整快照；下文的 `/changes` 增量接口和专用 REST 路由是后续目标。保存命令携带稳定 UUID 和请求 hash；冲突保留本地草稿，交由用户选择，不自动合并。具体已实现字段及验证见数据库设计和实施计划。

持久化写入采用统一协议：`commandId + expectedVersion + payload`。服务端从已验证身份推导操作者，不能信任客户端上传的 owner 或 role。

事务按统一顺序锁项目行，检查成员权限和命令回执，验证实体版本，执行变更，递增 `projects.change_seq`，写入 `project_events` 和 `command_receipts` 后提交。项目级顺序锁使游标与提交顺序一致，适合首版家庭规模；不要用数据库自增事件 ID 推断事务提交顺序。

- 重发相同命令、相同 payload：返回原回执；相同键但不同 payload：返回冲突。
- 普通实体使用递增 `version` 做乐观并发控制；版本不同返回 `409` 与当前版本，保留用户本地改动供选择。
- 白板只在拖动结束时保存位置，界面可立即乐观移动；多条卡片集体移动作为一个命令原子提交。
- 章节采用父版本比较；自动保存也不能静默覆盖另一个人的新版本。
- 首次进入获取快照及 `change_seq`；同一读取事务提供一致的元数据和水位。录音二进制、完整章节正文按需另取。
- 重连、页面重新可见及定期兜底请求 `/changes?after=seq`。事件可能重复，按项目序号去重；接口返回 `scannedThrough`，即使过滤了不可见事件也推进到已扫描水位。不能把权限过滤造成的序号间隔误判为丢失。通知水位高于本地时补拉；游标早于保留期则重新获取快照。
- 合并快照时保留本地尚未提交的命令；以实体版本判断是否回放或进入冲突状态。

HTTP 响应确认保存，Socket 通知提示刷新。Socket.IO 默认不保证断线期间的消息补送，需要应用实现持久化与游标恢复。[投递保证](https://socket.io/docs/v4/delivery-guarantees/)。

Web 进程的事件转发器为有订阅者的项目轮询持久日志，再通知本进程的连接。Worker 只写日志，因此两个进程不依赖共享内存。后续增加 Web 副本时，每个副本独立读取订阅项目的游标；不要通过共享 `published_at` 让一个副本独占所有通知。客户端始终有 HTTP 补拉路径。

### 核心 API 契约

| API | 行为 |
| --- | --- |
| `POST /api/projects` | 创建主人公项目、owner 成员、默认白板 |
| `POST /api/projects/:id/invites`、`POST /api/invites/redeem` | 创建及兑换有时限、一次性的加入邀请 |
| `GET /api/projects/:id/snapshot`、`GET .../changes?after=seq` | 按权限返回投影与同步水位 |
| `POST /api/projects/:id/assets`、`POST .../assets/:assetId/complete` | 创建采集记录、核验并完成上传 |
| `GET .../assets/:assetId/media/:fileId` | 校验权限后返回短期下载地址或代理媒体流 |
| `POST .../assets/:assetId/annotations` | 保存人工修订，保留旧版本 |
| `POST/PATCH .../memories`、`POST .../memories/:memoryId/sources` | 整理事件并关联来源 |
| `POST .../boards/:boardId/commands` | 放置、移动、分组、设置当前引导卡片 |
| `POST .../chapters/:chapterId/generations` | 固定输入快照，返回 `202 + jobId` |
| `POST .../chapters/:chapterId/revisions`、`POST .../approve` | 保存稿件版本、确认指定版本 |
| `GET .../jobs/:jobId`、`POST .../jobs/:jobId/retry` | 获取状态；显式重试创建可追踪的新尝试 |

成功写响应至少返回 `entityId / version / projectSeq`；失败返回稳定的 `error.code / retryable / message`。角色不同的快照和事件必须过滤；完整稿件不能通过通用项目 Socket 房间泄露给仅可采集的成员。

## 5. 后台 AI 与稿件来源

转写、照片描述、事件建议、章节生成分别实现任务处理器。先交付转写与章节生成，其他任务随产品需要增加。任务只传实体 ID 和版本引用，媒体由 Worker 从私有存储读取。每次实际调用前复查项目 AI 开关、材料是否已删除及任务是否已取消；未知的模型用量和成本保留为空，不估造实际账单。

Worker 短事务领取 jobs，提交租约后在事务外执行外部调用；心跳延长租约。完成事务必须核对领取 token 和租约，防止过期 Worker 覆盖新 Worker 结果。失败以退避重试处理临时网络/限流问题；凭据、余额或权限错误进入待处理状态，避免重复消耗。

首版 jobs 用 `FOR UPDATE SKIP LOCKED` 避免多个 Worker 领取同一待执行任务；这用于队列领取，不用于一致性读取业务资料。[PostgreSQL 官方说明](https://www.postgresql.org/docs/current/sql-select.html)。

每次生成固定：选中材料/标注版本、记忆事件版本与内容快照、章节基线、文风设置、模型、提示词版本。输入发生变化时旧任务仍只生成基于旧输入的候选版本，并提示需复核，不自动替换当前稿件。

AI 输出结构化段落和来源片段 ID。服务端校验 ID 确实来自输入、引用属于同项目、段落 ID 存在；这些校验不能证明叙述属实，事实和语气仍由人确认。没有依据的经历不补写为事实，补充问题和推测单独显示。

转写的时间段、说话人信息只在模型或人工实际提供时保存。模型只返回全文时允许整段引用，界面不能虚构逐句时间戳。回忆录默认输出为草稿；`approve` 是人工操作。

## 6. 权限与运行边界

| 角色 | 默认能力 |
| --- | --- |
| owner | 项目设置、成员管理、全部内容读写、定稿、导出及删除 |
| editor | 查看材料、整理故事、编辑与确认稿件 |
| contributor | 上传、查看自己的材料及引导上下文；可修订自己的未采用材料 |
| viewer | 阅读被允许查看的项目内容，不创建 AI 任务 |

成员关系由数据库验证。邀请二维码只用于首次加入；项目 ID、房间名、原来的 `sessionId` 都不是访问凭证。邀请保存 token 哈希、到期时间、目标角色，事务兑换一次；普通邀请不能直接授予 owner。

业务表放在未公开的 schema，浏览器通过应用 API 访问。普通请求使用不具备 BYPASSRLS、非表拥有者的数据库角色；服务端验证登录后，在事务内设置 actor 上下文，RLS 与用例层共同检查项目权限。连接池必须使用事务级设置并释放后清除，不能把身份留在会话级连接。

实施时 RLS membership 查询使用受限函数避免递归，函数固定 search_path；Worker 使用单独受限角色按领取任务访问数据。Supabase Storage 服务密钥仅用于服务器内明确鉴权后的操作，它会绕过 Storage RLS，不能把存在 RLS 当作服务密钥调用的保护。[Storage 权限说明](https://supabase.com/docs/guides/storage/security/access-control)。

私有文件下载授权设置短有效期；角色被撤销后阻止新请求并断开订阅，已有签名 URL 在到期前仍可能有效。原始媒体响应不使用当前路由的公开缓存策略。写 API 校验 Origin/CSRF 边界，Socket 校验登录、项目成员资格和允许的来源。

项目设置 AI 开关，只把用户选择的必要材料提交模型；日志记录 ID、错误类别、耗时和任务状态，不记录录音全文、私人图片 URL 或密钥。备份数据库与对象文件，并维护恢复时所需的对象清单；数据库备份本身不等于媒体备份。

删除流程先禁止新访问和新任务，再清理引用、正文、AI 输入快照、对象及派生文件；保留到期策略必须覆盖备份和客户端缓存。不可变版本表示常规编辑不覆盖，不妨碍用户要求删除自己的内容。

## 7. 首版完成标准

老人手机录音并上传，桌面关闭时仍能成功保存；桌面稍后打开可播放、校正转写、整理事件、生成带来源的章节并人工确认。浏览器刷新、网络中断和 Web/Worker 重启后内容可恢复，重复请求不重复创建材料，权限撤销和版本冲突可解释。

上线前实测弱网录音上传、实际手机录音/播放兼容性、跨项目权限、任务崩溃恢复和数据库加媒体恢复。具体开发顺序与回退方式见[实施计划](implementation-plan.md)。
