# 行迹 · 桌面端设计文档

> 版本：v0.1（2026-12）· 范围：桌面浏览器端，纯本地运行，AGPL-3.0-or-later
> 对应实现：`src/`、`scripts/prepare-data.mjs`、`public/data/`

---

## 1. 定位与边界

**一句话**：一张可以盖章的私人旅行图志——全球范围以国家为面，中国境内从省、市、区县一直下钻到乡镇与村；所有足迹只存在这台电脑里。

| 是 | 不是（非目标） |
| --- | --- |
| 桌面浏览器单页应用（≥ 1024px 宽） | 移动端（本版本不做；见 §10 路线） |
| 纯本地：无账号、无后端、无遥测 | 云同步、多人协作、社交 |
| 足迹记录 + 分层探索 + 地图着色 | GPS 轨迹记录、照片 EXIF 自动识别（路线图） |
| 村 / 社区下的小区**本地自录**（名称 + 基础字段） | 全国小区名录（无公开数据源，故只做自录） |
| 国家 / 省 / 市 / 县**地域介绍**（四栏人工整理） | 实时联网抓取百科、全量区县自动生成介绍 |
| 本地偏好设置（底图 / 启动视图 / 置顶 / 动效 / 联网自动刷新） | 账号同步、快捷键自定义、主题换肤 |
| 数据可整体导入 / 导出 JSON | 在线点评、行程预订 |

**成功标准**：打开即用；任意层级 3 次点击内可盖章；任何一次盖章都能在 0.5 秒内得到视觉反馈，并在 1 次点击内撤销；断网后除底图瓦片外的所有功能（探索、盖章、搜索、统计、导入导出）全部可用。

---

## 2. 信息架构

```
┌──────────────────────────── 416px 左栏（纸面） ────────────────────────────┐ ┌──────────── 地图舞台 ────────────┐
│ 刊头：TRAVEL FOOTPRINT ATLAS / 行迹 · 旅行足迹图志 / 朱砂印「行迹之印」        │ │  [图例]                    [世界|中国] │
│ 统计：国家 n/247 · 省级 n/34 · 地市 n/362 · 区县 n/3,361                     │ │                              [+|-]   │
│      乡镇街道 n/41,352 · 村社区 n/620,573                                    │ │                                      │
│ 搜索：国家 / 省 / 市 / 区县 / （当前区县内）乡镇 / 村，支持汉字与拼音          │ │          MapLibre 球体 / 平面          │
│ 标签：探索 | 足迹(n)                                                          │ │                                      │
│ ────────────────────────────────────────────────────────────────────────── │ │ ┌───────── 选中卡片 ─────────┐      │
│ 探索页：面包屑（世界 › 中国 › 浙江省 › 杭州市 › 西湖区 › 北山街道 › 上保社区 › 小区）│ │ │ 级别 · 粒度 · 名称 · 所属路径 │      │
│        汇总行（34 个省级行政区 · 已点亮 19 · 面数据/名录级）                   │ │ │ [盖章] [深入下级] [日期/备注] │      │
│        行列表：名称 + 计数副标题 + [名录] / [小区] 标 + 三态盖章圆钮             │
│        村 / 社区上下文：「＋ 新增小区」入口 + 小区列表（或空态引导首次录入）       │ │ └────────────────────────────┘      │
│ 足迹页：载入示例足迹 / 清空（导入导出统一在设置页）                              │
│        小区足迹条目带「编辑资料」入口，可改字段或删除                           │ │                                      │
│        足迹列表：名称 + 级别 + 所属路径 + 日期 + 备注（即改即存）               │ │                                      │
│ 页脚：⚙ 设置 · 纯本地存储 · 无账号 · 无遥测                          AGPL-3.0  │ │                                      │
└───────────────────────────────────────────────────────────────────────────┘ └──────────────────────────────────────┘
```

**三条核心动线**

1. **浏览式下钻**：地图点「中国」→ 侧栏列出 34 个省级 → 点名称进入地市 → 区县 → 乡镇 → 村 / 社区 → 该村下的**小区**。地图同步飞行到对应范围（小区与村同屏，地图仍停留在所属区县），面包屑可随时回跳。
2. **地图式探索**：在球体上点任意国家、在中国视图点任意省/市/区县 → 底部弹出选中卡片 → 盖章 / 填日期备注 / 或「深入下级」。地图单击只「选中」，不改变侧栏上下文；下钻由卡片按钮或侧栏列表触发——避免误触丢失当前列表位置。
3. **搜索直达**：`/` 聚焦搜索，输入汉字或拼音（如 `xihu`、`dongguan`、`japan`）→ 回车直达目标层级并高亮；已录入的小区也参与本地检索（汉字匹配）。
4. **小区录入**：在村 / 社区页点「＋ 新增小区」→ 弹窗填写「小区档案」→「保存并盖章」或「仅保存」。选中小区卡片可「盖章 / 撤销」「编辑资料（含删除）」并补日期备注。
5. **设置**：左栏页脚「设置」→ 偏好弹窗，改动即生效并自动保存；「恢复默认」一键还原。含底图样式、启动视图、置顶、印章动效、区划边界叠加、每日一次自动更新与离线底图下载。
6. **基层边界与境外层级**：进入区县及以下可叠加乡镇 / 街道、村 / 社区边界并点击选中；境外国家可下钻到可用的一级行政区（Admin-1）列表与地图面。

**盖章三态**（列表圆钮 & 卡片按钮一致的语义）：

| 状态 | 含义 | 视觉 |
| --- | --- | --- |
| 未盖章 | 无自身及上下级足迹 | 空心墨圈，悬停泛朱砂 |
| 已盖章（exact） | 该节点本身有足迹记录 | 朱砂实心圆 + 白勾 |
| 随上下级点亮（inherited） | 自身未盖章，但下级有足迹（上卷）或上级已盖章 | 朱砂虚线圆 + 淡色勾 |

> 圆钮永远只切换「自身」的盖章状态；`inherited` 状态下点一下会追加一条本级足迹（升级为 exact），再点一下撤销回 inherited。

---

## 3. 层级与数据粒度（核心矩阵）

**key 规则**：前缀 + 代码 —— `c:CHN`（ISO3）、`r:JPN:3501`（境外一级 = `r:` + ISO3 + `:` + Natural Earth adm1_code 去前缀）、`p:33`（省 2 位）、`m:3301`（地市 4 位）、`a:330106`（区县 6 位）、`s:330106002`（乡镇 9 位）、`v:330106002051`（村 12 位）、`x:330106002051:lc3k9a2f`（小区 = `x:` + 所属村 12 位代码 + 本地生成短 id）。中国各级代码统一取国家统计局 12 位统计用区划代码前缀；小区与境外一级不在中国行政代码体系内，后者按 Natural Earth 编码。

| 层级 | key | 节点数 | 数据粒度 | 地图呈现 | 数据来源 |
| --- | --- | ---: | --- | --- | --- |
| 全球 · 国家 / 地区 | `c:ISO3` | 247 | **面**（Natural Earth 110m 简化国界，176 个边界要素，小岛国仅列表可盖章） | 球体投影，已到访国家朱砂平涂 | world-atlas + world-countries |
| 境外 · 一级行政区 | `r:ISO3:adm1` | 4,413（229 国） | **面**（Natural Earth 10m Admin-1，简化后按国拆分） | 进入国家后按区划着色；已访朱砂，选中高亮 | Natural Earth 10m Admin-1 |
| 中国 · 省级 | `p:NN` | 34（31 省区市 + 港澳台） | **面**（省级边界，抽稀） | 平面投影，四层着色 | DataV.GeoAtlas + china-division |
| 中国 · 地市 | `m:NNNN` | 362（337 统计局口径 + 25 港澳台合成） | **面**（地市边界，33 个省级下级文件） | 同上 | 同上 |
| 中国 · 区县 | `a:NNNNNN` | 3,361（2,978 大陆 + 383 港澳台合成） | **面**（区县边界，329 个地市下级文件，2,728 个要素） | 地图最细着色层 | 同上 |
| 中国 · 乡镇 / 街道 | `s:NNNNNNNNN` | 41,352 | **名录** + 可选边界包：名录全量；边界仅内置杭州市域 163 个 | 进入区县且图层开启时叠加边界、标签，可点击选中；未收录区县仅定位到区县 | china-division + map.ruiduobao.com |
| 中国 · 村 / 社区 | `v:NNNNNNNNNNNN` | 620,573 | **名录** + 可选边界包：名录全量；内置杭州市域 2,442 个村界（村级点位生成的 Voronoi 示意界） | 同上（村界在乡镇界内裁剪，虚线青色） | china-division + map.ruiduobao.com |
| 小区（村 / 社区下） | `x:村代码:本地id` | 本机自录 | **名录（自录）**：名称 + 类别 / 建成年份 / 户数 / 详细地址 / 开发商·物业；无边界、无坐标 | 不绘制；选中时高亮所属区县；卡片展示基础字段 | 用户在本机录入，`localStorage` 持久化 |

**口径说明**

- **直辖市的特殊处理**：北京（11）、天津（12）、上海（31）、重庆（50）在统计局代码里把区县挂在「市辖区 / 县」桶下。产品层去掉中间地市层：省级节点的下级直接是区县（重庆 38 个、其余各 16 个），因此直辖市不占「地市」计数。
- **省直辖县级行政区划**（4190 河南 / 4290 湖北 / 4690 海南 / 6590 新疆）：保留为「地市」节点（名称即「省直辖县级行政区划」），其下级为仙桃、济源、石河子等县级单位。地图上这些县级市各有独立多边形，按区县层着色，不参与地市层高亮。
- **不设区的地级市**（东莞 4419、中山 4420、儋州 4604）：无区县层，乡镇/街道直接列在地市之下（统计用区划代码形如 `441900003`）。嘉峪关（6202）在统计局数据中保留一个「嘉峪关市」县级单位，按普通地市处理。
- **港澳台**：不进入「国家」清单；其边界并入世界视图中的中国要素。目录来自 `china-division` 的 `HK-MO-TW.json`：香港 3 地区 / 18 区，澳门 2 区域 / 7 堂区，台湾 20 市县 / 358 乡镇市区。这些下级节点使用合成代码（如 `m:8101`、`a:810101`），无边界多边形，盖章只点亮省级面。
- **地图精度与名录精度分离**：界面用「面数据 / 名录级」标签和探索页顶部提示明示当前列表的粒度；名录级行额外带 `名录` 小标。统计上名录级同样计入「已点亮」，并沿着归属链上卷（村 → 乡镇 → 区县 → 地市 → 省级 → 国家）。
- **上卷规则**（`fullChain`）：`x → v → s → a → m → p → c:CHN`（小区从所属村 / 社区起算）；其中直辖市跳过 `m`、省直辖县跳过 `m`、不设区市跳过 `a`。任一节点被盖章，其所有上级自动点亮；`exact` 只记录盖章节点本身。给小区的盖章会同时点亮所属村 / 社区、乡镇、区县、地市、省与中国。

