import type { WeatherCity } from '../shared/types.js';

type CityTuple = [
  id: string,
  name: string,
  region: string,
  latitude: number,
  longitude: number,
  timezone: string,
  aliases?: string,
];

interface IndexedCity {
  city: WeatherCity;
  nameNorm: string;
  regionNorm: string;
  aliasesNorm: string[];
  priority: number;
}

// Built-in directory covering all 34 provincial-level regions of China (prefecture + key county/hub cities)
// and major global cities across all continents so search works reliably in China and offline.
const CITY_TUPLES: CityTuple[] = [
  // ================= 直辖市 =================
  ['beijing', '北京', '中国 · 北京市', 39.9042, 116.4074, 'Asia/Shanghai', 'beijing|bj|peking|朝阳|海淀|通州|大兴|昌平|顺义'],
  ['shanghai', '上海', '中国 · 上海市', 31.2304, 121.4737, 'Asia/Shanghai', 'shanghai|sh|浦东|徐汇|静安|闵行|松江|嘉定'],
  ['tianjin', '天津', '中国 · 天津市', 39.0842, 117.201, 'Asia/Shanghai', 'tianjin|tj|滨海新区|和平|南开'],
  ['chongqing', '重庆', '中国 · 重庆市', 29.563, 106.5516, 'Asia/Shanghai', 'chongqing|cq|渝中|江北|万州|涪陵|永川'],

  // ================= 广东 =================
  ['guangzhou', '广州', '中国 · 广东省', 23.1291, 113.2644, 'Asia/Shanghai', 'guangzhou|gz|canton|天河|越秀|番禺|南沙'],
  ['shenzhen', '深圳', '中国 · 广东省', 22.5431, 114.0579, 'Asia/Shanghai', 'shenzhen|sz|南山|福田|宝安|龙岗'],
  ['foshan', '佛山', '中国 · 广东省', 23.0215, 113.1214, 'Asia/Shanghai', 'foshan|顺德|南海'],
  ['dongguan', '东莞', '中国 · 广东省', 23.0205, 113.7518, 'Asia/Shanghai', 'dongguan|松山湖'],
  ['zhuhai', '珠海', '中国 · 广东省', 22.2707, 113.5767, 'Asia/Shanghai', 'zhuhai|横琴'],
  ['huizhou', '惠州', '中国 · 广东省', 23.1118, 114.4162, 'Asia/Shanghai', 'huizhou'],
  ['zhongshan', '中山', '中国 · 广东省', 22.5176, 113.3928, 'Asia/Shanghai', 'zhongshan'],
  ['jiangmen', '江门', '中国 · 广东省', 22.5787, 113.0819, 'Asia/Shanghai', 'jiangmen'],
  ['shantou', '汕头', '中国 · 广东省', 23.3541, 116.682, 'Asia/Shanghai', 'shantou'],
  ['zhanjiang', '湛江', '中国 · 广东省', 21.2707, 110.3594, 'Asia/Shanghai', 'zhanjiang'],
  ['zhaoqing', '肇庆', '中国 · 广东省', 23.0472, 112.4651, 'Asia/Shanghai', 'zhaoqing'],
  ['qingyuan', '清远', '中国 · 广东省', 23.6818, 113.056, 'Asia/Shanghai', 'qingyuan'],
  ['shaoguan', '韶关', '中国 · 广东省', 24.8104, 113.5975, 'Asia/Shanghai', 'shaoguan'],
  ['meizhou', '梅州', '中国 · 广东省', 24.2886, 116.1222, 'Asia/Shanghai', 'meizhou'],
  ['chaozhou', '潮州', '中国 · 广东省', 23.657, 116.6226, 'Asia/Shanghai', 'chaozhou'],
  ['jieyang', '揭阳', '中国 · 广东省', 23.5499, 116.3728, 'Asia/Shanghai', 'jieyang'],
  ['heyuan', '河源', '中国 · 广东省', 23.7435, 114.7004, 'Asia/Shanghai', 'heyuan'],
  ['shanwei', '汕尾', '中国 · 广东省', 22.7862, 115.3753, 'Asia/Shanghai', 'shanwei'],
  ['yangjiang', '阳江', '中国 · 广东省', 21.8579, 111.9822, 'Asia/Shanghai', 'yangjiang'],
  ['maoming', '茂名', '中国 · 广东省', 21.663, 110.9254, 'Asia/Shanghai', 'maoming'],
  ['yunfu', '云浮', '中国 · 广东省', 22.915, 112.0444, 'Asia/Shanghai', 'yunfu'],

  // ================= 浙江 =================
  ['hangzhou', '杭州', '中国 · 浙江省', 30.2741, 120.1551, 'Asia/Shanghai', 'hangzhou|hz|余杭|西湖|滨江|萧山|临平'],
  ['ningbo', '宁波', '中国 · 浙江省', 29.8683, 121.544, 'Asia/Shanghai', 'ningbo|nb|鄞州|慈溪|余姚'],
  ['wenzhou', '温州', '中国 · 浙江省', 27.9943, 120.6994, 'Asia/Shanghai', 'wenzhou|wz|乐清|瑞安'],
  ['jiaxing', '嘉兴', '中国 · 浙江省', 30.7461, 120.7555, 'Asia/Shanghai', 'jiaxing|乌镇|海宁|桐乡'],
  ['shaoxing', '绍兴', '中国 · 浙江省', 30.0303, 120.5802, 'Asia/Shanghai', 'shaoxing|诸暨|柯桥'],
  ['jinhua', '金华', '中国 · 浙江省', 29.0789, 119.6474, 'Asia/Shanghai', 'jinhua|东阳|横店'],
  ['yiwu', '义乌', '中国 · 浙江省', 29.3069, 120.075, 'Asia/Shanghai', 'yiwu'],
  ['taizhou-zj', '台州', '中国 · 浙江省', 28.6564, 121.4208, 'Asia/Shanghai', 'taizhou|椒江|温岭|临海'],
  ['huzhou', '湖州', '中国 · 浙江省', 30.8943, 120.0868, 'Asia/Shanghai', 'huzhou|安吉|德清|莫干山'],
  ['quzhou', '衢州', '中国 · 浙江省', 28.9358, 118.8742, 'Asia/Shanghai', 'quzhou'],
  ['zhoushan', '舟山', '中国 · 浙江省', 29.9853, 122.2072, 'Asia/Shanghai', 'zhoushan|普陀山'],
  ['lishui', '丽水', '中国 · 浙江省', 28.4676, 119.9228, 'Asia/Shanghai', 'lishui'],

  // ================= 江苏 =================
  ['nanjing', '南京', '中国 · 江苏省', 32.0603, 118.7969, 'Asia/Shanghai', 'nanjing|nj|江宁|鼓楼|玄武'],
  ['suzhou', '苏州', '中国 · 江苏省', 31.299, 120.5853, 'Asia/Shanghai', 'suzhou|sz|姑苏|吴江|常熟|太仓|张家港'],
  ['kunshan', '昆山', '中国 · 江苏省', 31.3847, 120.9807, 'Asia/Shanghai', 'kunshan'],
  ['wuxi', '无锡', '中国 · 江苏省', 31.4912, 120.3119, 'Asia/Shanghai', 'wuxi|江阴|宜兴'],
  ['changzhou', '常州', '中国 · 江苏省', 31.8112, 119.9741, 'Asia/Shanghai', 'changzhou|溧阳'],
  ['nantong', '南通', '中国 · 江苏省', 31.9802, 120.8943, 'Asia/Shanghai', 'nantong|海门|启东'],
  ['yangzhou', '扬州', '中国 · 江苏省', 32.3942, 119.4129, 'Asia/Shanghai', 'yangzhou'],
  ['xuzhou', '徐州', '中国 · 江苏省', 34.2058, 117.2841, 'Asia/Shanghai', 'xuzhou'],
  ['zhenjiang', '镇江', '中国 · 江苏省', 32.1878, 119.4258, 'Asia/Shanghai', 'zhenjiang'],
  ['yancheng', '盐城', '中国 · 江苏省', 33.3474, 120.1636, 'Asia/Shanghai', 'yancheng'],
  ['huaian', '淮安', '中国 · 江苏省', 33.6104, 119.0153, 'Asia/Shanghai', 'huaian'],
  ['taizhou-js', '泰州', '中国 · 江苏省', 32.4558, 119.9231, 'Asia/Shanghai', 'taizhou'],
  ['lianyungang', '连云港', '中国 · 江苏省', 34.5967, 119.2216, 'Asia/Shanghai', 'lianyungang'],
  ['suqian', '宿迁', '中国 · 江苏省', 33.963, 118.2752, 'Asia/Shanghai', 'suqian'],

  // ================= 四川 =================
  ['chengdu', '成都', '中国 · 四川省', 30.5728, 104.0668, 'Asia/Shanghai', 'chengdu|cd|高新|天府新区|锦江|武侯|都江堰'],
  ['mianyang', '绵阳', '中国 · 四川省', 31.4675, 104.6791, 'Asia/Shanghai', 'mianyang'],
  ['deyang', '德阳', '中国 · 四川省', 31.1269, 104.3979, 'Asia/Shanghai', 'deyang|广汉'],
  ['yibin', '宜宾', '中国 · 四川省', 28.7518, 104.6434, 'Asia/Shanghai', 'yibin'],
  ['luzhou', '泸州', '中国 · 四川省', 28.8717, 105.4423, 'Asia/Shanghai', 'luzhou'],
  ['leshan', '乐山', '中国 · 四川省', 29.5521, 103.7656, 'Asia/Shanghai', 'leshan|峨眉山'],
  ['nanchong', '南充', '中国 · 四川省', 30.8378, 106.1107, 'Asia/Shanghai', 'nanchong'],
  ['dazhou', '达州', '中国 · 四川省', 31.2096, 107.468, 'Asia/Shanghai', 'dazhou'],
  ['zigong', '自贡', '中国 · 四川省', 29.339, 104.7784, 'Asia/Shanghai', 'zigong'],
  ['meishan', '眉山', '中国 · 四川省', 30.0754, 103.8485, 'Asia/Shanghai', 'meishan'],
  ['panzhihua', '攀枝花', '中国 · 四川省', 26.5823, 101.7186, 'Asia/Shanghai', 'panzhihua'],
  ['suining', '遂宁', '中国 · 四川省', 30.5328, 105.5929, 'Asia/Shanghai', 'suining'],
  ['neijiang', '内江', '中国 · 四川省', 29.5802, 105.0584, 'Asia/Shanghai', 'neijiang'],
  ['guangyuan', '广元', '中国 · 四川省', 32.4354, 105.8434, 'Asia/Shanghai', 'guangyuan'],
  ['yaan', '雅安', '中国 · 四川省', 29.9805, 103.001, 'Asia/Shanghai', 'yaan'],
  ['xichang', '西昌', '中国 · 四川省', 27.8947, 102.2641, 'Asia/Shanghai', 'xichang|凉山'],
  ['kangding', '康定', '中国 · 四川省', 30.0499, 101.9624, 'Asia/Shanghai', 'kangding|甘孜'],
  ['jiuzhaigou', '九寨沟', '中国 · 四川省', 33.26, 103.918, 'Asia/Shanghai', 'jiuzhaigou|阿坝'],

  // ================= 福建 =================
  ['xiamen', '厦门', '中国 · 福建省', 24.4798, 118.0894, 'Asia/Shanghai', 'xiamen|xm|amoy|思明|湖里|集美'],
  ['fuzhou', '福州', '中国 · 福建省', 26.0745, 119.2965, 'Asia/Shanghai', 'fuzhou|fz|鼓楼|平潭'],
  ['quanzhou', '泉州', '中国 · 福建省', 24.8741, 118.6757, 'Asia/Shanghai', 'quanzhou|晋江|石狮'],
  ['zhangzhou', '漳州', '中国 · 福建省', 24.513, 117.6471, 'Asia/Shanghai', 'zhangzhou'],
  ['putian', '莆田', '中国 · 福建省', 25.4541, 119.0078, 'Asia/Shanghai', 'putian'],
  ['ningde', '宁德', '中国 · 福建省', 26.6657, 119.5479, 'Asia/Shanghai', 'ningde|福鼎'],
  ['longyan', '龙岩', '中国 · 福建省', 25.0751, 117.0177, 'Asia/Shanghai', 'longyan'],
  ['sanming', '三明', '中国 · 福建省', 26.2634, 117.6387, 'Asia/Shanghai', 'sanming'],
  ['nanping', '南平', '中国 · 福建省', 26.6418, 118.1777, 'Asia/Shanghai', 'nanping|武夷山'],

  // ================= 山东 =================
  ['qingdao', '青岛', '中国 · 山东省', 36.0671, 120.3826, 'Asia/Shanghai', 'qingdao|qd|tsingtao|黄岛|崂山'],
  ['jinan', '济南', '中国 · 山东省', 36.6512, 117.1201, 'Asia/Shanghai', 'jinan|jn|历下'],
  ['yantai', '烟台', '中国 · 山东省', 37.4638, 121.4479, 'Asia/Shanghai', 'yantai'],
  ['weifang', '潍坊', '中国 · 山东省', 36.7069, 119.1618, 'Asia/Shanghai', 'weifang'],
  ['weihai', '威海', '中国 · 山东省', 37.5131, 122.1204, 'Asia/Shanghai', 'weihai'],
  ['linyi', '临沂', '中国 · 山东省', 35.1047, 118.3564, 'Asia/Shanghai', 'linyi'],
  ['zibo', '淄博', '中国 · 山东省', 36.8135, 118.055, 'Asia/Shanghai', 'zibo'],
  ['jining', '济宁', '中国 · 山东省', 35.4149, 116.5871, 'Asia/Shanghai', 'jining'],
  ['qufu', '曲阜', '中国 · 山东省', 35.5809, 116.9866, 'Asia/Shanghai', 'qufu'],
  ['taian', '泰安', '中国 · 山东省', 36.2003, 117.0876, 'Asia/Shanghai', 'taian|泰山'],
  ['rizhao', '日照', '中国 · 山东省', 35.4164, 119.5269, 'Asia/Shanghai', 'rizhao'],
  ['dezhou', '德州', '中国 · 山东省', 37.4341, 116.3575, 'Asia/Shanghai', 'dezhou'],
  ['dongying', '东营', '中国 · 山东省', 37.4347, 118.6747, 'Asia/Shanghai', 'dongying'],
  ['heze', '菏泽', '中国 · 山东省', 35.2337, 115.4807, 'Asia/Shanghai', 'heze'],
  ['liaocheng', '聊城', '中国 · 山东省', 36.4567, 115.9854, 'Asia/Shanghai', 'liaocheng'],
  ['binzhou', '滨州', '中国 · 山东省', 37.382, 117.9707, 'Asia/Shanghai', 'binzhou'],
  ['zaozhuang', '枣庄', '中国 · 山东省', 34.8105, 117.3237, 'Asia/Shanghai', 'zaozhuang'],

  // ================= 湖北 =================
  ['wuhan', '武汉', '中国 · 湖北省', 30.5928, 114.3055, 'Asia/Shanghai', 'wuhan|wh|武昌|汉口|汉阳|光谷'],
  ['yichang', '宜昌', '中国 · 湖北省', 30.6919, 111.2865, 'Asia/Shanghai', 'yichang'],
  ['xiangyang', '襄阳', '中国 · 湖北省', 32.009, 112.1224, 'Asia/Shanghai', 'xiangyang'],
  ['jingzhou', '荆州', '中国 · 湖北省', 30.3352, 112.2397, 'Asia/Shanghai', 'jingzhou'],
  ['huangshi', '黄石', '中国 · 湖北省', 30.1997, 115.0385, 'Asia/Shanghai', 'huangshi'],
  ['shiyan', '十堰', '中国 · 湖北省', 32.6294, 110.798, 'Asia/Shanghai', 'shiyan|武当山'],
  ['enshi', '恩施', '中国 · 湖北省', 30.2722, 109.4869, 'Asia/Shanghai', 'enshi'],
  ['xiaogan', '孝感', '中国 · 湖北省', 30.9246, 113.9169, 'Asia/Shanghai', 'xiaogan'],
  ['huanggang', '黄冈', '中国 · 湖北省', 30.4539, 114.8723, 'Asia/Shanghai', 'huanggang'],
  ['jingmen', '荆门', '中国 · 湖北省', 31.0354, 112.1993, 'Asia/Shanghai', 'jingmen'],

  // ================= 湖南 =================
  ['changsha', '长沙', '中国 · 湖南省', 28.2282, 112.9388, 'Asia/Shanghai', 'changsha|cs|岳麓|芙蓉'],
  ['zhuzhou', '株洲', '中国 · 湖南省', 27.8274, 113.1338, 'Asia/Shanghai', 'zhuzhou'],
  ['xiangtan', '湘潭', '中国 · 湖南省', 27.8297, 112.944, 'Asia/Shanghai', 'xiangtan'],
  ['hengyang', '衡阳', '中国 · 湖南省', 26.8932, 112.5719, 'Asia/Shanghai', 'hengyang'],
  ['yueyang', '岳阳', '中国 · 湖南省', 29.3571, 113.1289, 'Asia/Shanghai', 'yueyang'],
  ['changde', '常德', '中国 · 湖南省', 29.0316, 111.6985, 'Asia/Shanghai', 'changde'],
  ['zhangjiajie', '张家界', '中国 · 湖南省', 29.1171, 110.4792, 'Asia/Shanghai', 'zhangjiajie'],
  ['chenzhou', '郴州', '中国 · 湖南省', 25.7705, 113.0147, 'Asia/Shanghai', 'chenzhou'],
  ['jishou', '吉首', '中国 · 湖南省', 28.262, 109.698, 'Asia/Shanghai', 'jishou|凤凰古城|湘西'],

  // ================= 陕西 =================
  ['xian', '西安', '中国 · 陕西省', 34.3416, 108.9398, 'Asia/Shanghai', 'xian|xa|长安|高新|曲江'],
  ['xianyang', '咸阳', '中国 · 陕西省', 34.3296, 108.709, 'Asia/Shanghai', 'xianyang'],
  ['baoji', '宝鸡', '中国 · 陕西省', 34.3619, 107.2373, 'Asia/Shanghai', 'baoji'],
  ['yanan', '延安', '中国 · 陕西省', 36.5854, 109.4898, 'Asia/Shanghai', 'yanan'],
  ['yulin-sn', '榆林', '中国 · 陕西省', 38.2853, 109.7345, 'Asia/Shanghai', 'yulin'],
  ['hanzhong', '汉中', '中国 · 陕西省', 33.0675, 107.0233, 'Asia/Shanghai', 'hanzhong'],
  ['weinan', '渭南', '中国 · 陕西省', 34.4994, 109.5098, 'Asia/Shanghai', 'weinan|华山'],
  ['ankang', '安康', '中国 · 陕西省', 32.6848, 109.0293, 'Asia/Shanghai', 'ankang'],

  // ================= 河南 =================
  ['zhengzhou', '郑州', '中国 · 河南省', 34.7466, 113.6254, 'Asia/Shanghai', 'zhengzhou|zz|郑东新区'],
  ['luoyang', '洛阳', '中国 · 河南省', 34.6197, 112.454, 'Asia/Shanghai', 'luoyang'],
  ['kaifeng', '开封', '中国 · 河南省', 34.7972, 114.3076, 'Asia/Shanghai', 'kaifeng'],
  ['nanyang', '南阳', '中国 · 河南省', 32.9908, 112.5283, 'Asia/Shanghai', 'nanyang'],
  ['xinxiang', '新乡', '中国 · 河南省', 35.303, 113.9268, 'Asia/Shanghai', 'xinxiang'],
  ['anyang', '安阳', '中国 · 河南省', 36.0976, 114.3928, 'Asia/Shanghai', 'anyang'],
  ['xuchang', '许昌', '中国 · 河南省', 34.0355, 113.8526, 'Asia/Shanghai', 'xuchang'],
  ['shangqiu', '商丘', '中国 · 河南省', 34.4142, 115.6563, 'Asia/Shanghai', 'shangqiu'],
  ['jiaozuo', '焦作', '中国 · 河南省', 35.2159, 113.2418, 'Asia/Shanghai', 'jiaozuo'],
  ['xinyang', '信阳', '中国 · 河南省', 32.147, 114.0913, 'Asia/Shanghai', 'xinyang'],

  // ================= 河北 =================
  ['shijiazhuang', '石家庄', '中国 · 河北省', 38.0428, 114.5149, 'Asia/Shanghai', 'shijiazhuang|sjz'],
  ['tangshan', '唐山', '中国 · 河北省', 39.6305, 118.1802, 'Asia/Shanghai', 'tangshan'],
  ['baoding', '保定', '中国 · 河北省', 38.8739, 115.4646, 'Asia/Shanghai', 'baoding'],
  ['xiongan', '雄安新区', '中国 · 河北省', 39.051, 115.925, 'Asia/Shanghai', 'xiongan|雄安'],
  ['langfang', '廊坊', '中国 · 河北省', 39.538, 116.6838, 'Asia/Shanghai', 'langfang'],
  ['qinhuangdao', '秦皇岛', '中国 · 河北省', 39.9354, 119.5996, 'Asia/Shanghai', 'qinhuangdao|北戴河|阿那亚'],
  ['handan', '邯郸', '中国 · 河北省', 36.6256, 114.539, 'Asia/Shanghai', 'handan'],
  ['cangzhou', '沧州', '中国 · 河北省', 38.3045, 116.8388, 'Asia/Shanghai', 'cangzhou'],
  ['zhangjiakou', '张家口', '中国 · 河北省', 40.7675, 114.8863, 'Asia/Shanghai', 'zhangjiakou|崇礼'],
  ['chengde', '承德', '中国 · 河北省', 40.9515, 117.9624, 'Asia/Shanghai', 'chengde'],

  // ================= 安徽 =================
  ['hefei', '合肥', '中国 · 安徽省', 31.8206, 117.2272, 'Asia/Shanghai', 'hefei|hf'],
  ['wuhu', '芜湖', '中国 · 安徽省', 31.3529, 118.4329, 'Asia/Shanghai', 'wuhu'],
  ['huangshan', '黄山', '中国 · 安徽省', 29.7147, 118.3375, 'Asia/Shanghai', 'huangshan|屯溪'],
  ['bengbu', '蚌埠', '中国 · 安徽省', 32.9163, 117.3897, 'Asia/Shanghai', 'bengbu'],
  ['anqing', '安庆', '中国 · 安徽省', 30.5429, 117.0635, 'Asia/Shanghai', 'anqing'],
  ['maanshan', '马鞍山', '中国 · 安徽省', 31.6705, 118.5068, 'Asia/Shanghai', 'maanshan'],
  ['fuyang', '阜阳', '中国 · 安徽省', 32.8896, 115.8142, 'Asia/Shanghai', 'fuyang'],
  ['chuzhou', '滁州', '中国 · 安徽省', 32.3016, 118.3171, 'Asia/Shanghai', 'chuzhou'],

  // ================= 江西 =================
  ['nanchang', '南昌', '中国 · 江西省', 28.6829, 115.8582, 'Asia/Shanghai', 'nanchang|nc'],
  ['jingdezhen', '景德镇', '中国 · 江西省', 29.2687, 117.1784, 'Asia/Shanghai', 'jingdezhen'],
  ['ganzhou', '赣州', '中国 · 江西省', 25.8318, 114.935, 'Asia/Shanghai', 'ganzhou'],
  ['jiujiang', '九江', '中国 · 江西省', 29.7051, 116.0019, 'Asia/Shanghai', 'jiujiang|庐山'],
  ['shangrao', '上饶', '中国 · 江西省', 28.4549, 117.9434, 'Asia/Shanghai', 'shangrao|婺源|三清山'],
  ['yichun-jx', '宜春', '中国 · 江西省', 27.8156, 114.4168, 'Asia/Shanghai', 'yichun'],
  ['jian', '吉安', '中国 · 江西省', 27.113, 114.9929, 'Asia/Shanghai', 'jian|井冈山'],

  // ================= 云南 =================
  ['kunming', '昆明', '中国 · 云南省', 24.8801, 102.8329, 'Asia/Shanghai', 'kunming|km'],
  ['dali', '大理', '中国 · 云南省', 25.6065, 100.2676, 'Asia/Shanghai', 'dali|洱海'],
  ['lijiang', '丽江', '中国 · 云南省', 26.855, 100.2277, 'Asia/Shanghai', 'lijiang'],
  ['xishuangbanna', '西双版纳', '中国 · 云南省', 22.0017, 100.7979, 'Asia/Shanghai', 'xishuangbanna|景洪'],
  ['shangrila', '香格里拉', '中国 · 云南省', 27.8269, 99.706, 'Asia/Shanghai', 'shangrila|迪庆'],
  ['qujing', '曲靖', '中国 · 云南省', 25.49, 103.7962, 'Asia/Shanghai', 'qujing'],
  ['yuxi', '玉溪', '中国 · 云南省', 24.3518, 102.5465, 'Asia/Shanghai', 'yuxi'],
  ['tengchong', '腾冲', '中国 · 云南省', 25.0254, 98.4906, 'Asia/Shanghai', 'tengchong|保山'],
  ['honghe', '蒙自', '中国 · 云南省', 23.3653, 103.3652, 'Asia/Shanghai', 'mengzi|红河|弥勒'],

  // ================= 辽宁 / 吉林 / 黑龙江 =================
  ['shenyang', '沈阳', '中国 · 辽宁省', 41.8057, 123.4315, 'Asia/Shanghai', 'shenyang|sy'],
  ['dalian', '大连', '中国 · 辽宁省', 38.914, 121.6147, 'Asia/Shanghai', 'dalian|dl'],
  ['anshan', '鞍山', '中国 · 辽宁省', 41.1087, 122.9946, 'Asia/Shanghai', 'anshan'],
  ['dandong', '丹东', '中国 · 辽宁省', 40.0008, 124.3544, 'Asia/Shanghai', 'dandong'],
  ['jinzhou', '锦州', '中国 · 辽宁省', 41.1078, 121.127, 'Asia/Shanghai', 'jinzhou'],
  ['yingkou', '营口', '中国 · 辽宁省', 40.667, 122.2354, 'Asia/Shanghai', 'yingkou'],
  ['changchun', '长春', '中国 · 吉林省', 43.8171, 125.3235, 'Asia/Shanghai', 'changchun|cc'],
  ['jilin', '吉林', '中国 · 吉林省', 43.8378, 126.5496, 'Asia/Shanghai', 'jilin'],
  ['yanji', '延吉', '中国 · 吉林省', 42.8913, 129.5089, 'Asia/Shanghai', 'yanji|延边|长白山'],
  ['harbin', '哈尔滨', '中国 · 黑龙江省', 45.8038, 126.535, 'Asia/Shanghai', 'harbin|haerbin|hrb'],
  ['qiqihar', '齐齐哈尔', '中国 · 黑龙江省', 47.3543, 123.9182, 'Asia/Shanghai', 'qiqihar|qiqihaer'],
  ['daqing', '大庆', '中国 · 黑龙江省', 46.5893, 125.1038, 'Asia/Shanghai', 'daqing'],
  ['mudanjiang', '牡丹江', '中国 · 黑龙江省', 44.5517, 129.6331, 'Asia/Shanghai', 'mudanjiang|雪乡'],
  ['mohe', '漠河', '中国 · 黑龙江省', 52.972, 122.5363, 'Asia/Shanghai', 'mohe'],

  // ================= 山西 / 内蒙古 =================
  ['taiyuan', '太原', '中国 · 山西省', 37.8706, 112.5489, 'Asia/Shanghai', 'taiyuan|ty'],
  ['datong', '大同', '中国 · 山西省', 40.0768, 113.3001, 'Asia/Shanghai', 'datong'],
  ['pingyao', '平遥', '中国 · 山西省', 37.1897, 112.1753, 'Asia/Shanghai', 'pingyao|晋中'],
  ['yuncheng', '运城', '中国 · 山西省', 35.0264, 111.007, 'Asia/Shanghai', 'yuncheng'],
  ['linfen', '临汾', '中国 · 山西省', 36.088, 111.519, 'Asia/Shanghai', 'linfen'],
  ['changzhi', '长治', '中国 · 山西省', 36.1954, 113.1163, 'Asia/Shanghai', 'changzhi'],
  ['hohhot', '呼和浩特', '中国 · 内蒙古', 40.8426, 111.7492, 'Asia/Shanghai', 'hohhot|huhehaote|呼市'],
  ['baotou', '包头', '中国 · 内蒙古', 40.6574, 109.8404, 'Asia/Shanghai', 'baotou'],
  ['ordos', '鄂尔多斯', '中国 · 内蒙古', 39.6083, 109.7813, 'Asia/Shanghai', 'ordos|eerduosi'],
  ['hulunbuir', '呼伦贝尔', '中国 · 内蒙古', 49.2153, 119.7657, 'Asia/Shanghai', 'hulunbuir|海拉尔'],
  ['chifeng', '赤峰', '中国 · 内蒙古', 42.2578, 118.8869, 'Asia/Shanghai', 'chifeng'],

  // ================= 广西 / 海南 / 贵州 / 西藏 / 甘青宁新 =================
  ['nanning', '南宁', '中国 · 广西', 22.817, 108.3665, 'Asia/Shanghai', 'nanning|nn'],
  ['guilin', '桂林', '中国 · 广西', 25.2736, 110.29, 'Asia/Shanghai', 'guilin|阳朔'],
  ['liuzhou', '柳州', '中国 · 广西', 24.3255, 109.4159, 'Asia/Shanghai', 'liuzhou'],
  ['beihai', '北海', '中国 · 广西', 21.4813, 109.1199, 'Asia/Shanghai', 'beihai|涠洲岛'],
  ['haikou', '海口', '中国 · 海南省', 20.044, 110.1983, 'Asia/Shanghai', 'haikou'],
  ['sanya', '三亚', '中国 · 海南省', 18.2528, 109.5119, 'Asia/Shanghai', 'sanya|亚龙湾|海棠湾'],
  ['wenchang', '文昌', '中国 · 海南省', 19.5432, 110.7977, 'Asia/Shanghai', 'wenchang'],
  ['wanning', '万宁', '中国 · 海南省', 18.7952, 110.3895, 'Asia/Shanghai', 'wanning'],
  ['guiyang', '贵阳', '中国 · 贵州省', 26.647, 106.6302, 'Asia/Shanghai', 'guiyang|gy'],
  ['zunyi', '遵义', '中国 · 贵州省', 27.7254, 106.9272, 'Asia/Shanghai', 'zunyi'],
  ['anshun', '安顺', '中国 · 贵州省', 26.2531, 105.9476, 'Asia/Shanghai', 'anshun|黄果树'],
  ['lhasa', '拉萨', '中国 · 西藏', 29.65, 91.1, 'Asia/Shanghai', 'lhasa|lasa'],
  ['nyingchi', '林芝', '中国 · 西藏', 29.6491, 94.3615, 'Asia/Shanghai', 'linzhi|nyingchi'],
  ['shigatse', '日喀则', '中国 · 西藏', 29.2669, 88.8806, 'Asia/Shanghai', 'rikaze|shigatse'],
  ['lanzhou', '兰州', '中国 · 甘肃省', 36.0611, 103.8343, 'Asia/Shanghai', 'lanzhou|lz'],
  ['dunhuang', '敦煌', '中国 · 甘肃省', 40.1421, 94.662, 'Asia/Shanghai', 'dunhuang|酒泉'],
  ['tianshui', '天水', '中国 · 甘肃省', 34.5809, 105.7249, 'Asia/Shanghai', 'tianshui'],
  ['zhangye', '张掖', '中国 · 甘肃省', 38.9259, 100.4498, 'Asia/Shanghai', 'zhangye'],
  ['xining', '西宁', '中国 · 青海省', 36.6171, 101.7782, 'Asia/Shanghai', 'xining|青海湖'],
  ['golmud', '格尔木', '中国 · 青海省', 36.4024, 94.9033, 'Asia/Shanghai', 'geermu|golmud'],
  ['yinchuan', '银川', '中国 · 宁夏', 38.4872, 106.2309, 'Asia/Shanghai', 'yinchuan'],
  ['zhongwei', '中卫', '中国 · 宁夏', 37.5002, 105.1967, 'Asia/Shanghai', 'zhongwei|沙坡头'],
  ['urumqi', '乌鲁木齐', '中国 · 新疆', 43.8256, 87.6168, 'Asia/Shanghai', 'urumqi|wulumuqi'],
  ['kashgar', '喀什', '中国 · 新疆', 39.4704, 75.9897, 'Asia/Shanghai', 'kashi|kashgar'],
  ['ili', '伊宁', '中国 · 新疆', 43.9169, 81.3242, 'Asia/Shanghai', 'yining|伊犁|那拉提'],
  ['altay', '阿勒泰', '中国 · 新疆', 47.8449, 88.1412, 'Asia/Shanghai', 'altay|aletai|喀纳斯'],
  ['turpan', '吐鲁番', '中国 · 新疆', 42.9513, 89.1895, 'Asia/Shanghai', 'turpan|tulufan'],
  ['korla', '库尔勒', '中国 · 新疆', 41.7259, 86.1746, 'Asia/Shanghai', 'korla|kuerle|巴音郭楞'],

  // ================= 港澳台 =================
  ['hongkong', '香港', '中国 · 香港', 22.3193, 114.1694, 'Asia/Hong_Kong', 'hong kong|hongkong|hk'],
  ['macau', '澳门', '中国 · 澳门', 22.1987, 113.5439, 'Asia/Macau', 'macau|macao'],
  ['taipei', '台北', '中国 · 台湾', 25.033, 121.5654, 'Asia/Taipei', 'taipei|臺北市|台北市'],
  ['new-taipei', '新北', '中国 · 台湾', 25.012, 121.4657, 'Asia/Taipei', 'new taipei'],
  ['taichung', '台中', '中国 · 台湾', 24.1477, 120.6736, 'Asia/Taipei', 'taichung|臺中'],
  ['kaohsiung', '高雄', '中国 · 台湾', 22.6273, 120.3014, 'Asia/Taipei', 'kaohsiung'],
  ['tainan', '台南', '中国 · 台湾', 22.9997, 120.227, 'Asia/Taipei', 'tainan|臺南'],
  ['hsinchu', '新竹', '中国 · 台湾', 24.8138, 120.9675, 'Asia/Taipei', 'hsinchu'],
  ['hualien', '花莲', '中国 · 台湾', 23.9872, 121.6016, 'Asia/Taipei', 'hualien|花蓮'],

  // ================= 亚太主要城市 =================
  ['tokyo', '东京', '日本 · 东京都', 35.6762, 139.6503, 'Asia/Tokyo', 'tokyo|tyo|東京'],
  ['osaka', '大阪', '日本 · 大阪府', 34.6937, 135.5023, 'Asia/Tokyo', 'osaka'],
  ['kyoto', '京都', '日本 · 京都府', 35.0116, 135.7681, 'Asia/Tokyo', 'kyoto'],
  ['sapporo', '札幌', '日本 · 北海道', 43.0618, 141.3545, 'Asia/Tokyo', 'sapporo|hokkaido'],
  ['fukuoka', '福冈', '日本 · 福冈县', 33.5902, 130.4017, 'Asia/Tokyo', 'fukuoka'],
  ['okinawa', '那霸', '日本 · 冲绳', 26.2124, 127.6809, 'Asia/Tokyo', 'naha|okinawa|冲绳'],
  ['seoul', '首尔', '韩国 · 首尔', 37.5665, 126.978, 'Asia/Seoul', 'seoul|汉城'],
  ['busan', '釜山', '韩国 · 釜山', 35.1796, 129.0756, 'Asia/Seoul', 'busan'],
  ['jeju', '济州', '韩国 · 济州道', 33.4996, 126.5312, 'Asia/Seoul', 'jeju|济州岛'],
  ['singapore', '新加坡', '新加坡', 1.3521, 103.8198, 'Asia/Singapore', 'singapore|sg'],
  ['kuala-lumpur', '吉隆坡', '马来西亚 · 吉隆坡', 3.139, 101.6869, 'Asia/Kuala_Lumpur', 'kuala lumpur|kl'],
  ['penang', '槟城', '马来西亚 · 槟城', 5.4141, 100.3288, 'Asia/Kuala_Lumpur', 'penang|george town'],
  ['johor-bahru', '新山', '马来西亚 · 柔佛', 1.4927, 103.7414, 'Asia/Kuala_Lumpur', 'johor bahru'],
  ['bangkok', '曼谷', '泰国 · 曼谷', 13.7563, 100.5018, 'Asia/Bangkok', 'bangkok|bkk'],
  ['chiang-mai', '清迈', '泰国 · 清迈', 18.7883, 98.9853, 'Asia/Bangkok', 'chiang mai'],
  ['phuket', '普吉', '泰国 · 普吉', 7.8804, 98.3923, 'Asia/Bangkok', 'phuket|普吉岛'],
  ['ho-chi-minh', '胡志明市', '越南 · 胡志明市', 10.8231, 106.6297, 'Asia/Ho_Chi_Minh', 'ho chi minh|ho chi minh city|saigon|西贡|胡志明'],
  ['hanoi', '河内', '越南 · 河内', 21.0278, 105.8342, 'Asia/Bangkok', 'hanoi'],
  ['da-nang', '岘港', '越南 · 岘港', 16.0544, 108.2022, 'Asia/Ho_Chi_Minh', 'da nang|danang'],
  ['jakarta', '雅加达', '印度尼西亚 · 雅加达', -6.2088, 106.8456, 'Asia/Jakarta', 'jakarta'],
  ['bali', '巴厘岛', '印度尼西亚 · 巴厘', -8.6705, 115.2126, 'Asia/Makassar', 'bali|denpasar|登巴萨'],
  ['manila', '马尼拉', '菲律宾 · 马尼拉', 14.5995, 120.9842, 'Asia/Manila', 'manila'],
  ['phnom-penh', '金边', '柬埔寨 · 金边', 11.5564, 104.9282, 'Asia/Phnom_Penh', 'phnom penh'],
  ['new-delhi', '新德里', '印度 · 德里', 28.6139, 77.209, 'Asia/Kolkata', 'new delhi|delhi'],
  ['mumbai', '孟买', '印度 · 马哈拉施特拉', 19.076, 72.8777, 'Asia/Kolkata', 'mumbai'],
  ['bangalore', '班加罗尔', '印度 · 卡纳塔克', 12.9716, 77.5946, 'Asia/Kolkata', 'bangalore|bengaluru'],

  // ================= 大洋洲 =================
  ['sydney', '悉尼', '澳大利亚 · 新南威尔士州', -33.8688, 151.2093, 'Australia/Sydney', 'sydney'],
  ['melbourne', '墨尔本', '澳大利亚 · 维多利亚州', -37.8136, 144.9631, 'Australia/Melbourne', 'melbourne'],
  ['brisbane', '布里斯班', '澳大利亚 · 昆士兰州', -27.4698, 153.0251, 'Australia/Brisbane', 'brisbane'],
  ['perth', '珀斯', '澳大利亚 · 西澳大利亚州', -31.9505, 115.8605, 'Australia/Perth', 'perth'],
  ['auckland', '奥克兰', '新西兰 · 奥克兰', -36.8485, 174.7633, 'Pacific/Auckland', 'auckland'],

  // ================= 北美 =================
  ['new-york', '纽约', '美国 · 纽约州', 40.7128, -74.006, 'America/New_York', 'new york|nyc|ny'],
  ['san-francisco', '旧金山', '美国 · 加利福尼亚州', 37.7749, -122.4194, 'America/Los_Angeles', 'san francisco|sf|硅谷|圣弗朗西斯科|三藩市'],
  ['los-angeles', '洛杉矶', '美国 · 加利福尼亚州', 34.0522, -118.2437, 'America/Los_Angeles', 'los angeles|la'],
  ['seattle', '西雅图', '美国 · 华盛顿州', 47.6062, -122.3321, 'America/Los_Angeles', 'seattle'],
  ['boston', '波士顿', '美国 · 马萨诸塞州', 42.3601, -71.0589, 'America/New_York', 'boston'],
  ['chicago', '芝加哥', '美国 · 伊利诺伊州', 41.8781, -87.6298, 'America/Chicago', 'chicago'],
  ['austin', '奥斯汀', '美国 · 得克萨斯州', 30.2672, -97.7431, 'America/Chicago', 'austin'],
  ['washington-dc', '华盛顿', '美国 · 哥伦比亚特区', 38.9072, -77.0369, 'America/New_York', 'washington|washington dc'],
  ['vancouver', '温哥华', '加拿大 · 不列颠哥伦比亚', 49.2827, -123.1207, 'America/Vancouver', 'vancouver'],
  ['toronto', '多伦多', '加拿大 · 安大略', 43.6532, -79.3832, 'America/Toronto', 'toronto'],
  ['montreal', '蒙特利尔', '加拿大 · 魁北克', 45.5017, -73.5673, 'America/Toronto', 'montreal'],
  ['mexico-city', '墨西哥城', '墨西哥 · 墨西哥城', 19.4326, -99.1332, 'America/Mexico_City', 'mexico city'],

  // ================= 欧洲 / 中东 / 南美 / 非洲 =================
  ['london', '伦敦', '英国 · 英格兰', 51.5072, -0.1276, 'Europe/London', 'london|uk'],
  ['manchester', '曼彻斯特', '英国 · 英格兰', 53.4808, -2.2426, 'Europe/London', 'manchester'],
  ['edinburgh', '爱丁堡', '英国 · 苏格兰', 55.9533, -3.1883, 'Europe/London', 'edinburgh'],
  ['paris', '巴黎', '法国 · 法兰西岛', 48.8566, 2.3522, 'Europe/Paris', 'paris'],
  ['berlin', '柏林', '德国 · 柏林', 52.52, 13.405, 'Europe/Berlin', 'berlin'],
  ['munich', '慕尼黑', '德国 · 巴伐利亚', 48.1351, 11.582, 'Europe/Berlin', 'munich|muenchen'],
  ['frankfurt', '法兰克福', '德国 · 黑森', 50.1109, 8.6821, 'Europe/Berlin', 'frankfurt'],
  ['amsterdam', '阿姆斯特丹', '荷兰 · 北荷兰', 52.3676, 4.9041, 'Europe/Amsterdam', 'amsterdam'],
  ['zurich', '苏黎世', '瑞士 · 苏黎世', 47.3769, 8.5417, 'Europe/Zurich', 'zurich'],
  ['geneva', '日内瓦', '瑞士 · 日内瓦', 46.2044, 6.1432, 'Europe/Zurich', 'geneva'],
  ['rome', '罗马', '意大利 · 拉齐奥', 41.9028, 12.4964, 'Europe/Rome', 'rome|roma'],
  ['milan', '米兰', '意大利 · 伦巴第', 45.4642, 9.19, 'Europe/Rome', 'milan|milano'],
  ['madrid', '马德里', '西班牙 · 马德里', 40.4168, -3.7038, 'Europe/Madrid', 'madrid'],
  ['barcelona', '巴塞罗那', '西班牙 · 加泰罗尼亚', 41.3874, 2.1686, 'Europe/Madrid', 'barcelona'],
  ['lisbon', '里斯本', '葡萄牙 · 里斯本', 38.7223, -9.1393, 'Europe/Lisbon', 'lisbon'],
  ['vienna', '维也纳', '奥地利 · 维也纳', 48.2082, 16.3738, 'Europe/Vienna', 'vienna'],
  ['stockholm', '斯德哥尔摩', '瑞典 · 斯德哥尔摩', 59.3293, 18.0686, 'Europe/Stockholm', 'stockholm'],
  ['copenhagen', '哥本哈根', '丹麦 · 首都大区', 55.6761, 12.5683, 'Europe/Copenhagen', 'copenhagen'],
  ['dublin', '都柏林', '爱尔兰 · 都柏林', 53.3498, -6.2603, 'Europe/Dublin', 'dublin'],
  ['athens', '雅典', '希腊 · 阿提卡', 37.9838, 23.7275, 'Europe/Athens', 'athens'],
  ['istanbul', '伊斯坦布尔', '土耳其 · 伊斯坦布尔', 41.0082, 28.9784, 'Europe/Istanbul', 'istanbul'],
  ['moscow', '莫斯科', '俄罗斯 · 莫斯科', 55.7558, 37.6173, 'Europe/Moscow', 'moscow'],
  ['dubai', '迪拜', '阿联酋 · 迪拜', 25.2048, 55.2708, 'Asia/Dubai', 'dubai'],
  ['riyadh', '利雅得', '沙特阿拉伯 · 利雅得', 24.7136, 46.6753, 'Asia/Riyadh', 'riyadh'],
  ['cairo', '开罗', '埃及 · 开罗', 30.0444, 31.2357, 'Africa/Cairo', 'cairo'],
  ['johannesburg', '约翰内斯堡', '南非 · 豪登', -26.2041, 28.0473, 'Africa/Johannesburg', 'johannesburg'],
  ['sao-paulo', '圣保罗', '巴西 · 圣保罗', -23.5505, -46.6333, 'America/Sao_Paulo', 'sao paulo|são paulo'],
  ['buenos-aires', '布宜诺斯艾利斯', '阿根廷 · 布宜诺斯艾利斯', -34.6037, -58.3816, 'America/Argentina/Buenos_Aires', 'buenos aires'],
];

