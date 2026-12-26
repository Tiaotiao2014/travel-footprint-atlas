# 行迹 · Travel Footprint Atlas

> 一张可以盖章的私人旅行图志 —— 全球以国家为面，中国境内一路下钻到乡镇与村。  
> 纯本地运行 · 无账号 · 无遥测 · AGPL-3.0-or-later · 桌面浏览器端

![行迹 · 中国视图](docs/screenshots/china.png)

## 它是什么

把「去过哪里」做成一本可以翻阅、可以盖章的图志：

- **全球**：球体投影上 247 个国家 / 地区，去过的国家以朱砂平涂；点一下即可盖章。
- **中国**：省 → 地市 → 区县 三级都有真实边界面，逐级下钻、逐级着色。
- **乡镇与村**：41,352 个乡镇 / 街道、620,573 个村 / 社区以**名录级**数据入库，可直接盖章，并自动上卷点亮所属区县、地市、省、国家。
- **搜索**：国家 / 省 / 市 / 区县支持汉字与拼音（`xihu` → 杭州西湖区）；已展开区县内的乡镇与村也可按名检索。
- **足迹册**：每条足迹可补日期与备注；一键导出 / 导入 JSON 备份；附一组可一键载入的示例足迹。
- **纯本地**：所有数据保存在浏览器 `localStorage`，没有后端、没有账号、没有统计埋点。除底图瓦片外，断网后其余功能全部可用。

| 全球视图 | 区县下钻 | 乡镇 / 村名录级 |
| --- | --- | --- |
| ![全球](docs/screenshots/globe.png) | ![区县](docs/screenshots/county.png) | ![村](docs/screenshots/village.png) |

## 快速开始

环境：Node.js ≥ 20，支持 WebGL2 的桌面浏览器（Chrome / Edge / Firefox / Safari）。

```bash
npm install
npm run dev        # http://127.0.0.1:5173
```

仓库已包含构建好的静态数据（`public/data`，约 36 MB），克隆后可直接运行，无需先跑数据管线。

```bash
npm run build      # 产物在 dist/（相对路径，可部署到任意子路径）
npm run preview    # 本地预览生产构建 http://127.0.0.1:4173
```

第一次打开若想快速看效果：切到「足迹」页 → **载入示例足迹**（60 处盖章，覆盖 13 国、18 个省级单位，并含杭州西湖区北山街道 → 上保社区的两级深度）。

## 层级与数据粒度

| 层级 | 节点数 | 粒度 | 地图呈现 | 说明 |
| --- | ---: | --- | --- | --- |
| 国家 / 地区 | 247 | 面 | 球体 / 平面着色 | Natural Earth 110m，小岛国仅列表可盖章 |
| 中国 · 省级 | 34 | 面 | 省域着色与边界 | 31 省区市 + 港澳台 |
| 中国 · 地市 | 362 | 面 | 地市着色与边界 | 337 统计局口径 + 25 港澳台合成节点 |
| 中国 · 区县 | 3,361 | 面 | 地图最细着色层 | 2,978 大陆区县 + 383 港澳台合成区县 |
| 中国 · 乡镇 / 街道 | 41,352 | 名录 | 不绘制，定位到所属区县 | 可盖章，上卷计数 |
| 中国 · 村 / 社区 | 620,573 | 名录 | 不绘制，定位到所属区县 | 可盖章，上卷计数 |

- 直辖市（京津沪渝）不设地市层，区县直接挂在省级下；省直辖县级行政区划（如湖北仙桃）作为地市节点列出；东莞、中山、儋州不设区县层，乡镇直接挂在市下。
- **三态盖章**：未盖章（空心圈）/ 已盖章（朱砂实心，exact）/ 因上下级足迹点亮（朱砂虚线，inherited）。圆钮只切换自身，统计按上卷后的去重节点计数。
- 详细规则、口径与边界处理见 [`docs/design.md`](docs/design.md)。

## 交互速查