**统计口径**：左栏「已点亮」= 点亮集合中该层级的去重节点数（含上卷带来的点亮）。例：只盖了一个村，则国家、省级、地市、区县、乡镇、村各 +1。

### 3.1 小区（本地自录实体）

没有全国性公开小区名录，因此「小区」不是打包数据，而是**用户在本机创建的持久化实体**：

```ts
interface Xiaoqu {
  key: string;          // x:村代码:本地id，如 x:330106002051:lc3k9a2f
  villageCode: string;  // 所属村 / 社区 12 位代码
  villageName: string;
  villagePath: string;  // 所属村 / 社区的完整路径（含自身），如 中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区
  name: string;         // 小区名称（必填，≤ 60 字）
  category?: string;    // 住宅小区 / 商住公寓 / 安置小区 / 别墅区 / 其他
  builtYear?: string;   // 建成年份，4 位年份
  households?: number;  // 户数
  address?: string;     // 详细地址（≤ 120 字）
  developer?: string;   // 开发商 / 物业
  createdAt: number; updatedAt?: number;
}
```

- **归属与关联**：小区只能挂在村 / 社区之下（`villageCode`）。实体里冗余保存 `villageName` / `villagePath`，保证即使目录分片未加载（如刷新后直接搜索小区）也能显示完整归属路径。
- **名册同步**：`syncXiaoquRegistry` 在启动、新增、改名、删除、导入、清空时把小区写入 / 移出内存名册，并由 `villagePath` 反推注册村 / 街道 / 区县 / 地市，保证面包屑、卡片、盖章名称、搜索路径完整。
- **录入**：村 / 社区上下文（探索页）→「＋ 新增小区」→ 弹窗（名称必填；年份 4 位、户数 ≤ 6 位数字校验）→「保存并盖章」（建实体 + 写足迹 + 印章动效）或「仅保存」。新增后自动进入该小区上下文：侧栏面包屑追加小区、地图定位所属区县、底部卡片展示字段。
- **展示**：列表行 = 小区名称 + 副标题（`类别 · 年份 年建 · 户数 户`，都空时退化为地址）+ 金色 `小区` 标 + 三态盖章圆钮；卡片 = 级别 / 「本地自录 · 无边界」/ 名称 / 所属路径 / 字段表（类别、建成年份、户数、详细地址、开发商·物业，空值不显示）/ 盖章、编辑资料、日期、备注。统计条第三行显示「小区 n」（已盖章数；录入未盖章时附「/ 已录 m」）。
- **编辑与删除**：卡片「编辑资料」或足迹列表的「编辑资料」打开同一弹窗（预填）；改名会同步更新已有足迹快照的 `name`；删除会同时移除小区实体与其盖章足迹，并回到所属村 / 社区上下文。
- **导入导出**：导出 `version: 2` 增加 `xiaoqu` 数组；导入兼容 v1（无 `xiaoqu`）与裸 `visits` 数组，先导入小区再导入足迹；非法 key / 空名称的小区被丢弃。
- **打包的示例**：演示数据含 2 个小区（上保社区下的「北山雅苑」「湖畔公寓」）并已盖章；其他村 / 社区进入后展示空态与「＋ 录入第一个小区」。


### 3.2 地域介绍

`public/data/intros.json` 是按节点 key 索引的人工整理简介，覆盖 104 个重点地区（中国、34 个省级行政区、28 个地市、12 个区县、29 个国家），约 60 KB。每条固定四栏，每栏 35–60 字，笔法与全站图志一致，只写该地区的底色，不重复统计数字、行政路径、坐标或地图地标清单：

```ts
interface RegionIntro {
  geo: string;        // 地理位置
  history: string;    // 历史文化
  resources: string;  // 特色资源
  culture: string;    // 人文风貌
}
```

- **加载**：`loadIntros()` 在启动时并入 `useBootStore.intros`（只读，不写入 localStorage，不参与导出导入）；`RegionIntro` 组件按 key 取用，未收录的节点直接返回 null，不渲染空占位。
- **展示位置与去重**：
  - 探索页（`Explorer`）：当前上下文节点为国家 / 省 / 市 / 县时，在计数行下方、目录列表上方展示标准版（`.region-intro`）。
  - 选中卡片（`FocusCard`）：当地图点选或搜索选中的地区并非当前上下文节点（`key !== ctxLast`）时，在操作区下方展示紧凑版（`.is-compact`）；已进入该地区时只由侧栏展示一份，同屏不重复。
  - 乡镇 / 村 / 小区不设介绍；未收录地区不显示该区块，避免空白。
- **交互**：标题行右侧「收起 / 展开」（`aria-expanded`），切换地区自动恢复展开；层级跳转后侧栏滚动回顶部（`Explorer` 监听 `ctxSig`），确保面包屑与介绍立即可见；卡片内容较长时在卡片内部滚动（`max-height: calc(100% - 56px)`）。
- **视觉**：标题前朱砂细框「志」小印；金色左边线与虚线分栏，栏目标签宋体金色，正文 `12.5px / 1.78` 行高、两端对齐；紧凑版字号降一档并收窄栏宽，保持纸面阅读感与既有弹窗 / 卡片体系一致。
- **维护**：该文件与 `pois.json` 同为项目自带静态内容，`prepare-data` 不重写；新增条目只需在 JSON 中按对应节点 key（`c:ISO3` / `p:NN` / `m:NNNN` / `a:NNNNNN`）补充四项文案。

### 3.3 基层边界叠加（乡镇 / 街道、村 / 社区）

全量 41,352 个乡镇与 620,573 个村仍以名录级入库（无全国公开免费面数据）；在已有名录基础上新增**按区县加载的边界叠加层**：

- **数据文件**：`public/data/geo/towns/{区县6位}.json`（`s:9位` → 名称 + 面）、`public/data/geo/villages/{区县6位}.json`（`v:12位` → 名称 + 面）。当前内置杭州市域 11 个区县（市）：163 个乡镇 / 街道（922 KB）、2,442 个村 / 社区边界面（1.5 MB；杭州市 13 个区县中临平区、钱塘区因来源时点较早无数据；部分新设社区无村点或面积过小未成面）。
- **生成方式**（`scripts/build-cn-subcounty.mjs`）：乡镇边界取自 map.ruiduobao.com `/vectordata/{12位乡镇代码}.gson`；村点来自该站县级批量包（`village=point`）。该站免费下载不含村级面数据，因此村界由村级点位（按街道 + 村名与统计用 12 位代码匹配）在所属乡镇多边形内做 **Voronoi 裁剪**生成示意界；未找到点位的村不生成面。仅作个人图志显示，不作为权属依据。
- **加载与渲染**：仅当上下文为区县 / 乡镇 / 村 / 小区时，用 `loadTowns / loadVillages` 按区县代码懒加载；MapView 写入 `town-bounds` / `village-bounds` 两个 GeoJSON source：
  - `town-bounds-fill`（透明命中层 0.001）、`town-bounds-line`（金色 `#8f6f36` 虚线 `[4,1.8]`，线宽 1.1→2.1）、`town-bounds-label`（Noto Sans Bold，9.2 级起，10.5→12.5px）；
  - `village-bounds-fill`、`village-bounds-line`（青色 `#2f5d57` 虚线 `[2,1.6]`，线宽 0.8→1.7）、`village-bounds-label`（10.4 级起，9.5→11.5px）。
- **按层级叠加开关**：右上地图控件新增「乡镇界」「村界」两个 `aria-pressed` 按钮（设置中「区划边界叠加」同源开关，`showTowns` / `showVillages` 持久化到设置）；图层显隐由 `boundaryCounty && 开关 && 数据非空` 共同决定，底图切换 / 每日刷新 / 样式重建时由 `styleEpoch` 重新回填。
- **拾取与选中**：地图点击优先逐层查询 `village-bounds-fill` → `town-bounds-fill` → 主图层（区县填充），命中后写入 `selectedKey`，卡片展示村 / 乡名称、路径、盖章与日期备注；全部继承既有三态盖章、上卷统计与年份备注逻辑。
- **界面文案**：探索页底部说明同步改为「已内置边界包的区县（当前为杭州市域）叠加乡镇界 / 村界；其余区县仅定位到区县一层」；乡镇 / 村详情 hint 更新为「边界按区县叠加」。

### 3.3.2 新手导览与使用说明

- **首次语言与导览**：`languageChosen=false` 时 `App` 先显示 `FirstRunLanguageDialog`（8 种语言选择，不显示导览）；选择语言写入 `languageChosen=true` 后，`settings.tourSeen` 为 false 时自动打开 `OnboardingTour`，导览全部步骤使用 `useT()` 随当前语言渲染；按目标元素 `getBoundingClientRect()` 绘制聚光高亮与固定底部卡片，共 9 步（欢迎 → 搜索 → 统计 → 探索列表 → 页签 → 地图控件 → 图例 → 页脚 → 完成）。支持跳过 / 上一步 / 下一步 / 方向键 / Esc；跳过或完成写入 `tourSeen=true`，之后仅可从设置手动重开。
- **使用说明**：`SettingsDialog` 新增「使用说明」区块（简介摘要 + 打开使用说明 + 重新查看新手导览）；`GuideDialog` 展示 7 节完整文档（快速开始、搜索与导航、盖章足迹统计、地图与图层、设置、数据保存与备份、常见问题），中英文词表完整接入 i18n。

### 3.3.2 新手导览与使用说明