export function normalizeCitySearchToken(raw: string): string {
  const lower = (raw || '').trim().toLowerCase();
  if (!lower) return '';
  if (/[\u4e00-\u9fff]/.test(lower)) {
    const stripped = lower.replace(/(特别行政区|自治区|自治州|新区|省|市|区|县)$/, '');
    if (stripped.length >= 2) return stripped;
  }
  return lower;
}

const INDEXED_CITIES: IndexedCity[] = CITY_TUPLES.map(
  ([id, name, region, latitude, longitude, timezone, aliases], priority) => {
    const aliasTokens = (aliases || '')
      .split('|')
      .map((s) => normalizeCitySearchToken(s))
      .filter(Boolean);
    return {
      city: {
        id,
        name,
        region,
        latitude,
        longitude,
        timezone,
      },
      nameNorm: normalizeCitySearchToken(name),
      regionNorm: region.toLowerCase(),
      aliasesNorm: aliasTokens,
      priority,
    };
  }
);

export function searchLocalWeatherCities(query: string, limit = 12): WeatherCity[] {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];
  const rawLower = trimmed.toLowerCase();
  const norm = normalizeCitySearchToken(trimmed);
  if (!norm && !rawLower) return [];

  const matches: Array<{ city: WeatherCity; score: number; priority: number }> = [];

  for (const item of INDEXED_CITIES) {
    let score = 0;

    if (
      item.nameNorm === norm ||
      item.city.name.toLowerCase() === rawLower ||
      item.aliasesNorm.includes(norm) ||
      item.aliasesNorm.includes(rawLower)
    ) {
      score = 1000;
    } else if (
      item.nameNorm.startsWith(norm) ||
      item.city.name.toLowerCase().startsWith(rawLower) ||
      item.aliasesNorm.some((a) => a.startsWith(norm) || a.startsWith(rawLower))
    ) {
      score = 800;
    } else if (
      item.nameNorm.includes(norm) ||
      item.city.name.toLowerCase().includes(rawLower) ||
      item.aliasesNorm.some((a) => a.includes(norm) || a.includes(rawLower))
    ) {
      score = 600;
    } else if (item.regionNorm.includes(norm) || item.regionNorm.includes(rawLower)) {
      score = 300;
    }

    if (score > 0) {
      matches.push({ city: item.city, score, priority: item.priority });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.priority - b.priority;
  });

  return matches.slice(0, limit).map((m) => m.city);
}
