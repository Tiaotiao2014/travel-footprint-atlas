/* 由 scripts/gen-demo.mjs 生成 —— 演示用足迹与小区数据，代码均已在五级目录中校验 */
import type { Visit } from './data';
import type { Xiaoqu } from './xiaoqu';

export const DEMO_VISITS: Visit[] = [
  {
    "key": "c:JPN",
    "name": "日本",
    "path": "亚洲",
    "level": "country",
    "date": "2019-04-06",
    "note": "京都的樱花开得正好。",
    "createdAt": 1775469600000
  },
  {
    "key": "c:THA",
    "name": "泰国",
    "path": "亚洲",
    "level": "country",
    "date": "2019-08-17",
    "createdAt": 1775210400000
  },
  {
    "key": "c:SGP",
    "name": "新加坡",
    "path": "亚洲",
    "level": "country",
    "date": "2023-02-11",
    "createdAt": 1774951200000
  },
  {
    "key": "c:KOR",
    "name": "韩国",
    "path": "亚洲",
    "level": "country",
    "date": "2019-11-02",
    "createdAt": 1774692000000
  },
  {
    "key": "c:FRA",
    "name": "法国",
    "path": "欧洲",
    "level": "country",
    "date": "2018-07-14",
    "createdAt": 1774432800000
  },
  {
    "key": "c:ITA",
    "name": "意大利",
    "path": "欧洲",
    "level": "country",
    "date": "2018-07-20",
    "note": "在佛罗伦萨的旧书摊淘到一张老地图。",
    "createdAt": 1774173600000
  },
  {
    "key": "c:CHE",
    "name": "瑞士",
    "path": "欧洲",
    "level": "country",
    "date": "2018-07-25",
    "createdAt": 1773914400000
  },
  {
    "key": "c:ISL",
    "name": "冰岛",
    "path": "欧洲",
    "level": "country",
    "date": "2018-08-02",
    "note": "环岛一圈，风大得站不住。",
    "createdAt": 1773655200000
  },
  {
    "key": "c:USA",
    "name": "美国",
    "path": "北美洲",
    "level": "country",
    "date": "2017-10-01",
    "createdAt": 1773396000000
  },
  {
    "key": "c:AUS",
    "name": "澳大利亚",
    "path": "大洋洲",
    "level": "country",
    "date": "2024-01-12",
    "createdAt": 1773136800000
  },
  {
    "key": "c:NZL",
    "name": "新西兰",
    "path": "大洋洲",
    "level": "country",
    "date": "2024-01-20",
    "createdAt": 1772877600000
  },
  {
    "key": "c:GBR",
    "name": "英国",
    "path": "欧洲",
    "level": "country",
    "date": "2016-09-10",
    "createdAt": 1772618400000
  },
  {
    "key": "c:DEU",
    "name": "德国",
    "path": "欧洲",
    "level": "country",
    "date": "2018-07-11",
    "createdAt": 1772359200000
  },
  {
    "key": "a:110101",
    "name": "东城区",
    "path": "中国 / 北京市 / 东城区",
    "level": "county",
    "date": "2025-10-02",
    "createdAt": 1772100000000
  },
  {
    "key": "a:110108",
    "name": "海淀区",
    "path": "中国 / 北京市 / 海淀区",
    "level": "county",
    "date": "2025-10-03",
    "createdAt": 1771840800000
  },
  {
    "key": "a:120101",
    "name": "和平区",
    "path": "中国 / 天津市 / 和平区",
    "level": "county",
    "date": "2021-05-02",
    "createdAt": 1771581600000
  },
  {
    "key": "a:310101",
    "name": "黄浦区",
    "path": "中国 / 上海市 / 黄浦区",
    "level": "county",
    "date": "2025-06-14",
    "note": "外滩的钟声。",
    "createdAt": 1771322400000
  },
  {
    "key": "a:310115",
    "name": "浦东新区",
    "path": "中国 / 上海市 / 浦东新区",
    "level": "county",
    "date": "2025-06-15",
    "createdAt": 1771063200000
  },
  {
    "key": "a:320102",
    "name": "玄武区",
    "path": "中国 / 江苏省 / 南京市 / 玄武区",
    "level": "county",
    "date": "2024-11-09",
    "createdAt": 1770804000000
  },
  {
    "key": "a:320508",
    "name": "姑苏区",
    "path": "中国 / 江苏省 / 苏州市 / 姑苏区",
    "level": "county",
    "date": "2024-11-10",
    "note": "平江路走了一下午。",
    "createdAt": 1770544800000
  },
  {
    "key": "a:330102",
    "name": "上城区",
    "path": "中国 / 浙江省 / 杭州市 / 上城区",
    "level": "county",
    "date": "2026-04-04",
    "createdAt": 1770285600000
  },
  {
    "key": "a:330106",
    "name": "西湖区",
    "path": "中国 / 浙江省 / 杭州市 / 西湖区",
    "level": "county",
    "date": "2026-04-05",
    "note": "西湖边坐了一整天。",
    "createdAt": 1770026400000
  },
  {
    "key": "a:330108",
    "name": "滨江区",
    "path": "中国 / 浙江省 / 杭州市 / 滨江区",
    "level": "county",
    "date": "2025-03-22",
    "createdAt": 1769767200000
  },
  {
    "key": "a:330110",
    "name": "余杭区",
    "path": "中国 / 浙江省 / 杭州市 / 余杭区",
    "level": "county",
    "date": "2025-03-23",
    "createdAt": 1769508000000
  },
  {
    "key": "a:330212",
    "name": "鄞州区",
    "path": "中国 / 浙江省 / 宁波市 / 鄞州区",
    "level": "county",
    "date": "2024-05-01",
    "createdAt": 1769248800000
  },
  {
    "key": "a:330281",
    "name": "余姚市",
    "path": "中国 / 浙江省 / 宁波市 / 余姚市",
    "level": "county",
    "date": "2024-05-02",
    "createdAt": 1768989600000
  },
  {
    "key": "a:330302",
    "name": "鹿城区",
    "path": "中国 / 浙江省 / 温州市 / 鹿城区",
    "level": "county",
    "date": "2023-08-19",
    "createdAt": 1768730400000
  },
  {
    "key": "a:330382",
    "name": "乐清市",
    "path": "中国 / 浙江省 / 温州市 / 乐清市",
    "level": "county",
    "date": "2023-08-20",
    "note": "雁荡山下的傍晚。",
    "createdAt": 1768471200000
  },
  {
    "key": "a:330402",
    "name": "南湖区",
    "path": "中国 / 浙江省 / 嘉兴市 / 南湖区",
    "level": "county",
    "date": "2022-10-03",
    "createdAt": 1768212000000
  },
  {
    "key": "a:330502",
    "name": "吴兴区",
    "path": "中国 / 浙江省 / 湖州市 / 吴兴区",
    "level": "county",
    "date": "2022-10-04",
    "createdAt": 1767952800000
  },
  {
    "key": "a:330602",
    "name": "越城区",
    "path": "中国 / 浙江省 / 绍兴市 / 越城区",
    "level": "county",
    "date": "2022-06-18",
    "createdAt": 1767693600000
  },
  {
    "key": "a:330702",
    "name": "婺城区",
    "path": "中国 / 浙江省 / 金华市 / 婺城区",
    "level": "county",
    "date": "2021-10-05",
    "createdAt": 1767434400000
  },
  {
    "key": "a:330802",
    "name": "柯城区",
    "path": "中国 / 浙江省 / 衢州市 / 柯城区",
    "level": "county",
    "date": "2021-10-06",
    "createdAt": 1767175200000
  },
  {
    "key": "a:330903",
    "name": "普陀区",
    "path": "中国 / 浙江省 / 舟山市 / 普陀区",
    "level": "county",
    "date": "2020-08-08",
    "createdAt": 1766916000000
  },
  {
    "key": "a:331082",
    "name": "临海市",
    "path": "中国 / 浙江省 / 台州市 / 临海市",
    "level": "county",
    "date": "2020-08-09",
    "createdAt": 1766656800000
  },
  {
    "key": "a:331102",
    "name": "莲都区",
    "path": "中国 / 浙江省 / 丽水市 / 莲都区",
    "level": "county",
    "date": "2026-04-06",
    "createdAt": 1766397600000
  },
  {
    "key": "a:350102",
    "name": "鼓楼区",
    "path": "中国 / 福建省 / 福州市 / 鼓楼区",
    "level": "county",
    "date": "2023-04-30",
    "createdAt": 1766138400000
  },
  {
    "key": "a:350203",
    "name": "思明区",
    "path": "中国 / 福建省 / 厦门市 / 思明区",
    "level": "county",
    "date": "2023-05-01",
    "note": "鼓浪屿的琴声。",
    "createdAt": 1765879200000
  },
  {
    "key": "a:370202",
    "name": "市南区",
    "path": "中国 / 山东省 / 青岛市 / 市南区",
    "level": "county",
    "date": "2022-08-13",
    "createdAt": 1765620000000
  },
  {
    "key": "a:420106",
    "name": "武昌区",
    "path": "中国 / 湖北省 / 武汉市 / 武昌区",
    "level": "county",
    "date": "2024-03-30",
    "note": "武大的樱花刚落。",
    "createdAt": 1765360800000
  },
  {
    "key": "a:430104",
    "name": "岳麓区",
    "path": "中国 / 湖南省 / 长沙市 / 岳麓区",
    "level": "county",
    "date": "2024-03-29",
    "createdAt": 1765101600000
  },
  {
    "key": "a:440104",
    "name": "越秀区",
    "path": "中国 / 广东省 / 广州市 / 越秀区",
    "level": "county",
    "date": "2025-01-18",
    "createdAt": 1764842400000
  },
  {
    "key": "a:440106",
    "name": "天河区",
    "path": "中国 / 广东省 / 广州市 / 天河区",
    "level": "county",
    "date": "2025-01-18",
    "createdAt": 1764583200000
  },
  {
    "key": "a:440304",
    "name": "福田区",
    "path": "中国 / 广东省 / 深圳市 / 福田区",
    "level": "county",
    "date": "2025-01-19",
    "createdAt": 1764324000000
  },
  {
    "key": "a:440305",
    "name": "南山区",
    "path": "中国 / 广东省 / 深圳市 / 南山区",
    "level": "county",
    "date": "2025-01-20",
    "createdAt": 1764064800000
  },
  {
    "key": "a:440402",
    "name": "香洲区",
    "path": "中国 / 广东省 / 珠海市 / 香洲区",
    "level": "county",
    "date": "2023-12-30",
    "createdAt": 1763805600000
  },
  {
    "key": "a:450305",
    "name": "七星区",
    "path": "中国 / 广西壮族自治区 / 桂林市 / 七星区",
    "level": "county",
    "date": "2021-07-17",
    "createdAt": 1763546400000
  },
  {
    "key": "a:460106",
    "name": "龙华区",
    "path": "中国 / 海南省 / 海口市 / 龙华区",
    "level": "county",
    "date": "2024-02-12",
    "createdAt": 1763287200000
  },
  {
    "key": "a:460203",
    "name": "吉阳区",
    "path": "中国 / 海南省 / 三亚市 / 吉阳区",
    "level": "county",
    "date": "2024-02-13",
    "createdAt": 1763028000000
  },
  {
    "key": "a:500103",
    "name": "渝中区",
    "path": "中国 / 重庆市 / 渝中区",
    "level": "county",
    "date": "2022-09-10",
    "note": "洪崖洞的夜景。",
    "createdAt": 1762768800000
  },
  {
    "key": "a:510104",
    "name": "锦江区",
    "path": "中国 / 四川省 / 成都市 / 锦江区",
    "level": "county",
    "date": "2023-09-29",
    "createdAt": 1762509600000
  },
  {
    "key": "a:510107",
    "name": "武侯区",
    "path": "中国 / 四川省 / 成都市 / 武侯区",
    "level": "county",
    "date": "2023-09-30",
    "createdAt": 1762250400000
  },
  {
    "key": "a:520102",
    "name": "南明区",
    "path": "中国 / 贵州省 / 贵阳市 / 南明区",
    "level": "county",
    "date": "2021-08-21",
    "createdAt": 1761991200000
  },
  {
    "key": "a:530102",
    "name": "五华区",
    "path": "中国 / 云南省 / 昆明市 / 五华区",
    "level": "county",
    "date": "2022-07-23",
    "createdAt": 1761732000000
  },
  {
    "key": "a:532901",
    "name": "大理市",
    "path": "中国 / 云南省 / 大理白族自治州 / 大理市",
    "level": "county",
    "date": "2022-07-26",
    "note": "苍山洱海。",
    "createdAt": 1761472800000
  },
  {
    "key": "a:540102",
    "name": "城关区",
    "path": "中国 / 西藏自治区 / 拉萨市 / 城关区",
    "level": "county",
    "date": "2022-07-30",
    "note": "布达拉宫下的转经筒。",
    "createdAt": 1761213600000
  },
  {
    "key": "a:610113",
    "name": "雁塔区",
    "path": "中国 / 陕西省 / 西安市 / 雁塔区",
    "level": "county",
    "date": "2020-10-02",
    "createdAt": 1760954400000
  },
  {
    "key": "a:650102",
    "name": "天山区",
    "path": "中国 / 新疆维吾尔自治区 / 乌鲁木齐市 / 天山区",
    "level": "county",
    "date": "2021-09-18",
    "createdAt": 1760695200000
  },
  {
    "key": "s:330106002",
    "name": "北山街道",
    "path": "中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道",
    "level": "town",
    "date": "2026-04-05",
    "note": "北山街道，沿着湖边走。",
    "createdAt": 1760436000000
  },
  {
    "key": "v:330106002051",
    "name": "上保社区",
    "path": "中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区",
    "level": "village",
    "date": "2026-04-05",
    "note": "上保社区，住了一晚。",
    "createdAt": 1760176800000
  },
  {
    "key": "x:330106002051:demo1",
    "name": "北山雅苑",
    "path": "中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区 / 北山雅苑",
    "level": "xiaoqu",
    "date": "2026-04-05",
    "note": "楼下就是梧桐步道，走到断桥十分钟。",
    "createdAt": 1759917600000
  },
  {
    "key": "x:330106002051:demo2",
    "name": "湖畔公寓",
    "path": "中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区 / 湖畔公寓",
    "level": "xiaoqu",
    "date": "2025-10-02",
    "createdAt": 1759658400000
  }
];

export const DEMO_XIAOQU: Xiaoqu[] = [
  {
    "key": "x:330106002051:demo1",
    "villageCode": "330106002051",
    "villageName": "上保社区",
    "villagePath": "中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区",
    "name": "北山雅苑",
    "category": "住宅小区",
    "builtYear": "2008",
    "households": 620,
    "address": "北山街道上保社区北山街 18 号",
    "developer": "湖畔置业",
    "createdAt": 1759917600000
  },
  {
    "key": "x:330106002051:demo2",
    "villageCode": "330106002051",
    "villageName": "上保社区",
    "villagePath": "中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区",
    "name": "湖畔公寓",
    "category": "商住公寓",
    "builtYear": "2016",
    "households": 380,
    "address": "北山街道上保社区环城西路 66 号",
    "developer": "西湖城投",
    "createdAt": 1759658400000
  }
];