- **首次语言与导览**：`languageChosen=false` 时 `App` 先显示 `FirstRunLanguageDialog`（8 种语言选择，不显示导览）；选择语言写入 `languageChosen=true` 后，`settings.tourSeen` 为 false 时自动打开 `OnboardingTour`，导览全部步骤使用 `useT()` 随当前语言渲染；按目标元素 `getBoundingClientRect()` 绘制聚光高亮与固定底部卡片，共 9 步（欢迎 → 搜索 → 统计 → 探索列表 → 页签 → 地图控件 → 图例 → 页脚 → 完成）。支持跳过 / 上一步 / 下一步 / 方向键 / Esc；跳过或完成写入 `tourSeen=true`，之后仅可从设置手动重开。
- **使用说明**：`SettingsDialog` 新增「使用说明」区块（简介摘要 + 打开使用说明 + 重新查看新手导览）；`GuideDialog` 展示 7 节完整文档（快速开始、搜索与导航、盖章足迹统计、地图与图层、设置、数据保存与备份、常见问题），中英文词表完整接入 i18n。

### 3.3.1 界面语言（i18n）

- **设置项**：`settings.language: 'zh' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de'`（默认 `zh`，随 `xingji.settings.v1` 持久化；v3 增 `language`、v4 增 `tourSeen`、v5 增 `languageChosen`）。首次启动（`languageChosen=false`）先显示语言选择 `FirstRunLanguageDialog`，选择后写入语言与标记，再自动进入对应语言的新手导览。设置页「界面语言」单选 8 种语言，切换只更新设置状态，不卸载页面或弹窗，因此上下文、选中项、输入内容保持不变。
- **机制**：`src/lib/i18n.ts` 提供 `translate(lang, zh, vars)` / `t()` / `useT()` / `useLang()` / `localizeName()` / `localeTag()`；词表 `src/lib/locales/{en,zhTW,ja,ko,es,fr,de}.ts` 以简体中文源文案为 key，缺 key 或变量直接回退中文源文案（默认语言回退）。组件通过 `useT()` 订阅语言设置，切换后同步重渲染全部文案、按钮、提示、列表、aria/title 与日期/数字格式。
- **名称与地图**：国家名称使用 `world/countries.json` 的 `zh/en`；境外一级用 `n/e`；聚落 / 湖泊 / 国家标注用 `n/e`（缺 `e` 回退 `zh`）；`MapView` 在 `language` 变化或底图重载时更新标注层 `text-field` 表达式（英文 `coalesce(get e, get n)`，中文 `get n`），不重建地图。中文省 / 市 / 县 / 乡镇 / 村与 POI 名称为数据内容，非中文语言优先取英文名，缺失时回退中文；地域介绍正文由 `public/data/intros.en.json`（104 条全量英文译文）按当前语言选取，简体中文 / 繁體中文取中文源，其余语言取英文，缺失条目或字段逐个回退中文 `intros.json`。

### 3.3.2 新手导览与使用说明

- **首次语言与导览**：`languageChosen=false` 时 `App` 先显示 `FirstRunLanguageDialog`（8 种语言选择，不显示导览）；选择语言写入 `languageChosen=true` 后，`settings.tourSeen` 为 false 时自动打开 `OnboardingTour`，导览全部步骤使用 `useT()` 随当前语言渲染；按目标元素 `getBoundingClientRect()` 绘制聚光高亮与固定底部卡片，共 9 步（欢迎 → 搜索 → 统计 → 探索列表 → 页签 → 地图控件 → 图例 → 页脚 → 完成）。支持跳过 / 上一步 / 下一步 / 方向键 / Esc；跳过或完成写入 `tourSeen=true`，之后仅可从设置手动重开。
- **使用说明**：`SettingsDialog` 新增「使用说明」区块（简介摘要 + 打开使用说明 + 重新查看新手导览）；`GuideDialog` 展示 7 节完整文档（快速开始、搜索与导航、盖章足迹统计、地图与图层、设置、数据保存与备份、常见问题），中英文词表完整接入 i18n。

### 3.3.2 新手导览与使用说明

- **首次语言与导览**：`languageChosen=false` 时 `App` 先显示 `FirstRunLanguageDialog`（8 种语言选择，不显示导览）；选择语言写入 `languageChosen=true` 后，`settings.tourSeen` 为 false 时自动打开 `OnboardingTour`，导览全部步骤使用 `useT()` 随当前语言渲染；按目标元素 `getBoundingClientRect()` 绘制聚光高亮与固定底部卡片，共 9 步（欢迎 → 搜索 → 统计 → 探索列表 → 页签 → 地图控件 → 图例 → 页脚 → 完成）。支持跳过 / 上一步 / 下一步 / 方向键 / Esc；跳过或完成写入 `tourSeen=true`，之后仅可从设置手动重开。
- **使用说明**：`SettingsDialog` 新增「使用说明」区块（简介摘要 + 打开使用说明 + 重新查看新手导览）；`GuideDialog` 展示 7 节完整文档（快速开始、搜索与导航、盖章足迹统计、地图与图层、设置、数据保存与备份、常见问题），中英文词表完整接入 i18n。

### 3.3.1 界面语言（i18n）

- **设置项**：`settings.language: 'zh' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de'`（默认 `zh`，随 `xingji.settings.v1` 持久化；v3 增 `language`、v4 增 `tourSeen`、v5 增 `languageChosen`）。首次启动（`languageChosen=false`）先显示语言选择 `FirstRunLanguageDialog`，选择后写入语言与标记，再自动进入对应语言的新手导览。设置页「界面语言」单选 8 种语言，切换只更新设置状态，不卸载页面或弹窗，因此上下文、选中项、输入内容保持不变。
- **机制**：`src/lib/i18n.ts` 提供 `translate(lang, zh, vars)` / `t()` / `useT()` / `useLang()` / `localizeName()` / `localeTag()`；词表 `src/lib/locales/{en,zhTW,ja,ko,es,fr,de}.ts` 以简体中文源文案为 key，缺 key 或变量直接回退中文源文案（默认语言回退）。组件通过 `useT()` 订阅语言设置，切换后同步重渲染全部文案、按钮、提示、列表、aria/title 与日期/数字格式。
- **名称与地图**：国家名称使用 `world/countries.json` 的 `zh/en`；境外一级用 `n/e`；聚落 / 湖泊 / 国家标注用 `n/e`（缺 `e` 回退 `zh`）；`MapView` 在 `language` 变化或底图重载时更新标注层 `text-field` 表达式（英文 `coalesce(get e, get n)`，中文 `get n`），不重建地图。中文省 / 市 / 县 / 乡镇 / 村与 POI 名称为数据内容，非中文语言优先取英文名，缺失时回退中文；地域介绍正文由 `public/data/intros.en.json`（104 条全量英文译文）按当前语言选取，简体中文 / 繁體中文取中文源，其余语言取英文，缺失条目或字段逐个回退中文 `intros.json`。

### 3.4 境外一级行政区（Admin-1）

- **数据**：Natural Earth 10m `ne_10m_admin_1_states_provinces`（4,596 要素，251 个 adm0 代码），筛出与项目 `world/countries.json` 对应的 229 国 **4,442** 个一级行政区（排除中国及已并入中国的台港澳），DP 抽稀（tol 0.0025°、minArea 0.00005、4 位小数），输出 `public/data/world-admin1/{ISO3}.json` 与 `index.json`（ISO3 → 要素数），合计 13.7 MB。要素属性：`k`（`r:ISO3:code`）、`n`（中文名，`name_zh` 优先）、`e`（英文名，非中文时）、`t`（类型）、`lr`（labelrank）、`px/py`（Natural Earth 标注点经纬度）。
- **层级规则**：`Level` 增加 `region`（一级行政区，排在国家之后）；`fullChain('r:JPN:…') = [r:…, c:JPN]`；`ctxPathFor` 返回 `[c:JPN, r:…]`；`loadAdmin1Index()` 随启动加载（小索引），世界列表对 `index[iso3] > 0` 的国家启用 `canDrill`，点击进入国家上下文。
- **按需加载与展示**：进入有数据的外国国家时，`Explorer` 用 `loadAdmin1(iso3)` 拉取该国文件并注册名册（所属路径为国家名），列出各行（名称 + 英文名 + 三态盖章圆钮）；`MapView` 同步加载并把 source `admin1` 写入领土层，`layerMode='admin1'` 时显示 `admin1-fill` / `admin1-line`（复用足迹着色 + 选中高亮，线宽随缩放 0.45→1.3）与 `admin1-label`（取 `px/py` 标注点，3.1 级起，按 `lr` 排优先级）；境外国家继续保持球体投影，仅中国语境切平面。
- **盖章与统计**：`FocusCard` 支持境外一级的盖章、日期与备注；给一级行政区盖章会经 `fullChain` 自动点亮其所属国家；左侧统计第三行在存在时显示「境外一级 n」。境外一级本身不提供下级（无 Admin-2）；没有 Admin-1 数据的国家退回原有国家级单行卡片。
- **搜索**：境外一级暂不写入启动搜索索引（保持启动包体小）；可通过国家名进入后在列表浏览。

---

## 4. 地图渲染方案

- **引擎**：MapLibre GL JS v6（独立模块 Worker，通过 `setWorkerUrl(workerUrl)` 显式指定，避免打包器改写 `import.meta.url`）。
- **底图**：默认 OpenFreeMap `positron`，可在设置里切换 `liberty` / `bright` / `paper`（纸面离线）或失败回退；样式 JSON 7 秒超时即回退内置纯色纸面——此时边界、着色、交互全部照常，仅缺底图文字。切换底图通过 `setStyle` 后重装足迹图层并回填状态，足迹不丢失。
- **投影**：世界视图 / 境外国家视图用 `globe` 球体；进入中国后切 `mercator` 以换取边界清晰度与稳定的 `fitBounds`。
- **主要 source 与图层**：