| 操作 | 效果 |
| --- | --- |
| 左栏列表点**名称** | 进入下一级（地图同步飞行） |
| 左栏列表点右侧**圆钮** | 给该节点盖章 / 撤销 |
| 地图上单击区域 | 底部弹出选中卡片（不改变左栏上下文） |
| 卡片「盖章 / 深入下级」 | 盖章并播放印章动效 / 进入选中节点 |
| 右上「世界 / 中国」 | 切换全球球体视图 / 中国省市总览 |
| `/` | 聚焦搜索；`↑ ↓` 选择，`Enter` 直达，`Esc` 取消 |
| `Esc` | 关闭选中卡片 / 搜索结果 |
| 足迹页 | 导出备份（JSON）· 导入合并 · 载入示例 · 清空；日期与备注即改即存 |

## 数据管线

数据由脚本从公开数据源生成，可重复执行：

```bash
npm run prepare-data            # 生成 public/data（首次会下载并缓存 DataV 边界到 .cache/datav）
DATAV_CACHE=D:/some/cache npm run prepare-data   # 复用已有缓存
npm run gen-demo                # 校验代码并重新生成 src/lib/demoData.ts
```

| 来源 | 用途 | 许可 |
| --- | --- | --- |
| [china-division](https://www.npmjs.com/package/china-division)（国家统计局 2023 统计用区划代码） | 省 / 市 / 县 / 乡镇 / 村五级名录与代码 | WTFPL |
| [DataV.GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector)（高德） | 中国省 / 市 / 县三级边界与中心点；脚本做 GCJ-02 → WGS-84 坐标纠偏与抽稀 | 按其原始条款 |
| [world-atlas](https://github.com/topojson/world-atlas)（Natural Earth 110m） | 世界国家边界 | 公有领域 |
| [world-countries](https://github.com/mledoze/countries) | 国家中英文名、大洲、旗帜 | ODbL |
| [OpenFreeMap](https://openfreemap.org/) / © OpenStreetMap contributors | 底图瓦片与样式（运行时联网加载） | ODbL |

说明：台湾、香港、澳门不作为国家列出，其边界已并入世界视图中的中国要素；而下级目录（省级 / 地区 / 区县）照常提供。DataV 边界按原始数据口径使用；本项目定位为本地个人工具，若你打算在中国境内将其公开发布为地图服务，请自行评估审图号等合规要求。

## 项目结构

```
├─ docs/design.md             设计文档（信息架构、层级与粒度矩阵、地图渲染、数据管线…）
├─ public/data/               生成好的静态数据（已入库）
├─ scripts/prepare-data.mjs   数据构建管线
├─ scripts/gen-demo.mjs       示例足迹生成
└─ src/
   ├─ lib/                    keys（层级规则）/ registry（名册）/ data（加载器）/ store / hooks / geo
   └─ components/             Sidebar · SearchBox · Explorer · VisitsPanel · MapView · FocusCard · SealToast
```

技术栈：Vite · React · TypeScript · zustand · MapLibre GL JS（球体投影）· 手写 CSS。无 UI 组件库，无运行时外部字体。

## 部署到 GitHub Pages

`npm run build` 产出 `dist/`，使用相对路径（`base: './'`），放到任意子路径都能运行：

1. 将 `dist/` 推送到 `gh-pages` 分支，Pages 选择该分支根目录；或
2. 使用 GitHub Actions：`npm ci && npm run build`，然后上传 `dist` 为 Pages 产物。

> 注意：`dist/data` 约 36 MB，仓库本身也携带同等体积的 `public/data`；若嫌大，可把 `public/data` 改为构建时由 `prepare-data` 生成（此时克隆后需先联网执行一次数据管线）。

## 已知限制

- 底图瓦片（OpenFreeMap）需联网；离线时回退为纯色纸面，边界、盖章、搜索、统计仍可用。
- 境外仅支持国家级打卡；乡镇 / 村为名录级，无边界、无坐标。
- 村级搜索仅在当前已展开的区县范围内可用。
- 单设备保存；跨设备请用导出 / 导入 JSON。
- 本版本只做桌面端；移动端暂未纳入。

## 路线图

- [ ] 照片 EXIF 批量导入、GPX / KML 轨迹导入
- [ ] 移动端（Capacitor 套壳 + 原生相册权限）
- [ ] 离线底图包 / 自定义瓦片源
- [ ] 极值统计（最北 / 最南 / 最东 / 最西）与年度回顾、分享卡片
- [ ] 境外二级区划（按需引入 Natural Earth Admin-1）

## 许可

[AGPL-3.0-or-later](LICENSE)。你可以自由使用、修改和分发；若修改后以网络服务形式提供，需按同一许可公开对应源码。