| source | 数据 | 何时可见（`layerMode`） |
| --- | --- | --- |
| `world` | 全球国家面 10m（`promoteId: 'k'`，world-atlas countries-10m） | `world`：世界视图或选中境外国家 |
| `cnprov` | 中国 34 省级面（含九段线等无 `k` 附属要素，仅描线） | `prov`：中国总览，或下级边界文件缺失时（如台湾）兜底 |
| `pref` | 当前省级下级（地市；直辖市为区县） | `pref`：进入某省 / 直辖市 |
| `county` | 当前地市下级（区县） | `county`：进入某地市或区县 |
| `terrain-dem` | AWS Terrain Tiles（terrarium，0–12 级） | 非纸面且在线时安装；`terrain-hillshade` 插在底图首个 symbol 层之前，不压底图文字 |
| `rivers` / `lakes` | Natural Earth 10m 河流（1,218 条，rank≤8）/ 湖泊（698 个，rank≤7，中文名优先） | 全部视图常显；河流分 major/mid/minor 三级线宽与缩放门槛，湖泊分级描边；`lake/river-label-*` 名称标注（4 级起） |
| `roads` | Natural Earth 10m 主要公路（按国拆分 `world-roads/{ISO3}.json`，177 国 43,089 条） | 境外国家 / 一级上下文且数据加载后：`road-casing` / `road-major`（r≤5，4.2+）/ `road-secondary`（r6–7，5.4+）/ `road-local`（r≥8，6.8+）/ `road-label`（6.8+） |
| `places` | Natural Earth 10m 聚落（按国拆分 `world-places/{ISO3}.json`，216 国 7,297 处） | 境外国家 / 一级上下文且数据加载后：tier0 首都/巨城（2.2+，粗体）/ tier1 区域中心（3.8+）/ tier2 一般城镇（5.3+），圆点 + 避让中文名 |
| `country-labels` | Natural Earth 10m populated places 的国家标注锚点（`world/country-labels.json`，216 国，按面积 `w` 排序） | 非中国语境：`country-label` 大国（面积≥20 万 km²，0.9–6.2 级粗体）/ `country-label-minor` 小国（3.2–6.4 级） |
| `pois` | 72 处地标 / 名胜（本地 `pois.json`） | 三级缩放：tier0 世界级 1.3+、tier1 国家级 2.8+、tier2 地方级 5.2+ |
| `labels` | 已点亮省 / 市 / 区县注记点（React 按 `lit` + `centers.json` 生成） | 省 3.2+（粗体 11.5→14.5px）、市 5.2+、县 7.6+ |
| `world`（附加层） | 同 `world` source | `china-border-line`：中国视图下加粗国界描边 |
| `admin1` / `admin1-points` | 当前境外国家的一级行政区边界（`world-admin1/{ISO3}.json`）与标注点 | 境外国家 / 一级上下文：`admin1-fill` + `admin1-line` + `admin1-label` |
| `town-bounds` | 当前区县的乡镇 / 街道边界（内置杭州市域） | 区县及以下且 `showTowns`：填充命中层 + 金色虚线 + 乡镇标签 |
| `village-bounds` | 当前区县的村 / 社区边界（Voronoi 示意界） | 区县及以下且 `showVillages`：填充命中层 + 青色虚线 + 村标签 |

**同一时刻只显示最细一层填充**，其余层只保留外轮廓线；切换靠 `setLayoutProperty('visibility')`，不使用叠色，避免半透明叠加失真。

**要素状态**（`setFeatureState` + `promoteId: 'k'`）：

- `v`（visited）：`fill-opacity` 0.80（选中且已访 0.90）；`line-color` 深朱砂 `#8e2a1b`，线宽 1.15。
- `s`（selected）：未访时 `fill-opacity` 0.17（淡朱砂示范围），`line-color` 深朱砂，线宽 2.4。
- 未访未选：填充 0，线 `#6d6453` 0.5 透明、线宽 0.6。
- **选中高亮规则**：仅精确匹配；若选中的是乡镇 / 村 / 小区，则回溯高亮其所属区县（或地市，针对不设区市），因为地图最细只画到区县。不再把「选中的省 / 市」扩散到所有子要素，避免未访子要素被误读为已访。小区与所属村落在同一区县镜头签名下，二者间切换不会重复飞行。
- **点击拾取**：只查询当前 `layerMode` 对应的顶层填充层，杜绝下层要素穿透误选。
- 每次 `setData` 与地图 `idle` 都会重放一次全量要素状态，规避「状态先于要素到达」的时序问题。

**镜头策略**（每个上下文只飞行一次，`geoLoading` 期间等待）：

| 上下文 | 投影 | 包围盒 |
| --- | --- | --- |
| 世界 | globe | 缓动回 `[18,24] z1.55` |
| 境外国家 | globe | 该国 10m 边界要素 `fitBounds`（有 Admin-1 时 padding 44），`maxZoom 5.2` |
| 境外一级 `r:` | globe | 该一级行政区边界要素 `fitBounds`（兜底国家边界），`maxZoom 7.2` |
| `c:CHN` | mercator | 中国省级面并集（不含九段线），`maxZoom 4.2` |
| 省 `p` | mercator | 该省下级边界并集 → 兜底省级面，`maxZoom 7.4` |
| 市 `m` | mercator | 区县并集 → 兜底地市面，`maxZoom 8.4` |
| 区县 `a` | mercator | 区县面（区县图层 → 兜底 `pref` 单要素），`maxZoom 9.9` |
| 乡镇 / 村 | mercator | 所属区县面，`maxZoom 10.3`；同一区县内连续下钻不重复飞行 |

**半径与抽稀**：DataV 原始数据先做 GCJ-02 → WGS-84 坐标转换（与 OSM 底图对齐），再做 Douglas–Peucker 抽稀并保留 4 位小数——省级 `tol 0.002 / minArea 0.0004`、地市 `0.0015 / 0.00015`、区县 `0.0015 / 0.00008`。中心点（用于 `fitBounds` 兜底与排序无关）同转为 WGS-84。

---

### 4.1 地图细节层、注记与制图控件

**细节层（全部叠加在「足迹填充层」之下或之上，不改变既有范围与风格）**

- **道路 / 街巷**：沿用底图矢量层（OpenFreeMap positron 等样式自带 8 个水系 / 道路类图层），不重复打包；切换底图（liberty / bright）时道路层级自动更丰富。
- **水系**：Natural Earth 50m 河流（scalerank ≤ 5，254 条）与湖泊（scalerank ≤ 4，360 个），坐标两位小数去重简化，打包 `geo/water.json`（约 0.5 MB）；河流线 `#6a93a6` 0.62 不透明、随缩放加粗，湖泊填充 `#b9d5e0` 0.78 + 细描边。
- **地形地貌**：AWS Terrain Tiles（terrarium）作为 `raster-dem`，`hillshade` 层 `exaggeration 0.3`、暖色阴影 / 高光（`#6d5b43 / #fdf8ec`）；仅在非 `paper` 且在线时安装，纸面 / 离线自动跳过。放置于底图首个符号层之前，保证底图文字在最上层。
- **区域边界**：省 / 市 / 县三级边界沿用原有 `cnprov / pref / county` 线层（抽稀后为面数据同源）；新增 `china-border-line` 由中国要素国界加粗描边（0.9→2.2px），中国视图常显，世界视图隐藏。
- **地标 / 兴趣点**：`pois.json` 72 条（WGS-84 近似坐标），三类配色 —— 人文地标 `#9a4a2c`、自然名胜 `#2f6b5e`、历史古迹 `#8a672c`，圆点纸色描边 + 径向文字标签（`text-variable-anchor` + `text-radial-offset 0.85`，随碰撞自动改放上下左右）。三级缩放：tier0（14 个世界级图标，1.3 起）/ tier1（35 个国家级，2.8 起）/ tier2（23 个地方级，5.2 起）；`symbol-sort-key = tier`，低层级优先占位。圆点半径 1.9→4.6px。
- **地点名称（主干 + 补强）**：底图自带地点文字不重复造；额外为**已点亮**省 / 市 / 区县生成注记点（`centers.json` 3,237 个中心点），三级字号与优先级：省（Noto Sans Bold 11.5→14.5px，3.2 级起）、市（10.5→12.5px，5.2 级起）、县（10→11.5px，7.6 级起）。因注记点都落在朱砂填充面上，文字用米白 `#fff7ea / #fff4e2 / #fff1dc` + 深朱砂描边 `#7a2318` 1.25px，保证红底高对比；全部启用 `text-optional`、`text-padding 2`、`text-max-width 8`，与底图标注及彼此碰撞时自动让位（MapLibre 全局 symbol 碰撞索引）。
- **注记排布与避让**：层级顺序 symbol-sort-key（省 1 < 市 2 < 县 3）与 POI（tier）统一参与碰撞；POI 标签径向锚点可四向换位；`labels` 源仅包含点亮节点，避免与底图既有注记重复叠加；`paper` 回退样式补 `glyphs` 地址，使离线底图（在线字形时）仍可渲染注记。

**制图控件**

- **比例尺**：MapLibre `ScaleControl`（公制，maxWidth 110）置于左下，纸面胶囊样式，随缩放显示 5 km / 500 km / 2000 km 等。
- **指北针**：右上控件组新增圆形指北针（红线北针 + 描边南针），`dragRotate: true` 允许右键拖动旋转；`rotate` 事件实时驱动 `bearing` 与 SVG `rotate(-bearing)`；标题与 `aria-label` 显示当前朝向；点击 `easeTo({bearing:0,pitch:0})` 回正北；所有层级跳转的 `fitBounds / easeTo` 带 `bearing: 0`，导航后自动回正。
- **图例**：左上两行纸面图例 —— 已到访 / 未到访、三类 POI 圆点、水系线、地形晕渲斜纹；第二行来源注记（底图 OpenFreeMap · 水系 / 国界 Natural Earth · 地形 AWS Terrain · 边界 DataV.GeoAtlas）。≤1380px 隐藏来源行、只留符号行。
- **归因**：水系 / 地形 source 自带 attribution，MapLibre 紧凑归因条自动合并展示。

**性能与降级**

- 细节层全部复用 `installOverlays`（底图切换 / 自动刷新时随样式重建；`setStyleEpoch` 触发 `labels` 回填）；地形安装包 try/catch，离线或样式不支持时静默跳过；`labels` 数据量 = 点亮节点数（演示数据 60+），无全量 62 万村注记压力。
- 离线场景：底图 / 地形 / 字形请求失败仅缺对应视觉，其余（水系本地、POI 本地、边界、交互）不受影响。


### 4.2 离线底图与地图资源读取

- **协议改写**：所有 OpenFreeMap 样式在进入 MapLibre 前由 `rewriteStyleToOffline` 改写：`glyphs`、`sprite`、source `url`（TileJSON）以及 `tiles` 模板由 `https://tiles.openfreemap.org/…` 改为 `ofm://tiles.openfreemap.org/…`；TileJSON 响应中的 `tiles` 也同步改写为 `ofm://`。
- **自定义协议处理**（`src/lib/offline.ts`）：`ensureOfflineProtocol()` 调用 MapLibre `addProtocol('ofm', …)`；对每个请求先 `caches.open('xingji-basemap-v1').match(原 https URL)`，命中即按请求类型返回（`arrayBuffer` / JSON / `ImageBitmap`）；未命中且在线则回退网络，离线则抛出「离线底图读取失败」。Worker 中的 `ofm://` 请求按 MapLibre 协议回传到主线程处理。
- **样式读取**：`fetchStyleSmart(url, fresh)` —— 普通加载优先缓存，无缓存联网取并仅在有离线包时回写；每日更新 `fresh=true` 强制 `cache:'no-store'` 取最新样式，网络失败返回 `null`（不写日期，下个触发点重试）；离线或失败且无缓存时 MapView 回退内置纸面 `FALLBACK_STYLE`（glyphs 同样走 `ofm://`）。
- **离线包生成**：设置 → 离线底图，选择范围（当前视野 / 中国 / 世界）与细节（概览 / 标准 / 细致；按范围确定 zoom 区间，瓦片数上限 1600），预估显示瓦片数与体积（按缩放级分档估算）。下载步骤：
  1. 取当前底图样式（`BASEMAP_STYLE_URL[basemap]`）与 `https://tiles.openfreemap.org/planet` TileJSON，写入缓存；
  2. 缓存雪碧图 4 件（`.json/.png/@2x.json/@2x.png`）与 3 套字体的 ASCII 字形（0–255）；
  3. 按 bbox + zoom 展开 `(z,x,y)`，用 TileJSON 的版本化模板并发 6 路抓取 `.pbf` 写入缓存（404 跳过、失败重试一次，统计成功数 / 字节 / 失败数 / 进度）；
  4. 完成后写清单 `localStorage['xingji.offline.pack.v1']`（范围、zoom、瓦片数、字节、更新时间等）。
  支持取消（AbortController，已写入缓存保留）与删除（`caches.delete` + 清空清单）；弹窗内实时进度条、离线 / 在线按钮禁用与错误提示。
- **离线浏览**：安装离线包后断网，切换底图或重载样式时读取缓存中的样式、TileJSON、雪碧图与实际下载过的瓦片，底图在无网络下照常绘制；未下载范围 / 细节的瓦片缺失，中文标注因只缓存 ASCII 字形可能缺省；地形晕渲未纳入离线包（在线时正常，离线自动跳过）。
- **每日自动更新（替代原间隔刷新）**：`refreshEnabled` 开启后，`MapView` 在就绪、每分钟定时器与 `online` 事件三个时机尝试执行；仅当 `navigator.onLine` 且 `refreshLastDate !== 本地今日` 时联网拉取最新底图样式（`fresh=true`），更新缓存样式（若有离线包）并 `setStyle` 重绘，然后写入 `refreshLastDate / refreshLastAt`。当天已执行后同日再联网 / 重开页面都不重复；跨到次日后的首个联网时机再执行。纸面底图无需下载，直接记当日完成。运行态次数由 `useRefreshStatus` 统计（不持久化）。

---

## 5. 数据管线

```
npm run prepare-data          →  scripts/prepare-data.mjs          →  public/data/   (36 MB)
npm run prepare-world-admin1  →  scripts/prepare-world-admin1.mjs  →  public/data/world-admin1/ (13.7 MB)
npm run prepare-world-detail →  scripts/prepare-world-detail.mjs →  public/data/geo/{world,water,roads}.json + world-places/ + world-roads/ + world/country-labels.json
npm run build-cn-subcounty    →  scripts/build-cn-subcounty.mjs    →  public/data/geo/towns|villages/ (2.4 MB)
  输入：china-division（npm，五级区划 2023）
        DataV.GeoAtlas（缓存于 .cache/datav，缺失自动下载）
        world-atlas countries-110m + world-countries
```

产物结构：

| 路径 | 内容 | 大小 |
| --- | --- | ---: |
| `meta.json` | 总量、特殊结构清单（直辖市 / 省直辖桶 / 不设区市 / 合成省）、数据来源 | 1 KB |
| `regions/provinces.json` | 34 省级：代码、名称、WGS-84 中心、是否直辖市、各级计数 | 5 KB |
| `regions/cities/{省2位}.json` | 30 个省的 337 个地市节点（含计数与中心） | 40 KB |
| `regions/chunks/{key}.json` | 按需分片（366 个）：地市→区县→街道→村的压缩名册。`areas[].s` 为 `[街道后缀3位, 名称, [[村后缀3位, 名称]…]]`，完整代码由父级代码拼接（如 `330106` + `002` + `051`） | 21 MB |
| `geo/world.json` | 世界国家边界 10m（world-atlas countries-10m，DP 0.0018°，台港澳并入中国） | 7.5 MB |
| `geo/china-provinces.json` | 省级边界 35 要素（含九段线附属要素） | 460 KB |
| `geo/prefectures/{省6位}.json` | 33 个省级下级边界 | 2.9 MB |
| `geo/counties/{市6位}.json` | 329 个地市下级边界（区县） | 12 MB |
| `search-index.json` | 4,001 条检索条目：国家 / 省 / 市 / 区县，含全拼 + 首字母 + 权重 | 364 KB |
| `regions/centers.json` | 3,237 个注记中心点（省 34 / 地市 333 / 区县 2,870，WGS-84），供已点亮区域注记 | 80 KB |
| `geo/water.json` | Natural Earth 10m 河流 1,218 条 + 湖泊 698 个（名称、等级，DP 0.0022°） | 4.0 MB |
| `world-roads/index.json` 与 `{ISO3}.json` | Natural Earth 10m 主要公路 177 国 43,089 条（按国家拆分按需加载） | 10.3 MB |
| `world-places/index.json` 与 `{ISO3}.json` | Natural Earth 10m populated places 216 国 7,297 处聚落（中英文名 / 等级 / 人口权重） | 1.5 MB |
| `world/country-labels.json` | 216 国国家标注锚点（首都 / 首要聚落 + 面积权重） | 14 KB |
| `pois.json` | 72 处地标 / 名胜（name / cat / lng / lat / tier；tier 0–2），人工整理 | 8 KB |
| `intros.json` | 104 条地域介绍（key → geo / history / resources / culture），人工整理 | 60 KB |
| `world/countries.json` | 247 国：ISO3、数字码、中英文名、大洲、旗帜 | 28 KB |
| `world-admin1/index.json` 与 `{ISO3}.json` | 229 国 4,442 个境外一级行政区（GeoJSON，tol 0.0025 / 4 位小数） | 13.7 MB |
| `geo/towns/{区县6}.json` | 杭州市域 11 个区县（市） 163 个乡镇 / 街道边界 | 922 KB |
| `geo/villages/{区县6}.json` | 杭州市域 11 个区县（市） 2,442 个村 / 社区边界（Voronoi 示意界） | 1.5 MB |

**分片加载**：启动取 `meta`、`provinces`、`world`、两份静态边界、`search-index`、`centers`、`water`（10m）、`pois`、`intros`、`world-admin1/index.json`、`world/country-labels.json`（合计约 13 MB 未压缩，主要为 10m 国界与 10m 水系）；境外一级、聚落、道路、基层边界与区县 / 地市边界均按需拉取（`world-places/{ISO3}.json`、`world-roads/{ISO3}.json`）；进入某层级才拉 `cities/{p}.json` 或 `chunks/{key}.json` 与对应边界（几十至几百 KB）。所有加载经模块级 Promise 缓存去重，并即时写入内存名册（key → 名称 / 所属路径 / 完整路径），供卡片、面包屑、盖章使用。

**搜索排序**：匹配分（完全相等 < 前缀 < 拼音词前缀 < 前缀 / 汉字包含 < 拼音串包含）→ 权重（省级 5；直辖市/省会/计划单列/苏州/东莞 3；其他地市 2；其余区县 1；国家 2）→ 层级 → 名称长度。权重解决「`xihu` 同时命中本溪溪湖区与杭州西湖区」的问题。当前已加载分片的街道 / 村会并入本地检索（只做汉字匹配）。

**示例数据**：`scripts/gen-demo.mjs` 按真实目录校验每个代码后生成 `src/lib/demoData.ts`（62 处盖章：13 国 + 18 省区市下的区县 + 杭州西湖区北山街道 / 上保社区两级深度 + 2 个演示小区 `DEMO_XIAOQU`），仅由用户点击「载入示例足迹」时写入。

---

## 6. 存储与备份

- **持久化**：以磁盘数据文件为主、`localStorage['xingji.atlas.v1']` 为热副本 / 兜底（见 §6.3）。localStorage 里存 `visits`、`xiaoqu`、`wishlist` 与 `updatedAt`（store 版本 v3，旧版缺失字段自动补空）；`useNav` 另存收藏与最近访问（`xingji.nav.v1`，仅 key 列表）；撤销 / 重做历史 `past/future` 仅存内存不落盘。
  ```ts
  interface Visit { key: string; name: string; path: string; level: Level; date?: string; note?: string; createdAt: number }
  // 持久化状态：{ visits, xiaoqu, wishlist: Record<string, WishItem>, updatedAt }
  // WishItem: { key, name, path, level, note?, createdAt }
  ```
  `path` 为完整路径（含自身；国家为所属大洲），直接由盖章时的名册生成，导入时不依赖当时目录是否已加载。
- **导出**：`{ app: 'xingji-atlas', version: 4, updatedAt, savedAt, visits: [...], xiaoqu: [...], wishlist: [...], integrity: { algorithm, digest } }`；字段：足迹 `key/name/path/level/date?/note?/createdAt`、小区全部持久化字段、愿望 `key/name/path/level/note?/createdAt`；排序：足迹按层级 国→境外一级→省→市→县→乡镇→村→小区、同层级按 `key` 字典序，小区与愿望按 `key` 字典序；文件名 `xingji-footprints-YYYYMMDD-HHmmss.json`（本地时间，同一秒重复导出自动追加 `-2`、`-3`…）。与磁盘数据文件同构。
- **导入（设置页「数据导入 / 导出」）**：兼容 v0 裸 `visits` 数组、v1（仅 `visits`）、v2（`visits`+`xiaoqu`）、v3、v4（+`wishlist`）；先做文件级预检（仅 `.json`、非空、≤50MB、有效 JSON、app 标识），再逐条校验 key 前缀（`c/r/p/m/a/s/v/x`）、字段类型与长度；大文件分片校验并回报进度；解析后先给出预览（有效 / 无效数量与原因、文件内重复 key、相对本机的 新增 / 更新 / 未变化 / 替换移除），确认后才写入；先导小区再导足迹；合并模式同 key 以文件记录为准且重复执行幂等，替换模式整体覆盖并提示将移除的记录；空文件 / 全无效 / 无变更场景均明确提示并禁用无意义确认。原足迹页与数据页的导入导出入口已移除，避免重复。
- **清空**：二次确认（原生 `confirm`），提示先导出。
- 所有修改（盖章、撤销、日期、备注、删除、导入）即时落盘，无「保存」按钮。

---

### 6.1 偏好设置

`src/lib/settings.ts` 独立持久化（`localStorage['xingji.settings.v1']`，与足迹 / 小区数据分开；读取时逐字段校验，非法或缺失回落默认值）：

| 设置项 | 取值（默认） | 生效方式 | 落点 |
| --- | --- | --- | --- |
| `basemap` | `positron`（默认）/ `liberty` / `bright` / `paper` | **立即**：`map.setStyle(style, {diff:false})` → `style.load` 重装四个 source 与八个图层 → `styleEpoch` 自增驱动各 effect 重写边界数据、显隐、投影与要素状态；底图失败或 `paper` 回退纸面样式 | MapView |
| `homeView` | `world`（默认）/ `china` | 下次打开生效：App 就绪后首次按偏好 `navigate([c:CHN])` | App |
| `pinVisited` | `false`（默认） | 立即：Explorer 在每个分组内把已点亮（含上卷）条目稳定置顶 | Explorer |
| `sealAnimation` | `true`（默认） | 立即：关闭时盖章改走顶部简洁提示（`.mini-toast`），不播压印动画 | SealToast |
| `showTowns` | `true`（默认） | 立即：进入区县后叠加乡镇 / 街道边界（需边界包与已加载） | MapView / Explorer |
| `showVillages` | `true`（默认） | 立即：进入区县后叠加村 / 社区边界（需边界包与已加载） | MapView / Explorer |
| `refreshEnabled` | `false`（默认） | 每日一次自动更新开关；开启后按本地自然日最多执行一次 | MapView |
| `refreshLastDate` | `null`（本地日期 YYYY-MM-DD） | 执行成功后写入；当天已执行则不再重复 | MapView / SettingsDialog |
| `refreshLastAt` | `null`（时间戳） | 记录最近一次执行时间，用于显示 | SettingsDialog |

- **每日自动更新（替代原间隔刷新）**：
  - **触发条件**：仅当开关开启、`navigator.onLine === true` 且 `refreshLastDate !== 本地今日` 时执行；在就绪、`online` 事件与每分钟定时器三个时机检查（离线跳过不记日期；跨日后的首个联网时机执行）。当天成功后写入 `refreshLastDate / refreshLastAt`，同日再联网 / 重开页面都不重复；次日再按同样规则执行。原有 `refreshIntervalSec` 字段在 v2 迁移中自动丢弃。
  - **更新动作**：`fetchStyleSmart(url, {fresh:true})` 联网取最新底图样式（失败不记日期）→ 若已有离线包则更新缓存样式 → `map.setStyle(rewriteStyleToOffline(style), {diff:false})` 经 `style.load` 恢复投影、重装图层并回填数据/要素状态；镜头位置不动；纸面底图直接记当日完成。
  - **配置展示**：设置项标题「联网时自动更新地图（每日一次）」；副标题常显 `当前配置：已开启 · 每天最多自动检查并下载一次新地图或更新数据` 或已关闭；状态行显示「今日已执行（HH:MM:SS）· 当天再次联网不重复，明天再检查」/「今日尚未检查：联网后将自动检查并下载一次」/ 离线提示；运行态次数 `useRefreshStatus` 只统计本次打开。
- **入口**：左栏页脚最左「⚙ 设置」（`.foot-link`），title 提示内容范围；打开后焦点移入弹窗，`Esc` / 点遮罩 / 「完成」关闭（弹窗自行处理 Esc，全局 Esc 不抢）。
- **反馈**：即改即存（无「保存」按钮）；弹窗底部「✓ 已保存到本机」每次改动重播高亮提示；底图切换在弹窗背后实时重绘；「恢复默认」触发顶部提示 `已恢复默认设置` 并禁用自身（已是默认时）。
- **兼容**：设置 store 与足迹 store 互不依赖；旧版本地存档无需迁移，无设置键时使用默认值。


### 6.2 离线底图缓存

- **存储**：Cache Storage `xingji-basemap-v1` 存原始响应（样式、TileJSON、瓦片 `.pbf`、雪碧图、ASCII 字形）；`localStorage['xingji.offline.pack.v1']` 存离线包清单（`scope/detail/bounds/minZoom/maxZoom/tiles/bytes/failed/createdAt/updatedAt`）。清除离线包即 `caches.delete` 并清空清单。
- **读取**：MapLibre 资源一律先改写为 `ofm://` 经 `addProtocol` 查缓存，命中即用；未命中且在线回退网络；离线则报错并在 UI 中以缺失提示体现。样式加载同样缓存优先，`paper` 或异常回退内置纸面。
- **界面**：设置 → 离线底图：范围（当前视野 / 中国 / 世界）、细节（概览 / 标准 / 细致）、预估瓦片数与体积、当前离线包摘要、下载进度条（阶段、完成数/总数、字节）、取消 / 删除按钮；离线时「生成并下载」按钮禁用并提示；下载中禁用范围与细节切换。当前底图为 `paper` 时提示无需下载。
- **边界**：离线包只缓存底图资源；应用壳、行政边界、足迹数据来自本地静态文件 / localStorage；离线包不包含地形 DEM 与 CJK 字库（中文标注可能缺省），切换未缓存的底图样式会回退纸面；完整离线浏览需在联网时先生成对应范围与细节的离线包，并在同一浏览器配置下使用。



### 6.2.1 撤销 / 重做、愿望清单、收藏与时间线

- **撤销 / 重做**：`useTrips` 内存历史栈 `past / future`（最多 40 步），所有写操作（盖章、改日期备注、小区增删改、愿望切换、导入、示例、清空）先 `pushHistory`；连续输入（`visit:<key>` / `xq:<key>`）900ms 内合并为一步。`undo()` / `redo()` 回放快照并恢复小区名册；外部载入（文件 / 导入 / 历史恢复）调用 `resetTripHistory()` 清空。全局快捷键 `Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`、`Ctrl+Y`（输入框内跳过）；侧栏 ↶ / ↷ 按钮同源。持久化订阅同时监听 `wishlist` 引用，保证改动触发 `updatedAt` 与自动写盘。
- **愿望清单**：`wishlist` 独立于访问足迹存储（`WishItem`），详情卡片「☆ 想去」切换；「清空足迹」只清空 `visits` / `xiaoqu`、保留愿望清单；持久化空数据 / 新者优先判断计入 `wishlist` 数量；「清空足迹」只清空 `visits` / `xiaoqu`、保留愿望清单；持久化空数据 / 新者优先判断计入 `wishlist` 数量；地图为 5 个面图层各加一条 `wish-*` line 层（`feature-state.w` 经透明度表达式显隐——MapLibre 不允许 filter 使用 feature-state），金色虚线描边，并按 区县→地市→省→国家 回溯；导出 / 导入 / 历史版本全部纳入 v4。
- **收藏与最近访问**：`src/lib/nav.ts`（`xingji.nav.v1`）存 key 列表；`useUI.navigate / select` 自动记录最近访问（上限 8）；侧栏搜索框下方渲染快捷标签（★ 收藏 / 最近），点击经 `ctxPathFor` 恢复上下文。
- **年度回顾与成就**：`TimelineDialog`（`timelineOpen`）按年 / 月统计足迹、柱状分布、时间线分组；14 项成就由 `visits` / `lit` / `xiaoqu` / 国家大洲汇总计算；`canvas 1200×1600` 纯本地生成 PNG 海报（标题、概览、逐年 / 月度柱状图、代表性足迹、成就、页脚）并触发下载；海报文案接入 i18n（未覆盖语种回退简体中文）。
- **历史版本**：`writeSnapshot` 写入主文件前，把上一版有效主文件另存为 `xingji-atlas-hist-<updatedAt>.json`，按时间戳保留最近 10 份（依赖目录句柄 `entries()` / `removeEntry()`，不支持时静默跳过）；`listBackupHistory` / `restoreBackupHistory` 供数据面板列出与回滚，恢复时当前数据会先进入备份与历史。

### 6.3 用户数据持久化（磁盘数据文件 + 浏览器兜底）

**目标**：页面刷新、关闭重开、清理浏览器缓存 / 站点数据、换浏览器后仍能恢复用户数据；并明确纯本地 Web 的能力边界。

#### 6.3.1 持久化数据范围与字段

| 部分 | 字段 | 说明 |
| --- | --- | --- |
| 足迹 `visits` | `key`、`name`、`path`、`level`、`date?`、`note?`、`createdAt` | `key` 前缀 `c/r/p/m/a/s/v/x`；`level` 由 key 推导不信任外部值；`date` 仅接受 `YYYY-MM-DD`；`note` ≤ 500 字 |
| 小区 `xiaoqu` | `key`、`villageCode`、`villageName`、`villagePath`、`name`、`category?`、`builtYear?`、`households?`、`address?`、`developer?`、`createdAt`、`updatedAt?` | `key = x:村代码:本地id`；名称 ≤ 60、地址 ≤ 120、开发商 ≤ 60、建成年份 4 位；非法记录丢弃 |
| 元数据 | `updatedAt`（用户数据最后修改时间）、`version`、`integrity`、`savedAt` | 用于新旧比较与完整性校验，不属于业务字段 |

**不进入数据文件**（浏览器本地，清理站点数据会重置）：偏好设置（`xingji.settings.v1`）、离线底图包清单与 Cache Storage 瓦片、目录句柄所在的 IndexedDB `xingji-persist`（只存句柄）、区划 / 水系 / 地标 / 地域介绍等只读静态数据（随应用版本提供）。

#### 6.3.2 存储介质与文件格式

- **主存储**：用户选定的本地文件夹（File System Access API `showDirectoryPicker`，仅 Chromium 桌面且 https / localhost）。写入两个文件：
  - `xingji-atlas.json`：当前数据（v4，缩进 2 空格）；
  - `xingji-atlas-hist-<毫秒时间戳>.json`：历史版本，每次写入前保留上一版，最多 10 份（`HISTORY_MAX`），可在数据面板回滚；
  - `xingji-atlas.bak.json`：每次覆盖主文件前复制上一份**仍能通过解析校验**的旧主文件；损坏的主文件不会污染备份。
  - 损坏原件另存为 `xingji-atlas-corrupt-{timestamp}.json`。
- **文件结构**：
  ```json
  {
    "app": "xingji-atlas",
    "version": 3,
    "updatedAt": 1798278497000,
    "savedAt": "2026-12-26T09:48:17.000Z",
    "visits": [ { "key": "a:330106", "name": "西湖区", "path": "中国 / 浙江省 / 杭州市", "level": "county", "date": "2026-04-05", "note": "…", "createdAt": 1798278497000 } ],
    "xiaoqu": [ { "key": "x:330106002051:abc123", "villageCode": "330106002051", "villageName": "上保社区", "villagePath": "中国 / … / 上保社区", "name": "北山雅苑", "createdAt": 1798278497000 } ],
    "integrity": { "algorithm": "SHA-256", "digest": "…64 位十六进制…" }
  }
  ```
  摘要计算：对 `{app, version, updatedAt, visits, xiaoqu}` 按固定字段顺序规整、按 key 排序后 JSON 序列化再 SHA-256（`crypto.subtle` 不可用时退化 FNV-1a 并在 algorithm 标明）。
- **浏览器热副本**：`localStorage['xingji.atlas.v1']`（zustand persist v2，`{state:{visits,xiaoqu,updatedAt},version:2}`），每次改动同步写入；读取失败 / 损坏不影响启动。使用 `createSafeJSONStorage`（`src/lib/safeStorage.ts`）统一捕获读写异常、配额错误与 JSON 解析失败。
- **目录句柄**：`IndexedDB xingji-persist / handles / dataDir` 只保存 `FileSystemDirectoryHandle`；刷新 / 重开自动取回并检查权限。若 IndexedDB 不可用，则本次会话仍可写文件夹，但下次需重新绑定（状态栏标「仅本次会话」）。

#### 6.3.3 初始化读取顺序

模块加载：zustand persist 先从 localStorage 同步恢复，并在 `merge` 中逐条校验；随后 `initPersistence()`（App 启动时与 `boot()` 并行调用）：

1. 无 `showDirectoryPicker`：`fileState='unsupported'`，仅用 localStorage + 手动导出 / 导入。
2. 未绑定句柄：`fileState='unbound'`，沿用 localStorage 数据。
3. 有句柄：`queryPermission({mode:'readwrite'})`：
   - `granted` → 读取值文件并比较（下述规则）；
   - `prompt` / `denied` → `fileState='needs-permission'`，保留本机数据，横幅提示点击一次「授权并恢复」。
4. 目录无数据文件：把当前本机数据（含空数据）写入新建 `xingji-atlas.json`，来源记 `local`。
5. 目录有有效文件：
   - **自动恢复**：文件与本机都有数据时比较 `updatedAt`（新者优先，相等以文件为准）；仅文件有数据而本机为空时载入文件；本机较新则把本机写回文件。载入文件会同时更新 store、小区名册与 localStorage 热副本。
   - **手动绑定 / 重新读取**：以文件内容为准（用户显式选择该文件夹 / 要求读取）；若文件为空而本机有数据，则写回本机数据。
6. 文件损坏 → 自动尝试备份（见 6.3.6）。

#### 6.3.4 增删改更新规则

- 触发范围：盖章 / 撤销、日期 / 备注修改、小区新增 / 编辑 / 删除、导入合并 / 替换、载入示例、清空等任何导致 `visits` 或 `xiaoqu` 引用变化的操作。
- `useTrips.subscribe` 检测到变化后：先补写 `updatedAt = Date.now()`（写回 localStorage），置 `dirty=true`，350ms 防抖后调用 `saveToBoundFolderNow()`。页面 `visibilitychange → hidden` 与 `pagehide` 时立即冲刷未写入改动。
- 写入串行队列（`saveChain`）避免并发写；每次写：读取旧主文件 → 若旧文件可解析校验则写入 `.bak` → 用 `createWritable()` 写临时文件后原子替换主文件 → 更新 `lastSavedAt` / `dirty`。保存过程中再有修改不会丢失：写完后比较当前 `updatedAt` 与落盘 `updatedAt`，仍不一致则保持 `dirty` 并再调度一次。
- 从文件载入 / 导入替换时使用 `applyingRemote` 标志抑制自动保存回环；替换导入把 `updatedAt` 提升为当前时间，使其成为最新。
- 未绑定 / 不支持 / 待授权 / 损坏暂停时：仍同步写 localStorage；有句柄且状态恢复后，下一次改动或手动「立即写入」写入文件。

#### 6.3.5 版本兼容与校验策略

- **版本**：当前 v4。读取支持 v0（裸 `visits` 数组）、v1（仅 `visits`）、v2（`visits` + `xiaoqu`）、v3（三者为 v4 兼容基线），v4 增 `wishlist`；无 `updatedAt` 时从 `exportedAt` 或记录 `createdAt` 推导；带 `app` 字段时必须等于 `xingji-atlas`；校验摘要按文件自身版本对应字段计算（v3 及以前不含 wishlist，v4 起包含），版本高于 v4 时尽力读取已知字段并给出警告；未知字段一律忽略。
- **字段校验**：`sanitizeVisit`（`src/lib/records.ts`）与 `sanitizeXiaoqu`（`src/lib/xiaoqu.ts`）逐条执行；key 不合法、类型错误丢弃并计数；越界文本截断；重复 key 后者覆盖前者。文件中「声称有记录但全部无效」判定为 `corrupt`，避免静默变成空数据。
- **完整性**：重算 SHA-256 与 `integrity.digest` 比较：一致 = `verified`；旧文件无摘要 = `missing`；不一致 = 仍按通过字段校验的记录恢复并明确提示「可能被外部修改或部分损坏」。
- **localStorage**：zustand v1 → v2 通过 `migrate` 迁移；损坏 JSON 由存储适配器保留原文到 `xingji.atlas.v1.corrupt` 并返回空状态，启动不崩溃。

#### 6.3.6 故障与降级矩阵

| 场景 | 行为 | 用户可见 |
| --- | --- | --- |
| localStorage 不可用（隐私模式 / 被禁用） | `safeLocalStorage` 捕获异常；应用以内存数据运行；不抛未捕获异常 | 页脚「仅本次会话」；红色横幅「本机浏览器存储不可用…绑定数据文件夹或导出备份」；数据弹窗告警 |
| localStorage 配额已满（`QuotaExceededError`） | 写失败被捕获，内存数据保留；若已绑定文件仍写文件；不丢当前会话操作 | 横幅「浏览器本地存储已满…」；页脚「仅本次会话」；弹窗告警 |
| localStorage 读取损坏 | 忽略存档、保留 `.corrupt` 副本、以空数据启动；若绑定有效文件则从文件恢复 | 横幅与弹窗告警「本机存档损坏…」 |
| 文件权限 `prompt` / `denied` | 不自动读取，保留本机数据；`needs-permission` | 黄色横幅 + 「授权」按钮；弹窗显示「授权并恢复」「重新绑定」 |
| 文件写入失败（磁盘满 / 权限被收回 / 被占用） | 捕获异常；`write-error`；保留内存与 localStorage；不覆盖旧主文件（原子写失败保留原文件） | 红色横幅「写入数据文件失败…」；弹窗「立即写入」重试 / 导出备份 |
| 主文件 JSON 损坏 / 校验失败且无法解析 | 另存 `xingji-atlas-corrupt-*.json` → 尝试 `.bak`；备份有效则恢复并回写主文件；备份也无效 → `corrupt` 暂停自动写入 | 弹窗警告恢复自备份；彻底损坏时红色横幅 + 可导入备份 / 用本机数据重建 / 导出 |
| 主文件摘要不一致但可解析 | 仍载入通过校验的记录，提示校验不一致；不视为致命错误 | 弹窗 warnings 列出 |
| IndexedDB 不可用 / 句柄保存失败 | 文件夹仍可读写，但句柄不持久化 | 弹窗提示「仅本次会话」，下次需重新绑定 |
| 浏览器不支持 File System Access API | `unsupported`；仅 localStorage + 导出 / 导入 | 页脚「浏览器本地存储」；弹窗说明支持范围与替代方案 |
| 导入非法文件（非 JSON / 其他 app / 字段全无效） | 抛 `UserDataParseError`，不修改当前数据 | 弹窗 / 足迹页显示具体错误 |

#### 6.3.7 清理站点数据边界与不可恢复场景

- **清理浏览器缓存 / 站点数据会清掉**：localStorage 热副本、IndexedDB 中的文件夹句柄、偏好设置（`xingji.settings.v1`）、离线底图清单与 Cache Storage 瓦片。
- **不会清掉**：用户选定文件夹里的 `xingji-atlas.json`、`xingji-atlas.bak.json`（操作系统上的普通文件）。
  - 若仍保留句柄且权限有效：重新打开自动读磁盘文件恢复；
  - 若句柄被清 / 权限收回：进入「数据」重新绑定或授权同一文件夹即可恢复（文件还在）；
  - 若文件与本机 `updatedAt` 不同：自动恢复取较新者；手动绑定以文件为准（注意本机未写入文件的改动会被文件覆盖，建议先导出或先手动写入）。
- **换浏览器 / 换设备**：纯本地网页无法跨浏览器自动发现文件，也没有账号 / 云同步。做法是在新浏览器打开应用 → 「数据」→「绑定数据文件夹」选择同一文件夹（文件有效则载入），或在「设置 → 数据导入 / 导出」选择导出的 JSON 并确认「替换本机」（v3/v2/v1 均可）。实现中不包含任何上传或远程同步逻辑。
- **不可恢复场景**：磁盘数据文件与备份都被删除（或文件夹不可访问）、且没有导出过 JSON；或站点数据与本地文件都丢失。此时浏览器无法找回，只能从历史导出恢复。
- **非 Chromium 或无 File System Access API 的环境**：自动写盘不可用，退化为 localStorage + 手动导出 / 导入；清理站点数据即丢失，需靠导出文件恢复。
- **入口与状态**：侧栏页脚「数据」按钮打开 `PersistenceDialog`（状态卡、数据概况、绑定 / 授权 / 写入 / 读取 / 解除 / 重建、字段范围、规则与边界说明；导入导出入口已统一移至设置页）；页脚文字实时显示「数据文件已连接 / 待授权 / 异常 / 浏览器本地存储 / 仅本次会话」；`PersistenceBanner` 仅在需要处理的异常状态出现。

---

## 7. 技术栈与目录

- Vite 8 · React 19 · TypeScript 7 · zustand 5 · MapLibre GL JS 6 · 无 UI 组件库（手写 CSS，约 1200 行）。
- 数据构建期依赖：china-division、world-atlas、world-countries、topojson-client、pinyin-pro（仅 Node 端使用，不进浏览器包）。

```
├─ docs/design.md            本文档
├─ public/
│  ├─ favicon.svg
│  └─ data/                  prepare-data 生成（已入库，克隆即可运行 / 部署到 Pages）
├─ scripts/
│  ├─ prepare-data.mjs       数据管线（可重复执行；DataV 缓存于 .cache/datav）
│  └─ gen-demo.mjs           生成示例足迹
├─ src/
│  ├─ lib/ keys.ts           层级规则、fullChain、分片与边界文件推导
│  │      registry.ts        key → 名称 / 所属路径 / 完整路径 名册
│  │      data.ts            类型、memo 加载器、加载即注册名册
│  │      geo.ts             包围盒计算
│  │      store.ts           足迹与小区持久化 store / UI store / 启动数据
│  │      xiaoqu.ts          小区实体、校验、名册同步
│  │      settings.ts        偏好设置 store 与底图 / 视图选项
│  │      safeStorage.ts      localStorage 安全封装、存储健康状态与损坏保留
│  │      records.ts          足迹记录校验（共享给本地恢复与文件导入）
│  │      persistence.ts      本地数据文件绑定 / 校验 / 备份 / 自动保存 / 导入导出
│  │      hooks.ts           useAsync、useLit
│  │      demoData.ts        示例足迹与小区（生成物）
│  ├─ components/            Sidebar / SearchBox / Explorer / VisitsPanel / MapView / FocusCard / SealToast / XiaoquDialog / SettingsDialog / PersistenceDialog / PersistenceBanner
│  ├─ App.tsx  main.tsx  styles.css
└─ public/data               （见 §5）
```

---

## 8. 视觉系统（摘要）

- **方向**：古典地理图志。米色纸面（`#f3ecdf`）+ 墨色（`#211d17`）+ 朱砂（`#c0392a`）+ 金（`#a8854a`）+ 松绿（`#2f5d57`，仅用于「名录级」语义）。
- **字体**：标题宋体（Songti SC / STSong / Noto Serif SC 回退链），界面黑体，拉丁点缀用衬线体；全部走系统字体，无外部字体请求。
- **纸张颗粒**：内联 SVG `feTurbulence` 噪点叠加（`mix-blend-mode: multiply`），同时用于左栏与印章表面。
- **小区语义色**：金 `#a8854a`——行内 `小区` 标、录入工具条、卡片字段表左边线、弹窗顶部朱砂细线 + 纸面颗粒；小区档案弹窗沿用纸面 / 宋体标题 / 朱砂主按钮体系，Esc 或点遮罩关闭。
- **记忆点**：盖章动效——126px 朱砂方印从上方压下（缩放 2.1 → 0.94 → 1，回弹 + 旋转 -3°），印文「已到此地」按传统印章右列起读，约 1.7 秒后淡出；撤销/提示用顶部墨色小条。
- **可访问性**：全部交互为原生 `button` / `input`；`aria-label`、`aria-pressed`、`role="tablist"`、搜索 `role="listbox"`；`Esc` 关闭卡片 / 搜索；`/` 聚焦搜索；支持 `prefers-reduced-motion`。

---

## 9. 已知限制

1. **底图与地形需联网（或使用离线包）**：OpenFreeMap 瓦片 / 样式与 AWS 地形 DEM 为在线资源；未下载离线包时离线回退纯色纸面并跳过地形晕渲。离线包仅缓存生成时所在底图样式、指定范围 / 细节的瓦片、雪碧图与 ASCII 字形，未覆盖范围瓦片与中文标注字形可能缺失，地形不纳入离线包。
2. **境外层级与细节**：已支持 229 国的一级行政区（Natural Earth Admin-1，4,442 个），按需加载并可列表 / 地图着色 / 盖章；不提供境外二级（Admin-2），部分国家 / 地区无 Admin-1 数据。境外底图细节使用 Natural Earth 10m 数据：国界 / 水系 / 聚落 / 主要公路，其中道路仅覆盖主要干线（美国 / 加拿大 / 墨西哥较密，其他大洲以干线为主，无城市街巷；街巷细节仍由 OpenFreeMap 底图提供）；聚落中文名来自 `NAME_ZH`，缺失时退回英文 / 当地罗马字名；兴趣点仍为 `pois.json` 72 处人工地标（境外 18 处），未引入不可靠的全球 POI 数据以免虚构。
3. **基层边界覆盖范围**：乡镇 / 街道、村 / 社区全量名录可盖章；地图边界叠加仅内置杭州市域 11 个区县（市）（163 乡镇、2,442 村），临平 / 钱塘等新区缺失；村界为村点生成的 Voronoi 示意界，非实测行政界线，不得作为权属依据；其余区县不绘制基层边界，仍定位到所属区县。
4. **小区仅本地自录**：全国无公开小区名录可打包，故不含任何预置小区；换设备 / 多人共享需靠导出导入 JSON。同一村下可同名录入，暂无查重与排序自定义。
5. **村级检索范围**：全量 62 万村名不入启动索引；仅在已展开的区县分片内可搜。国家 / 省 / 市 / 区县始终可拼音检索；境外一级行政区暂不进入全局搜索索引。
6. **边界年份口径**：目录为统计局 2023 年代码；DataV 边界为高德现行区划，个别近年撤并（如部分区县改名 / 拆分）可能与名录存在细微出入。
7. **地图合规**：DataV 边界按其原始口径处理；本项目定位为本地个人工具，如需在中国境内公开发布地图服务，请自行完成审图号等合规评估。
8. **数据存储与设备边界**：浏览器 `localStorage` 仅作热副本与兜底（约 5 MB 上限，清理站点数据会清空）；持久副本依赖用户绑定的本地数据文件夹（File System Access API，仅桌面 Chromium + https/localhost）。换浏览器 / 换设备需手动绑定同一文件夹或导入导出的 JSON；不提供账号或云同步。详 §6.3。
9. **浏览器要求**：需支持 WebGL2 的桌面浏览器（Chrome / Edge / Firefox / Safari 近两年版本）。
10. **地域介绍收录范围**：人工整理仅覆盖 104 个重点地区（中国、34 个省级行政区、28 个地市、12 个区县、29 个国家），未收录地区不显示该区块；乡镇 / 村 / 小区层级不设介绍；文案为静态内容，不随区划调整自动更新。
11. **每日自动更新范围**：每个本地自然日最多执行一次，仅刷新当前底图样式并更新地图 / 缓存样式；不更新静态区划数据与离线瓦片本体；网络失败不记当日完成、下个触发点重试。
12. **离线包单配置**：同一 Cache Storage 只保留当前一个离线包清单，重新生成会覆盖旧清单但旧缓存文件仍占用空间，如需彻底清理请先「删除离线包」。

---

## 10. 后续路线（未在本版实现）

- 照片 EXIF 批量导入（读取拍摄时间与 GPS → 离线点到区县 / 村镇映射）与 GPX / KML 轨迹导入。
- 移动端（Capacitor 套壳 + 原生相册权限，复用 `src/lib` 与数据管线）。
- 离线底图包导出 / 导入、自选瓦片源与全国基层边界包；年度回顾与分享卡片导出。
- 极值统计（最北 / 最南 / 最东 / 最西）与连续旅行天数。
- 境外二级区划（ADM2，按需引入 geoBoundaries / Natural Earth）；境外一级加入搜索索引。

---

## 11. 许可与数据来源

- **代码**：AGPL-3.0-or-later（见 `LICENSE`）。
- **行政区划**：[china-division](https://www.npmjs.com/package/china-division)（国家统计局 2023 统计用区划代码，WTFPL）。
- **中国各级边界**：[DataV.GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector)（按高德口径整理，本项目仅做坐标转换与抽稀）。
- **世界国界与境外细节**：[world-atlas](https://github.com/topojson/world-atlas)（Natural Earth 10m，公有领域）；Natural Earth 10m `populated_places` / `rivers_lake_centerlines` / `lakes` / `roads`（公有领域）；[world-countries](https://github.com/mledoze/countries)（ODbL）。
- **底图瓦片**：[OpenFreeMap](https://openfreemap.org/) / © OpenStreetMap contributors（ODbL）。
- **地域介绍**：`public/data/intros.json`，项目人工整理（AGPL-3.0-or-later）；表述以公开通识为准，仅供旅行图志阅读参考。
- **境外一级行政区**：[Natural Earth](https://www.naturalearthdata.com/) 10m Admin-1 states/provinces（公有领域），经 DP 抽稀并按国拆分。
- **基层边界**：[map.ruiduobao.com](https://map.ruiduobao.com/)（锐多宝）乡镇边界与村级点位；该站数据声明仅供学术研究、教育学习等非商业用途，村界为本项目基于村点生成的 Voronoi 示意界。
- **离线底图缓存**：运行时从 OpenFreeMap（ODbL）下载底图样式 / 瓦片 / 字形并仅保存在本机浏览器 Cache Storage。
