import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AccountingAiAdviceReport,
  AccountingAiAdviceSection,
  AccountingAiQuickWin,
  AccountingAsset,
  AccountingAssetKind,
  AccountingCategoryStat,
  AccountingContractInstallment,
  AccountingDiagnosticAlert,
  AccountingImportBatch,
  AccountingIncomeContract,
  AccountingLiability,
  AccountingLiabilityKind,
  AccountingLocalDiagnostics,
  AccountingMerchantStat,
  AccountingMonthlyPoint,
  AccountingRecurringDrain,
  AccountingRole,
  AccountingSnapshot,
  AccountingSource,
  AccountingSourceStat,
  AccountingStoreData,
  AccountingTransaction,
  AccountingTransactionOverride,
  BillOcrParseResult,
  DeepSeekModelId,
  DiscoveredDownloadBill,
} from '../shared/types.js';
const execFileAsync = promisify(execFile);
import { callDeepSeekJson, normalizeDeepSeekModel } from './aiClient.js';
import { resolveProjectRoot } from './store.js';

const PROJECT_ROOT = resolveProjectRoot();
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const ACCOUNTING_PATH = path.join(DATA_DIR, 'accounting.json');
const CONTRACTS_DIR = path.join(DATA_DIR, 'contracts');
const PARSER_SCRIPT = path.join(PROJECT_ROOT, 'server', 'scripts', 'parse_statements.py');

export const EXPENSE_CATEGORIES = [
  '餐饮美食',
  '日用购物',
  '交通出行',
  'AI与软件订阅',
  '数码电器',
  '住房水电',
  '生活服务',
  '医疗健康',
  '文化休闲',
  '旅行住宿',
  '教育培训',
  '保险金融',
  '贷款利息',
  '人情转账',
  '其他支出',
] as const;

export const INCOME_CATEGORIES = [
  '工资薪酬',
  '房租收入',
  '转账收款',
  '红包礼金',
  '理财收益',
  '其他收入',
] as const;

export const SOURCE_LABELS: Record<AccountingSource, string> = {
  alipay: '支付宝',
  wechat: '微信支付',
  cmb: '招商银行',
  abc: '农业银行',
  manual: '手动记账',
};

export interface RawParsedRow {
  source: AccountingSource;
  accountLabel: string;
  occurredAt: string;
  date: string;
  rawDirection: 'out' | 'in' | 'neutral';
  amount: number;
  balanceAfter?: number | null;
  counterparty: string;
  item: string;
  paymentMethod: string;
  rawCategory: string;
  rawStatus: string;
  externalId: string;
  merchantOrderId?: string;
  note?: string;
}

export interface ParsedStatementFile {
  source: AccountingSource;
  accountLabel: string;
  fileName: string;
  dateStart: string;
  dateEnd: string;
  latestBalance?: number | null;
  balanceChecked?: boolean;
  rows: RawParsedRow[];
}

let writeQueue: Promise<unknown> = Promise.resolve();

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function createEmptyAccountingStore(): AccountingStoreData {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    monthlyBudget: 8000,
    batches: [],
    transactions: [],
    assets: [],
    incomeContracts: [],
    liabilities: [],
    aiAdviceHistory: [],
  };
}

export async function readAccountingStore(): Promise<AccountingStoreData> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(ACCOUNTING_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AccountingStoreData>;
    return {
      version: 1,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      monthlyBudget:
        typeof parsed.monthlyBudget === 'number' && parsed.monthlyBudget >= 0
          ? parsed.monthlyBudget
          : 8000,
      batches: Array.isArray(parsed.batches) ? parsed.batches : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      incomeContracts: Array.isArray(parsed.incomeContracts) ? parsed.incomeContracts : [],
      liabilities: Array.isArray(parsed.liabilities) ? parsed.liabilities : [],
      aiAdviceHistory: Array.isArray(parsed.aiAdviceHistory) ? parsed.aiAdviceHistory : [],
    };
  } catch {
    return createEmptyAccountingStore();
  }
}

async function writeAccountingStore(data: AccountingStoreData): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  data.updatedAt = new Date().toISOString();
  const tmpPath = `${ACCOUNTING_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, ACCOUNTING_PATH);
}

export function mutateAccountingStore<T>(
  fn: (store: AccountingStoreData) => T | Promise<T>
): Promise<T> {
  const next = writeQueue.then(async () => {
    const store = await readAccountingStore();
    const result = await fn(store);
    await writeAccountingStore(store);
    return result;
  });
  writeQueue = next.catch(() => {});
  return next;
}

export function buildDeterministicTxId(row: RawParsedRow): string {
  const key = row.externalId
    ? `${row.source}|ext|${row.externalId}|${row.rawDirection}|${row.amount.toFixed(2)}`
    : `${row.source}|${row.occurredAt}|${row.rawDirection}|${row.amount.toFixed(2)}|${row.counterparty}|${row.item}|${row.balanceAfter ?? ''}`;
  const hash = crypto.createHash('sha1').update(key).digest('hex').slice(0, 14);
  return `tx-${row.source}-${hash}`;
}

function normalizeText(s: string): string {
  return (s || '').replace(/\s+/g, ' ').trim();
}

function classifyExpenseCategory(row: Pick<RawParsedRow, 'rawCategory' | 'counterparty' | 'item' | 'paymentMethod'>): string {
  const rawCat = normalizeText(row.rawCategory);
  const blob = `${rawCat} ${row.counterparty} ${row.item}`.toLowerCase();

  // AI / Dev / Cloud / Software subscriptions (prioritize over generic "其他" or "生活服务")
  if (
    /(openai|chatgpt|claude|anthropic|cursor|github|vercel|cloudflare|miyaip|deepseek|zhipu|智谱|minimax|openrouter|volcengine|火山引擎|阿里云|腾讯云|京东云|华为云|百度智能云|七牛|siliconflow|硅基流动|api|中转|代理ip|服务器|云主机|域名|domain|apple\.com|app store|icloud|notion|figma|linear|raycast|setapp|youtube|spotify|netflix|jetbrains|steam|adobe|vpn|梯子|clash|vps|cursor|codex|gemini|google one|google cloud|aws|azure|supabase|railway|netlify|digitalocean|namecheap|porkbun|gandi|续费|会员|vip)/i.test(
      blob
    ) &&
    !/(外卖|餐饮|奶茶|咖啡|美团外卖|饿了么|拉扎斯|打车|地铁|超市|药店)/.test(blob)
  ) {
    return 'AI与软件订阅';
  }

  // Explicit loan interest expense
  if (/(贷款利息|分期利息|利息支出)/.test(blob)) {
    return '贷款利息';
  }
  // Insurance platforms (prioritize over generic "医疗健康" for 微保 / 好医保)
  if (/(腾讯微保|微保|好医保|天天有保)/.test(blob)) {
    return '保险金融';
  }

  // Exact Alipay category mappings
  if (rawCat === '餐饮美食') return '餐饮美食';
  if (rawCat === '交通出行' || rawCat === '爱车养车') return '交通出行';
  if (rawCat === '日用百货' || rawCat === '服饰装扮' || rawCat === '美容美发' || rawCat === '母婴亲子' || rawCat === '家居家装')
    return '日用购物';
  if (rawCat === '数码电器') return '数码电器';
  if (rawCat === '酒店旅游') return '旅行住宿';
  if (rawCat === '医疗健康') return '医疗健康';
  if (rawCat === '教育培训') return '教育培训';
  if (rawCat === '文化休闲' || rawCat === '运动户外') return '文化休闲';
  if (rawCat === '保险') return '保险金融';
  if (rawCat === '住房物业') return '住房水电';
  if (/(电力局|供电|国家电网|电费|水费|自来水|燃气|热力|供暖|房租|租金|物业|宽带)/.test(blob)) {
    return '住房水电';
  }
  if (rawCat === '充值缴费' || rawCat === '生活服务' || rawCat === '商业服务') return '生活服务';
  if (rawCat === '转账红包' || rawCat === '亲友代付') return '人情转账';

  // Keyword classification for WeChat ("商户消费", "扫二维码付款") & direct Bank spending
  if (
    /(拉扎斯|饿了么|美团|淘宝闪购|闪购|luckin|瑞幸|星巴克|starbucks|manner|coffee|tims|seesaw|peet|库迪|霸王茶姬|茶颜|蜜雪|古茗|喜茶|奈雪|茶百道|一点点|沪上阿姨|肯德基|麦当劳|汉堡王|必胜客|塔斯汀|萨莉亚|海底捞|烧烤|火锅|麻辣烫|面馆|米粉|拉面|盖浇饭|快餐|餐饮|美食|饭店|餐厅|小吃|包子|早餐|食堂|烘培|烘焙|面包|蛋糕|水果|零食|好想来|鸣鸣很忙|超市|便利店|罗森|全家|7-11|容大家人|盒马|叮咚|山姆|奥乐齐|菜市场|咖啡|奶茶|饮品|炸鸡|烤肉|韩餐|日料|川菜|湘菜|沙县|兰州|西域风情)/.test(
      blob
    )
  ) {
    return '餐饮美食';
  }
  if (
    /(高德|滴滴|打车|租车|出行|地铁|公交|轨道交通|通卡|交通卡|12306|铁路|火车|高铁|航空|机票|飞猪|携程交通|万桩|超翔科技|奇门电子|充电|电瓶车|电动车|顺泓电动车|哈啰|青桔|美团单车|停车|高速|etc|加油|石化|石油|壳牌|汽车|洗车|养车|途虎)/.test(
      blob
    )
  ) {
    return '交通出行';
  }
  if (
    /(酒店|宾馆|民宿|客栈|亚朵|全季|汉庭|如家|桔子|万豪|希尔顿|携程|去哪儿|同程|爱彼迎|airbnb|景区|门票|旅游|创旅天下)/.test(
      blob
    )
  ) {
    return '旅行住宿';
  }
  if (
    /(医院|诊所|卫生|药房|药店|大药房|体检|口腔|牙科|眼科|美团买药|阿里健康|京东健康|医保|挂号|门诊|康复)/.test(
      blob
    )
  ) {
    return '医疗健康';
  }
  if (
    /(房租|租金|物业|水费|电费|燃气|宽带|国家电网|供电|自来水|热力|供暖|自如|贝壳|链家|公寓)/.test(
      blob
    )
  ) {
    return '住房水电';
  }
  if (
    /(苹果|apple|华为|小米|联想|戴尔|索尼|大疆|罗技|数码|电子|电脑|手机|平板|耳机|键盘|鼠标|显示器|充电器|数据线|配件|相机|显卡|硬盘)/.test(
      blob
    )
  ) {
    return '数码电器';
  }
  if (
    /(电影|影院|影城|猫眼|淘票票|大麦|演出|音乐|网易云|qq音乐|哔哩哔哩|bilibili|爱奇艺|腾讯视频|优酷|芒果tv|微信读书|得到|喜马拉雅|书店|图书|游戏|台球|网吧|ktv|健身|游泳|羽毛球|剧本杀|密室)/.test(
      blob
    )
  ) {
    return '文化休闲';
  }
  if (
    /(大学|学院|学校|教育|培训|课程|考试|报名|学费|教材|新华书店|多邻国|学堂)/.test(blob)
  ) {
    return '教育培训';
  }
  if (
    /(保险|天天有保|平安|人保|太保|泰康|众安|水滴|相互宝|医保保|车险|意外险)/.test(blob)
  ) {
    return '保险金融';
  }
  if (
    /(话费|中国移动|中国联通|中国电信|广电|顺丰|中通|圆通|韵达|申通|极兔|菜鸟|邮政|ems|快递|理发|美发|洗衣|干洗|家政|维修|开锁|打印|复印|照相)/.test(
      blob
    )
  ) {
    return '生活服务';
  }
  if (
    /(淘宝|天猫|京东|拼多多|多多支付|抖音|中融小额贷款|海豚小额贷款|快手|得物|唯品会|小红书|网银在线|品牌好货|名创优品|屈臣氏|无印良品|优衣库|迪卡侬|百货|商贸|商城|购物|日用|服饰|鞋|箱包|工艺品|礼品|家居|鲜花|宠物|猫粮|狗粮|乳铁蛋白|电子商务)/.test(
      blob
    )
  ) {
    return '日用购物';
  }
  if (
    /(转账|红包|亲情卡|亲属卡|群收款)/.test(rawCat) ||
    /(微信转账|微信红包|群收款)/.test(blob)
  ) {
    return '人情转账';
  }

  return '其他支出';
}

function getEnvKeywordList(envName: string): string[] {
  const raw = process.env[envName]?.trim() || '';
  if (!raw) return [];
  return raw
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function classifyIncomeCategory(row: Pick<RawParsedRow, 'rawCategory' | 'counterparty' | 'item'>): string {
  const blob = `${row.rawCategory} ${row.counterparty} ${row.item}`.toLowerCase();
  const extraSalary = getEnvKeywordList('STILLWATER_EXTRA_SALARY_KEYWORDS').some((k) =>
    blob.includes(k.toLowerCase())
  );
  if (extraSalary || /(代发工资|代发款项|工资|薪资|奖金|绩效|补贴|津贴)/.test(blob)) {
    return '工资薪酬';
  }
  const extraRent = getEnvKeywordList('STILLWATER_EXTRA_RENT_KEYWORDS').some((k) =>
    blob.includes(k.toLowerCase())
  );
  if (extraRent || /(房租|租金|租房中介|租车位|车位)/.test(blob)) {
    return '房租收入';
  }
  if (/(收益发放|账户结息|结息|利息|鼓励金|分红|红利|返现|立减返)/.test(blob)) {
    return '理财收益';
  }
  if (row.item === '转账' || /(微信转账|汇入汇款|收款|代付|群收款)/.test(blob)) {
    return '转账收款';
  }
  if (/(红包|礼金)/.test(blob)) {
    return '红包礼金';
  }
  if (/转账/.test(blob)) {
    return '转账收款';
  }
  return '其他收入';
}

function classifySingleRow(row: RawParsedRow): {
  role: AccountingRole;
  roleReason: string;
  category: string;
} {
  const status = normalizeText(row.rawStatus);
  const rawCat = normalizeText(row.rawCategory);
  const cp = normalizeText(row.counterparty);
  const item = normalizeText(row.item);
  const blob = `${rawCat} ${cp} ${item}`;

  // 1. Manual transactions keep explicit direction
  if (row.source === 'manual') {
    if (row.rawDirection === 'in') {
      return {
        role: 'income',
        roleReason: '手动记账收入',
        category: rawCat || classifyIncomeCategory(row),
      };
    }
    if (row.rawDirection === 'neutral') {
      return {
        role: 'transfer',
        roleReason: '手动内部转账',
        category: rawCat || '内部互转',
      };
    }
    return {
      role: 'expense',
      roleReason: '手动记账支出',
      category: rawCat || classifyExpenseCategory(row),
    };
  }

  // 2. Ignored / failed / closed / frozen rows
  if (
    row.amount <= 0 ||
    /^(交易关闭|还款失败|冻结成功|解冻成功|芝麻免押下单成功|已取消|交易失败)$/.test(status)
  ) {
    return {
      role: 'ignored',
      roleReason: status || '零金额或未成交订单',
      category: '已忽略',
    };
  }

  // 3. Alipay specific rules
  if (row.source === 'alipay') {
    if (status === '退款成功' || rawCat === '退款') {
      return {
        role: 'refund',
        roleReason: '支付宝消费退款（自动冲减总支出）',
        category: '退款冲销',
      };
    }
    if (row.rawDirection === 'neutral') {
      if (/(收益发放|利息)/.test(item)) {
        return {
          role: 'income',
          roleReason: '余额宝/理财收益',
          category: '理财收益',
        };
      }
      if (/(还款|信用借还|花呗|借呗)/.test(blob)) {
        return {
          role: 'transfer',
          roleReason: '支付宝信用/花呗/信用卡还款（避免与消费重复）',
          category: '信用还款',
        };
      }
      if (/(投资理财|余额宝|基金|余利宝|蚂蚁财富)/.test(blob)) {
        return {
          role: 'transfer',
          roleReason: '支付宝理财/余额宝申赎流转',
          category: '理财申赎',
        };
      }
      return {
        role: 'transfer',
        roleReason: '支付宝不计收支内部流转',
        category: '内部互转',
      };
    }
    if (row.rawDirection === 'out') {
      if (
        rawCat === '账户存取' ||
        /(支付宝小荷包|小荷包-转入|小荷包-转出|余额宝转入|转入余额宝|提现|充值到余额|花呗还款|信用卡还款)/.test(blob)
      ) {
        return {
          role: 'transfer',
          roleReason: '账户存取/小荷包/还款内部流转',
          category: /(还款)/.test(blob) ? '信用还款' : '内部互转',
        };
      }
      return {
        role: 'expense',
        roleReason: '支付宝消费支出',
        category: classifyExpenseCategory(row),
      };
    }
    if (/(支付宝小荷包|小荷包-转出|小荷包-转入)/.test(blob)) {
      return {
        role: 'transfer',
        roleReason: '支付宝小荷包自有账户转出/转入（不计入收入）',
        category: '内部互转',
      };
    }
    return {
      role: 'income',
      roleReason: '支付宝入账收入',
      category: classifyIncomeCategory(row),
    };
  }

  // 4. WeChat Pay specific rules
  if (row.source === 'wechat') {
    if (
      rawCat.endsWith('-退款') ||
      /退款/.test(rawCat) ||
      (row.rawDirection === 'in' && /(已全额退款|已退款|对方已退还)/.test(status))
    ) {
      return {
        role: 'refund',
        roleReason: '微信消费/充电/转账退款（自动冲减总支出）',
        category: '退款冲销',
      };
    }
    if (
      row.rawDirection === 'neutral' ||
      /(零钱提现|零钱充值|零钱通|理财通|信用卡还款|分付还款|转入零钱通|零钱通转出)/.test(blob)
    ) {
      return {
        role: 'transfer',
        roleReason: '微信零钱/理财通/还款内部流转',
        category: /还款/.test(blob)
          ? '信用还款'
          : /(理财通|零钱通)/.test(blob)
            ? '理财申赎'
            : '内部互转',
      };
    }
    if (row.rawDirection === 'out') {
      return {
        role: 'expense',
        roleReason: '微信支付支出',
        category: classifyExpenseCategory(row),
      };
    }
    return {
      role: 'income',
      roleReason: '微信收款/红包收入',
      category: classifyIncomeCategory(row),
    };
  }

  // 5. Bank statements (ABC / CMB)
  // 5a. Credit / loan repayments (skip 美团月付 / 抖音月付 since their granular bills aren't imported separately)
  if (
    !/(美团月付|美团金融|抖音月付)/.test(blob) &&
    (/(信用卡还款|跨行还款-掌上生活|跨行还款-手机银行|跨行还款|支付宝信贷业务待还款|京东白条|金条业务|花呗还款|借呗还款|^还款$)/.test(blob) || cp === '还款')
  ) {
    return {
      role: 'transfer',
      roleReason: '银行端信用卡/消费贷还款（消费已在支付端记账）',
      category: '信用还款',
    };
  }
  // 5b. Investment / funds / securities / fixed deposits
  if (
    /(蚂蚁（杭州）基金|基金销售|银证转账|第三方存管|享定存|朝朝宝|理财通|财付通理财|证券|国寿安保|余额宝)/.test(
      blob
    )
  ) {
    return {
      role: 'transfer',
      roleReason: '银行端基金/理财/定存/银证内部流转',
      category: '理财申赎',
    };
  }
  // 5c. Own-account transfers (self-to-self between bank cards / Alipay / WeChat withdrawals)
  // Note: ABC uses summary "转存" for BOTH own-account and third-party bank transfers (e.g. rent).
  // Only treat "转存" as internal transfer when counterparty is self (本人 or configured owner names) or blank!
  const ownerNames = getEnvKeywordList('STILLWATER_OWNER_NAMES');
  const matchesOwner = (text: string) =>
    ownerNames.some((n) => text.includes(n));
  if (
    matchesOwner(blob) ||
    /(零钱提现|零钱充值|微信零钱|支付宝余额提现|本人账户|内部互转)/.test(blob) ||
    (/转存/.test(blob) && (!cp || /本人/.test(cp) || matchesOwner(cp)))
  ) {
    return {
      role: 'transfer',
      roleReason: '同名账户/银行卡与钱包之间内部互转',
      category: '内部互转',
    };
  }
  // 5d. Bank refunds & reversals (冲补账处理)
  if (/退款|冲补账/.test(rawCat) || /退款|冲补账/.test(item)) {
    return {
      role: 'refund',
      roleReason: '银行卡直连退款/冲补账（自动冲减总支出）',
      category: '退款冲销',
    };
  }
  if (row.rawDirection === 'in') {
    return {
      role: 'income',
      roleReason: `${SOURCE_LABELS[row.source]}入账收入`,
      category: classifyIncomeCategory(row),
    };
  }
  return {
    role: 'expense',
    roleReason: `${SOURCE_LABELS[row.source]}直连支出`,
    category: classifyExpenseCategory(row),
  };
}

function parseTimestampMs(occurredAt: string): number {
  const norm = occurredAt.includes(' ') ? occurredAt.replace(' ', 'T') : `${occurredAt}T00:00:00`;
  const ms = Date.parse(norm);
  return Number.isFinite(ms) ? ms : 0;
}

function dayDiff(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((a - b) / 86_400_000);
}

function extractCardTail(text: string): string | null {
  const parenMatch = (text || '').match(/[（(](\d{4})[)）]/);
  if (parenMatch) return parenMatch[1];
  const wordMatch = (text || '').match(/(?:尾号\s*|[*]+|\b)(\d{4})\b/);
  return wordMatch ? wordMatch[1] : null;
}

function detectBankTailInPaymentMethod(
  paymentMethod: string,
  source: 'abc' | 'cmb',
  bankAccountLabel = ''
): boolean {
  const pm = paymentMethod || '';
  const bankMatch =
    source === 'abc'
      ? /(农业银行|农行)/.test(pm)
      : /(招商银行|招行)/.test(pm);
  if (!bankMatch) return false;
  const expectedTail = extractCardTail(bankAccountLabel);
  if (!expectedTail) return true;
  const pmTail = extractCardTail(pm);
  return pmTail ? pmTail === expectedTail : true;
}

function hasDiscountMarker(paymentMethod: string): boolean {
  return /(&|立减|红包|券|优惠|抵扣|积分)/.test(paymentMethod || '');
}

/**
 * Re-run deterministic classification + cross-channel deduplication across all transactions.
 * Preserves any user `manualOverride` untouched.
 */
export function reconcileTransactions(transactions: AccountingTransaction[]): AccountingTransaction[] {
  // Step 1: Reset auto-derived fields (preserve manual overrides cleanly)
  const working = transactions.map((tx) => {
    const base = classifySingleRow({
      source: tx.source,
      accountLabel: tx.accountLabel,
      occurredAt: tx.occurredAt,
      date: tx.date,
      rawDirection: tx.rawDirection,
      amount: tx.amount,
      balanceAfter: tx.balanceAfter,
      counterparty: tx.counterparty,
      item: tx.item,
      paymentMethod: tx.paymentMethod,
      rawCategory: tx.rawCategory,
      rawStatus: tx.rawStatus,
      externalId: tx.externalId,
      merchantOrderId: tx.merchantOrderId,
      note: tx.note,
    });
    return {
      ...tx,
      role: base.role,
      roleReason: base.roleReason,
      category: base.category,
      linkedTxId: undefined as string | undefined,
    };
  });

  // Compute imported wallet date coverage windows so bank tx outside wallet coverage aren't blindly dropped
  const walletRanges: Record<'alipay' | 'wechat', { min: string; max: string } | null> = {
    alipay: null,
    wechat: null,
  };
  for (const src of ['alipay', 'wechat'] as const) {
    const dates = working
      .filter((t) => t.source === src && t.date)
      .map((t) => t.date)
      .sort();
    if (dates.length > 0) {
      walletRanges[src] = { min: dates[0], max: dates[dates.length - 1] };
    }
  }

  // Index wallet transactions that can mirror bank debits/credits
  const walletTxs = working.filter(
    (t) => (t.source === 'alipay' || t.source === 'wechat') && t.role !== 'ignored'
  );
  const usedWalletIds = new Set<string>();

  const bankTxs = working.filter(
    (t) => (t.source === 'abc' || t.source === 'cmb') && t.role !== 'transfer' && t.role !== 'ignored'
  );

  // Pass A: Exact card-bound 1-to-1 match (ABC / CMB dynamic card tail)
  for (const bankTx of bankTxs) {
    const bankSrc = bankTx.source as 'abc' | 'cmb';
    const bankMs = parseTimestampMs(bankTx.occurredAt);
    const bankHasTime = !bankTx.occurredAt.endsWith('00:00:00');
    const summaryIsWallet =
      bankSrc === 'abc'
        ? /^(支付宝|微信支付|财付通)$/.test(bankTx.rawCategory)
        : /(快捷支付|银联快捷支付|快捷退款|微信转账|支付宝)/.test(
            `${bankTx.rawCategory} ${bankTx.counterparty}`
          );

    // Filter candidate wallet transactions
    let bestCandidate: AccountingTransaction | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const wTx of walletTxs) {
      if (usedWalletIds.has(wTx.id)) continue;

      // Must match card tail OR be a refund/neutral row where wallet left paymentMethod blank
      const exactCard = detectBankTailInPaymentMethod(
        wTx.paymentMethod,
        bankSrc,
        bankTx.accountLabel
      );
      const allowBlankCardRefund =
        !wTx.paymentMethod && wTx.role === 'refund' && bankTx.rawDirection === 'in';
      if (!exactCard && !allowBlankCardRefund) continue;

      // Direction match: bank out <-> wallet out; bank in <-> wallet in or refund
      const dirMatch =
        (bankTx.rawDirection === 'out' && wTx.rawDirection === 'out') ||
        (bankTx.rawDirection === 'in' && (wTx.rawDirection === 'in' || wTx.role === 'refund'));
      if (!dirMatch) continue;

      // Amount match: exact within ¥0.01
      const amtDiff = Math.abs(bankTx.amount - wTx.amount);
      if (amtDiff >= 0.02) continue;

      // Date/time proximity
      const dDiff = Math.abs(dayDiff(bankTx.date, wTx.date));
      if (bankSrc === 'abc' && bankHasTime) {
        const secDiff = Math.abs(bankMs - parseTimestampMs(wTx.occurredAt)) / 1000;
        if (secDiff > 86_400) continue; // within 24h
        const score = secDiff + (exactCard ? 0 : 1000);
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = wTx;
        }
      } else {
        // CMB only has booking date (can lag 0-2 days after wallet payment time)
        if (dDiff > 2) continue;
        // Prefer exact same day + counterparty keyword hint
        const cpHint =
          bankTx.counterparty &&
          (wTx.counterparty.includes(bankTx.counterparty.slice(0, 3)) ||
            bankTx.counterparty.includes(wTx.counterparty.slice(0, 3)))
            ? -0.5
            : 0;
        const score = dDiff * 10 + (exactCard ? 0 : 5) + cpHint;
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = wTx;
        }
      }
    }

    if (bestCandidate) {
      usedWalletIds.add(bestCandidate.id);
      bankTx.role = 'duplicate_channel';
      bankTx.category = '跨端重复';
      bankTx.linkedTxId = bestCandidate.id;
      bankTx.roleReason = `已与${SOURCE_LABELS[bestCandidate.source]}（${bestCandidate.counterparty || bestCandidate.item}）匹配去重，保留消费明细端`;
      continue;
    }

    // Pass B: Discount/立减金 fuzzy match for ABC (has exact HH:mm:ss) & CMB wallet pass-throughs
    if (summaryIsWallet) {
      let fuzzyCandidate: AccountingTransaction | null = null;
      let fuzzyScore = Number.POSITIVE_INFINITY;

      for (const wTx of walletTxs) {
        if (usedWalletIds.has(wTx.id)) continue;
        if (!detectBankTailInPaymentMethod(wTx.paymentMethod, bankSrc, bankTx.accountLabel)) continue;
        if (bankTx.rawDirection !== 'out' || wTx.rawDirection !== 'out') continue;

        // Bank debit is slightly less than wallet order amount due to bank 立减金/券
        const diff = round2(wTx.amount - bankTx.amount);
        const allowDiscount =
          diff > 0 && diff <= Math.max(20, wTx.amount * 0.35) && hasDiscountMarker(wTx.paymentMethod);
        if (!allowDiscount) continue;

        if (bankSrc === 'abc' && bankHasTime) {
          const secDiff = Math.abs(bankMs - parseTimestampMs(wTx.occurredAt)) / 1000;
          if (secDiff > 300) continue; // within 5 minutes
          if (secDiff < fuzzyScore) {
            fuzzyScore = secDiff;
            fuzzyCandidate = wTx;
          }
        } else {
          const dDiff = Math.abs(dayDiff(bankTx.date, wTx.date));
          if (dDiff > 1) continue;
          const score = dDiff * 100 + diff;
          if (score < fuzzyScore) {
            fuzzyScore = score;
            fuzzyCandidate = wTx;
          }
        }
      }

      if (fuzzyCandidate) {
        usedWalletIds.add(fuzzyCandidate.id);
        bankTx.role = 'duplicate_channel';
        bankTx.category = '跨端重复';
        bankTx.linkedTxId = fuzzyCandidate.id;
        bankTx.roleReason = `与${SOURCE_LABELS[fuzzyCandidate.source]}含立减/红包订单匹配去重（实扣差额 ¥${round2(fuzzyCandidate.amount - bankTx.amount).toFixed(2)}）`;
        continue;
      }

      // Pass C: ABC rows explicitly labeled 支付宝/微信支付/财付通 inside imported wallet window
      // where the wallet row was neutral/closed or paid via multi-channel combo
      if (bankSrc === 'abc') {
        const targetWallet: 'alipay' | 'wechat' | null =
          bankTx.rawCategory === '支付宝'
            ? 'alipay'
            : bankTx.rawCategory === '微信支付' || bankTx.rawCategory === '财付通'
              ? 'wechat'
              : null;
        const range = targetWallet ? walletRanges[targetWallet] : null;
        if (targetWallet && range && bankTx.date >= range.min && bankTx.date <= range.max) {
          // Check if ANY wallet tx (including neutral/refund) happened within ±120s with exact same amount
          const nearSameAmt = working.find(
            (w) =>
              w.source === targetWallet &&
              !usedWalletIds.has(w.id) &&
              Math.abs(w.amount - bankTx.amount) < 0.02 &&
              Math.abs(bankMs - parseTimestampMs(w.occurredAt)) / 1000 <= 180
          );
          if (nearSameAmt) {
            usedWalletIds.add(nearSameAmt.id);
            bankTx.role = 'duplicate_channel';
            bankTx.category = '跨端重复';
            bankTx.linkedTxId = nearSameAmt.id;
            bankTx.roleReason = `与${SOURCE_LABELS[targetWallet]}同秒同额流水匹配去重`;
          }
        }
      }
    }
  }

  // Step 3: Re-apply any user manual overrides last so user edits always win
  for (const tx of working) {
    if (tx.manualOverride) {
      if (tx.manualOverride.role) {
        tx.role = tx.manualOverride.role;
        tx.roleReason = '用户手动调整';
      }
      if (tx.manualOverride.category) {
        tx.category = tx.manualOverride.category;
      }
      if (typeof tx.manualOverride.note === 'string') {
        tx.note = tx.manualOverride.note;
      }
      if (typeof tx.manualOverride.counterparty === 'string' && tx.manualOverride.counterparty.trim()) {
        tx.counterparty = tx.manualOverride.counterparty.trim();
      }
      if (typeof tx.manualOverride.item === 'string' && tx.manualOverride.item.trim()) {
        tx.item = tx.manualOverride.item.trim();
      }
    }
  }

  // Sort newest first
  working.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
  return working;
}

export async function runPythonStatementParser(
  files: Array<{ path: string; fileName: string; source?: string; password?: string }>
): Promise<ParsedStatementFile[]> {
  if (!fsSync.existsSync(PARSER_SCRIPT)) {
    throw new Error(`找不到账单解析脚本：${PARSER_SCRIPT}`);
  }
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [PARSER_SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `账单解析脚本退出码 ${code}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as { results: ParsedStatementFile[] };
        resolve(parsed.results || []);
      } catch (e) {
        reject(new Error(`账单解析输出 JSON 异常：${String(e)}`));
      }
    });
    // Pass paths + passwords ONLY via stdin JSON (never CLI args)
    child.stdin.write(JSON.stringify({ files }));
    child.stdin.end();
  });
}

export async function importStatementFiles(
  files: Array<{ path: string; fileName: string; source?: string; password?: string }>
): Promise<{ batches: AccountingImportBatch[]; snapshot: AccountingSnapshot }> {
  const parsedFiles = await runPythonStatementParser(files);

  const createdBatches: AccountingImportBatch[] = [];
  await mutateAccountingStore((store) => {
    const existingById = new Map(store.transactions.map((t) => [t.id, t]));
    const importedAt = new Date().toISOString();

    for (const pf of parsedFiles) {
      const batchId = `batch-${pf.source}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
      let addedCount = 0;
      let skippedCount = 0;

      for (const raw of pf.rows) {
        const id = buildDeterministicTxId(raw);
        if (existingById.has(id)) {
          skippedCount += 1;
          continue;
        }
        const tx: AccountingTransaction = {
          id,
          source: raw.source,
          accountLabel: raw.accountLabel,
          occurredAt: raw.occurredAt,
          date: raw.date,
          month: raw.date.slice(0, 7),
          rawDirection: raw.rawDirection,
          amount: round2(raw.amount),
          balanceAfter: raw.balanceAfter ?? null,
          counterparty: raw.counterparty,
          item: raw.item,
          paymentMethod: raw.paymentMethod,
          rawCategory: raw.rawCategory,
          rawStatus: raw.rawStatus,
          externalId: raw.externalId,
          merchantOrderId: raw.merchantOrderId || '',
          role: 'expense',
          roleReason: '',
          category: '其他支出',
          note: raw.note || '',
          batchId,
        };
        existingById.set(id, tx);
        addedCount += 1;
      }

      const batch: AccountingImportBatch = {
        id: batchId,
        source: pf.source,
        accountLabel: pf.accountLabel,
        fileName: pf.fileName,
        importedAt,
        dateStart: pf.dateStart,
        dateEnd: pf.dateEnd,
        rawCount: pf.rows.length,
        addedCount,
        skippedCount,
        latestBalance: pf.latestBalance ?? null,
        balanceChecked: pf.balanceChecked ?? true,
      };
      store.batches.unshift(batch);
      createdBatches.push(batch);
    }

    store.transactions = reconcileTransactions(Array.from(existingById.values()));
  });

  const snapshot = await getAccountingSnapshot();
  return { batches: createdBatches, snapshot };
}

export async function importUploadedStatementBase64(input: {
  fileName: string;
  contentBase64: string;
  source?: string;
  password?: string;
}): Promise<{ batches: AccountingImportBatch[]; snapshot: AccountingSnapshot }> {
  const safeExt = path.extname(input.fileName || '').toLowerCase() || '.bin';
  if (!['.zip', '.csv', '.xlsx', '.pdf'].includes(safeExt)) {
    throw new Error(`不支持的文件格式：${safeExt}（仅支持 .zip / .csv / .xlsx / .pdf）`);
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-upload-'));
  const tmpFile = path.join(tmpDir, `upload${safeExt}`);
  try {
    const buf = Buffer.from(input.contentBase64, 'base64');
    await fs.writeFile(tmpFile, buf);
    return await importStatementFiles([
      {
        path: tmpFile,
        fileName: input.fileName,
        source: input.source || 'auto',
        password: input.password || '',
      },
    ]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function addManualTransaction(input: {
  date: string;
  time?: string;
  role: 'expense' | 'income' | 'transfer';
  amount: number;
  category: string;
  counterparty: string;
  item?: string;
  paymentMethod?: string;
  note?: string;
}): Promise<AccountingTransaction> {
  const date = input.date.trim().slice(0, 10);
  const time = (input.time || '12:00:00').trim();
  const occurredAt = `${date} ${time.length === 5 ? `${time}:00` : time}`;
  const amount = round2(Math.abs(Number(input.amount) || 0));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || amount <= 0) {
    throw new Error('请输入有效的日期和大于 0 的金额');
  }

  const id = `tx-manual-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const rawDirection = input.role === 'income' ? 'in' : input.role === 'transfer' ? 'neutral' : 'out';

  const tx: AccountingTransaction = {
    id,
    source: 'manual',
    accountLabel: '手动记账',
    occurredAt,
    date,
    month: date.slice(0, 7),
    rawDirection,
    amount,
    balanceAfter: null,
    counterparty: input.counterparty.trim() || '手动记录',
    item: (input.item || '').trim() || input.category,
    paymentMethod: (input.paymentMethod || '现金/手动').trim(),
    rawCategory: input.category,
    rawStatus: '手动录入',
    externalId: id,
    role: input.role,
    roleReason: '手动记账',
    category: input.category,
    note: (input.note || '').trim(),
    batchId: 'manual',
    manualOverride: {
      role: input.role,
      category: input.category,
      note: (input.note || '').trim(),
    },
  };

  await mutateAccountingStore((store) => {
    store.transactions.unshift(tx);
    store.transactions = reconcileTransactions(store.transactions);
  });
  return tx;
}

export async function updateTransactionOverride(
  id: string,
  override: AccountingTransactionOverride
): Promise<AccountingTransaction | null> {
  let updated: AccountingTransaction | null = null;
  await mutateAccountingStore((store) => {
    const target = store.transactions.find((t) => t.id === id);
    if (!target) return;
    target.manualOverride = {
      ...(target.manualOverride || {}),
      ...(override.role ? { role: override.role } : {}),
      ...(override.category ? { category: override.category } : {}),
      ...(typeof override.note === 'string' ? { note: override.note } : {}),
      ...(typeof override.counterparty === 'string' && override.counterparty.trim()
        ? { counterparty: override.counterparty.trim() }
        : {}),
      ...(typeof override.item === 'string' && override.item.trim()
        ? { item: override.item.trim() }
        : {}),
    };
    store.transactions = reconcileTransactions(store.transactions);
    updated = store.transactions.find((t) => t.id === id) || null;
  });
  return updated;
}

export async function deleteAccountingTransaction(id: string): Promise<boolean> {
  let removed = false;
  await mutateAccountingStore((store) => {
    const before = store.transactions.length;
    store.transactions = store.transactions.filter((t) => t.id !== id);
    removed = store.transactions.length < before;
    if (removed) {
      store.transactions = reconcileTransactions(store.transactions);
    }
  });
  return removed;
}

export async function updateAccountingBudget(monthlyBudget: number): Promise<number> {
  const safe = Math.max(0, round2(Number(monthlyBudget) || 0));
  await mutateAccountingStore((store) => {
    store.monthlyBudget = safe;
  });
  return safe;
}

export function buildAccountingSnapshot(store: AccountingStoreData): AccountingSnapshot {
  const txs = store.transactions;

  let grossExpense = 0;
  let refundOffset = 0;
  let totalIncome = 0;
  let expenseCount = 0;
  let incomeCount = 0;
  let refundCount = 0;
  let transferCount = 0;
  let transferAmount = 0;
  let duplicateCount = 0;
  let duplicateAmount = 0;
  let ignoredCount = 0;

  const monthMap = new Map<string, AccountingMonthlyPoint>();
  const expCatMap = new Map<string, { amount: number; count: number }>();
  const incCatMap = new Map<string, { amount: number; count: number }>();
  const merchantMap = new Map<
    string,
    { amount: number; count: number; category: string; sources: Set<AccountingSource> }
  >();
  const srcMap = new Map<
    AccountingSource,
    {
      rawCount: number;
      grossExp: number;
      refund: number;
      income: number;
      transferCount: number;
      duplicateCount: number;
      minDate: string;
      maxDate: string;
    }
  >();

  let minDate = '';
  let maxDate = '';

  for (const tx of txs) {
    if (tx.date) {
      if (!minDate || tx.date < minDate) minDate = tx.date;
      if (!maxDate || tx.date > maxDate) maxDate = tx.date;
    }

    const ss = srcMap.get(tx.source) ?? {
      rawCount: 0,
      grossExp: 0,
      refund: 0,
      income: 0,
      transferCount: 0,
      duplicateCount: 0,
      minDate: '',
      maxDate: '',
    };
    ss.rawCount += 1;
    if (tx.date) {
      if (!ss.minDate || tx.date < ss.minDate) ss.minDate = tx.date;
      if (!ss.maxDate || tx.date > ss.maxDate) ss.maxDate = tx.date;
    }

    const mp = monthMap.get(tx.month) ?? {
      month: tx.month,
      grossExpense: 0,
      refundOffset: 0,
      netExpense: 0,
      income: 0,
      netCashflow: 0,
      txCount: 0,
    };

    if (tx.role === 'expense') {
      grossExpense += tx.amount;
      expenseCount += 1;
      ss.grossExp += tx.amount;
      mp.grossExpense += tx.amount;
      mp.txCount += 1;

      const ec = expCatMap.get(tx.category) ?? { amount: 0, count: 0 };
      ec.amount += tx.amount;
      ec.count += 1;
      expCatMap.set(tx.category, ec);

      const mName = (tx.counterparty || tx.item || '未知商户').trim();
      const mc = merchantMap.get(mName) ?? {
        amount: 0,
        count: 0,
        category: tx.category,
        sources: new Set<AccountingSource>(),
      };
      mc.amount += tx.amount;
      mc.count += 1;
      mc.sources.add(tx.source);
      merchantMap.set(mName, mc);
    } else if (tx.role === 'refund') {
      refundOffset += tx.amount;
      refundCount += 1;
      ss.refund += tx.amount;
      mp.refundOffset += tx.amount;
    } else if (tx.role === 'income') {
      totalIncome += tx.amount;
      incomeCount += 1;
      ss.income += tx.amount;
      mp.income += tx.amount;
      mp.txCount += 1;

      const ic = incCatMap.get(tx.category) ?? { amount: 0, count: 0 };
      ic.amount += tx.amount;
      ic.count += 1;
      incCatMap.set(tx.category, ic);
    } else if (tx.role === 'transfer') {
      transferCount += 1;
      transferAmount += tx.amount;
      ss.transferCount += 1;
    } else if (tx.role === 'duplicate_channel') {
      duplicateCount += 1;
      duplicateAmount += tx.amount;
      ss.duplicateCount += 1;
    } else {
      ignoredCount += 1;
    }

    srcMap.set(tx.source, ss);
    if (tx.month) monthMap.set(tx.month, mp);
  }

  grossExpense = round2(grossExpense);
  refundOffset = round2(refundOffset);
  const netExpense = round2(Math.max(0, grossExpense - refundOffset));
  totalIncome = round2(totalIncome);
  const netCashflow = round2(totalIncome - netExpense);
  const savingsRate = totalIncome > 0 ? round2((netCashflow / totalIncome) * 100) : 0;

  const monthlySeries: AccountingMonthlyPoint[] = Array.from(monthMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => {
      const ge = round2(m.grossExpense);
      const rf = round2(m.refundOffset);
      const ne = round2(Math.max(0, ge - rf));
      const inc = round2(m.income);
      return {
        month: m.month,
        grossExpense: ge,
        refundOffset: rf,
        netExpense: ne,
        income: inc,
        netCashflow: round2(inc - ne),
        txCount: m.txCount,
      };
    });

  const activeMonths = monthlySeries.filter((m) => m.netExpense > 0).length || 1;
  const avgMonthlyExpense = round2(netExpense / activeMonths);

  const expenseCategories: AccountingCategoryStat[] = Array.from(expCatMap.entries())
    .map(([category, v]) => ({
      category,
      amount: round2(v.amount),
      count: v.count,
      share: grossExpense > 0 ? round2((v.amount / grossExpense) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const incomeCategories: AccountingCategoryStat[] = Array.from(incCatMap.entries())
    .map(([category, v]) => ({
      category,
      amount: round2(v.amount),
      count: v.count,
      share: totalIncome > 0 ? round2((v.amount / totalIncome) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Latest verified bank card balances
  const bankBalances: AccountingSnapshot['bankBalances'] = [];
  for (const src of ['abc', 'cmb'] as const) {
    const latestBatch = store.batches.find((b) => b.source === src && b.latestBalance != null);
    if (latestBatch && typeof latestBatch.latestBalance === 'number') {
      bankBalances.push({
        source: src,
        accountLabel: latestBatch.accountLabel,
        balance: round2(latestBatch.latestBalance),
        asOfDate: latestBatch.dateEnd,
        balanceChecked: Boolean(latestBatch.balanceChecked),
      });
    }
  }

  const sourceOrder: AccountingSource[] = ['alipay', 'wechat', 'cmb', 'abc', 'manual'];
  const sourceStats: AccountingSourceStat[] = sourceOrder
    .filter((s) => srcMap.has(s))
    .map((s) => {
      const st = srcMap.get(s)!;
      const bb = bankBalances.find((b) => b.source === s);
      return {
        source: s,
        label: SOURCE_LABELS[s],
        rawCount: st.rawCount,
        netExpense: round2(Math.max(0, st.grossExp - st.refund)),
        income: round2(st.income),
        refundOffset: round2(st.refund),
        transferCount: st.transferCount,
        duplicateCount: st.duplicateCount,
        latestBalance: bb?.balance ?? null,
        dateStart: st.minDate,
        dateEnd: st.maxDate,
      };
    });

  const topMerchants: AccountingMerchantStat[] = Array.from(merchantMap.entries())
    .map(([merchant, v]) => ({
      merchant,
      amount: round2(v.amount),
      count: v.count,
      category: v.category,
      sources: Array.from(v.sources),
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 15);

  const assets = Array.isArray(store.assets) ? store.assets : [];
  const incomeContracts = Array.isArray(store.incomeContracts) ? store.incomeContracts : [];
  const liabilities = Array.isArray(store.liabilities) ? store.liabilities : [];
  const aiAdviceHistory = Array.isArray(store.aiAdviceHistory) ? store.aiAdviceHistory : [];

  const baseSnapshot = {
    updatedAt: store.updatedAt,
    monthlyBudget: store.monthlyBudget,
    dateRange: { start: minDate, end: maxDate },
    summary: {
      totalRows: txs.length,
      grossExpense,
      refundOffset,
      netExpense,
      totalIncome,
      netCashflow,
      savingsRate,
      avgMonthlyExpense,
      expenseCount,
      incomeCount,
      refundCount,
      transferCount,
      transferAmount: round2(transferAmount),
      duplicateCount,
      duplicateAmount: round2(duplicateAmount),
      ignoredCount,
    },
    bankBalances,
    monthlySeries,
    expenseCategories,
    incomeCategories,
    sourceStats,
    topMerchants,
    batches: store.batches,
    transactions: txs,
    assets,
    incomeContracts,
    liabilities,
    aiAdviceHistory,
  };

  const diagnostics = computeLocalDiagnostics(baseSnapshot);

  return {
    ...baseSnapshot,
    diagnostics,
  };
}

// ============================================================================
// Deterministic Local Financial Diagnostics Engine (¥0, Instant, Pure Math)
// ============================================================================

function addMonthsToDateStr(dateStr: string, months: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return dateStr;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1 + months;
  const day = Number(m[3]);
  const target = new Date(Date.UTC(year, monthIdx, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  const y = target.getUTCFullYear();
  const mo = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(clampedDay).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function computeLocalDiagnostics(
  snap: Omit<AccountingSnapshot, 'diagnostics'>
): AccountingLocalDiagnostics {
  const txs = snap.transactions;
  const activeLiabilities = snap.liabilities.filter((l) => l.status === 'active');
  const assets = snap.assets ?? [];
  const activeContracts = (snap.incomeContracts ?? []).filter((c) => c.status === 'active');

  const savingsBalance = round2(snap.bankBalances.reduce((s, b) => s + b.balance, 0));
  const investmentAssetsTotal = round2(assets.reduce((s, a) => s + Math.max(0, a.balance), 0));
  const investmentYtdProfit = round2(
    assets.reduce((s, a) => s + (typeof a.ytdProfit === 'number' ? a.ytdProfit : 0), 0)
  );
  const totalFinancialAssets = round2(savingsBalance + investmentAssetsTotal);
  const loanPrincipalRemaining = round2(
    activeLiabilities
      .filter((l) => l.kind === 'installment_loan' || l.kind === 'credit_line')
      .reduce((s, l) => s + Math.max(0, l.remainingPrincipal), 0)
  );
  const creditCardUnbilled = round2(
    activeLiabilities
      .filter((l) => l.kind === 'credit_card')
      .reduce((s, l) => s + Math.max(0, l.remainingPrincipal), 0)
  );
  const otherLiab = round2(
    activeLiabilities
      .filter((l) => l.kind === 'other')
      .reduce((s, l) => s + Math.max(0, l.remainingPrincipal), 0)
  );
  const totalLiabilities = round2(loanPrincipalRemaining + creditCardUnbilled + otherLiab);
  const netCashPosition = round2(savingsBalance - totalLiabilities);
  const netFinancialWorth = round2(totalFinancialAssets - totalLiabilities);
  const annualLoanInterestRemaining = round2(
    activeLiabilities.reduce((s, l) => s + Math.max(0, l.remainingInterest ?? 0), 0)
  );
  const monthlyDebtService = round2(
    activeLiabilities
      .filter((l) => l.kind === 'installment_loan')
      .reduce((s, l) => s + Math.max(0, l.monthlyPayment ?? 0), 0)
  );

  // Active income contracts (e.g. apartment managed rental)
  const monthlyContractIncomeAvg = round2(
    activeContracts.reduce((s, c) => s + Math.max(0, c.avgMonthlyNet || 0), 0)
  );
  const contractRemainingTotal = round2(
    activeContracts.reduce((s, c) => s + Math.max(0, c.remainingAmount || 0), 0)
  );
  const todayStr = new Date().toISOString().slice(0, 10);
  const refDateStr =
    snap.dateRange.end && snap.dateRange.end > todayStr ? snap.dateRange.end : todayStr;
  let nextContractPayout: AccountingLocalDiagnostics['assetsVsLiabilities']['nextContractPayout'];
  for (const c of activeContracts) {
    for (const inst of c.schedule) {
      if (inst.status === 'received') continue;
      const daysUntil = dayDiff(inst.dueDate, refDateStr);
      if (
        !nextContractPayout ||
        inst.dueDate < nextContractPayout.dueDate
      ) {
        nextContractPayout = {
          title: c.title,
          dueDate: inst.dueDate,
          amount: round2(inst.netAmount),
          daysUntil,
        };
      }
    }
  }

  // Regular base salary average (use recent 6 salary months; exclude one-time subsidies)
  const salaryMonthMap = new Map<string, number>();
  for (const tx of txs) {
    if (
      tx.role === 'income' &&
      tx.category === '工资薪酬' &&
      !/(补贴|人社|财政|退税)/.test(`${tx.counterparty} ${tx.item}`)
    ) {
      salaryMonthMap.set(tx.month, (salaryMonthMap.get(tx.month) ?? 0) + tx.amount);
    }
  }
  const recentSalaryEntries = Array.from(salaryMonthMap.entries())
    .filter(([, v]) => v > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-6);
  const monthlyBaseSalaryAvg =
    recentSalaryEntries.length > 0
      ? round2(
          recentSalaryEntries.reduce((s, [, v]) => s + v, 0) / recentSalaryEntries.length
        )
      : 0;
  const monthlySteadyInflow = round2(monthlyBaseSalaryAvg + monthlyContractIncomeAvg);

  // Bank -> Fund net outflows (total + after earliest active loan startDate)
  const activeLoanStartDates = activeLiabilities
    .filter((l) => l.kind === 'installment_loan' && l.startDate)
    .map((l) => l.startDate!)
    .sort();
  const earliestLoanStart = activeLoanStartDates[0] || '';
  let fundNetInflowTotal = 0;
  let fundNetInflowRecent = 0;
  for (const tx of txs) {
    if (
      (tx.source === 'abc' || tx.source === 'cmb') &&
      /(蚂蚁（杭州）基金|基金销售|理财通|财付通理财)/.test(`${tx.counterparty} ${tx.item}`)
    ) {
      const signed = tx.rawDirection === 'out' ? tx.amount : tx.rawDirection === 'in' ? -tx.amount : 0;
      fundNetInflowTotal += signed;
      if (earliestLoanStart && tx.date >= earliestLoanStart) {
        fundNetInflowRecent += signed;
      }
    }
  }
  fundNetInflowTotal = round2(Math.max(0, fundNetInflowTotal));
  fundNetInflowRecent = round2(Math.max(0, fundNetInflowRecent));

  // Regular vs Big-ticket spending baseline
  const expenseRows = txs.filter((t) => t.role === 'expense');
  const bigTicketRows = expenseRows.filter((t) => t.amount >= 2000);
  const regularRows = expenseRows.filter((t) => t.amount < 2000);
  const bigTicketTotal = round2(bigTicketRows.reduce((s, t) => s + t.amount, 0));
  const regularTotal = round2(regularRows.reduce((s, t) => s + t.amount, 0));

  // Determine full calendar months (exclude partial trailing month with < 15 days)
  const fullMonths = snap.monthlySeries.filter((m, idx) => {
    if (idx === snap.monthlySeries.length - 1 && snap.dateRange.end) {
      const dayNum = Number(snap.dateRange.end.slice(8, 10));
      if (Number.isFinite(dayNum) && dayNum < 15 && snap.monthlySeries.length > 1) {
        return false;
      }
    }
    if (idx === 0 && snap.dateRange.start) {
      const dayNum = Number(snap.dateRange.start.slice(8, 10));
      if (Number.isFinite(dayNum) && dayNum > 20 && snap.monthlySeries.length > 2) {
        return false;
      }
    }
    return true;
  });
  const effectiveMonthCount = Math.max(1, fullMonths.length || snap.monthlySeries.length);
  const regularMonthlyExpense = round2(regularTotal / effectiveMonthCount);

  const recent3 = fullMonths.slice(-3);
  const prior3 = fullMonths.slice(-6, -3);
  const recent3mAvgExpense =
    recent3.length > 0
      ? round2(recent3.reduce((s, m) => s + m.netExpense, 0) / recent3.length)
      : 0;
  const prior3mAvgExpense =
    prior3.length > 0
      ? round2(prior3.reduce((s, m) => s + m.netExpense, 0) / prior3.length)
      : 0;
  const spendingTrendPct =
    prior3mAvgExpense > 0
      ? round2(((recent3mAvgExpense - prior3mAvgExpense) / prior3mAvgExpense) * 100)
      : null;

  // Fixed monthly commitments = rent/housing monthly avg + active loan monthly payment
  const housingCat = snap.expenseCategories.find((c) => c.category === '住房水电');
  const monthlyHousingAvg = housingCat ? round2(housingCat.amount / effectiveMonthCount) : 0;
  const fixedMonthlyCommitments = round2(monthlyHousingAvg + monthlyDebtService);
  const steadyDenominator = monthlySteadyInflow > 0 ? monthlySteadyInflow : monthlyBaseSalaryAvg;
  const salaryCoverageRatio =
    steadyDenominator > 0 ? round2((fixedMonthlyCommitments / steadyDenominator) * 100) : null;

  // Recurring drains (merchants appearing in >= 3 distinct months, excluding personal transfers)
  const drainMap = new Map<
    string,
    { category: string; months: Set<string>; count: number; total: number }
  >();
  for (const tx of expenseRows) {
    if (tx.category === '人情转账') continue;
    const key = (tx.counterparty || tx.item || '').trim();
    if (!key || key === '手动记录') continue;
    const rec = drainMap.get(key) ?? {
      category: tx.category,
      months: new Set<string>(),
      count: 0,
      total: 0,
    };
    rec.months.add(tx.month);
    rec.count += 1;
    rec.total += tx.amount;
    drainMap.set(key, rec);
  }
  const recurringDrains: AccountingRecurringDrain[] = Array.from(drainMap.entries())
    .filter(([, v]) => v.months.size >= 3 && v.total >= 150)
    .map(([merchant, v]) => ({
      merchant,
      category: v.category,
      months: v.months.size,
      count: v.count,
      totalAmount: round2(v.total),
      monthlyAvg: round2(v.total / effectiveMonthCount),
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount)
    .slice(0, 12);

  // Build prioritized deterministic alerts & score
  const alerts: AccountingDiagnosticAlert[] = [];
  let score = 82;

  if (totalLiabilities > 0) {
    if (investmentAssetsTotal > 0 && netFinancialWorth >= 0) {
      if (netCashPosition < 0) score -= 5;
      alerts.push({
        id: 'net-worth-positive-cash-tight',
        severity: netCashPosition < 0 ? 'info' : 'positive',
        title:
          netCashPosition < 0
            ? '全口径净金融资产为正，但活期储蓄卡低于负债'
            : '全口径净金融资产与活期流动性均健康',
        metric: `净金融资产 +¥${netFinancialWorth.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
        detail: `金融总资产 ¥${totalFinancialAssets.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}（储蓄卡 ¥${savingsBalance.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} + 理财市值 ¥${investmentAssetsTotal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}），扣除已知负债 ¥${totalLiabilities.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}，净金融资产为 +¥${netFinancialWorth.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}（不含自有房产）。因大部分资产在波动理财账户内，需保留活期还款缓冲。`,
        actionHint: '理财市值每日波动，建议在上方资产区定期一键同步最新市值，同时确保活期卡常备 ≥ 2 期月供现金。',
      });
    } else if (netCashPosition < 0) {
      score -= 18;
      alerts.push({
        id: 'net-cash-negative',
        severity: 'critical',
        title: '储蓄卡余额低于已知负债（现金净头寸为负）',
        metric: `净现金 -¥${Math.abs(netCashPosition).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
        detail: `两张储蓄卡合计 ¥${savingsBalance.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}，但已知负债合计 ¥${totalLiabilities.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}（贷款剩余本金 ¥${loanPrincipalRemaining.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} + 信用卡未出账单 ¥${creditCardUnbilled.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}）。账面活期现金大部分属于借入流动性（另不含未登记的理财持仓）。`,
        actionHint: '核对蚂蚁基金与余额宝当前总市值，确认全口径净资产，并为每月固定还款预留至少 2 期安全垫。',
      });
    } else {
      alerts.push({
        id: 'net-cash-positive',
        severity: 'positive',
        title: '储蓄卡现金足以覆盖全部已知负债',
        metric: `净现金 +¥${netCashPosition.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
        detail: `储蓄卡余额 ¥${savingsBalance.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} 高于已知负债 ¥${totalLiabilities.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}，短期流动性安全。`,
      });
    }
  }

  // Upcoming contractual rental payout highlight
  if (nextContractPayout && nextContractPayout.daysUntil <= 45) {
    score += 4;
    alerts.push({
      id: 'upcoming-contract-rent',
      severity: 'positive',
      title: `即将到账托管租金（未来合同期合计待收 ¥${contractRemainingTotal.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}）`,
      metric: `${nextContractPayout.dueDate} +¥${nextContractPayout.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
      detail: `「${nextContractPayout.title}」下一笔租金预计 ${nextContractPayout.daysUntil <= 0 ? '已到结算日' : `${nextContractPayout.daysUntil} 天后`}（${nextContractPayout.dueDate}，遇节假日提前）打入指定账户，可覆盖约 ${(monthlyDebtService > 0 ? nextContractPayout.amount / monthlyDebtService : 0).toFixed(1)} 期贷款月供。合同期折合月均毛租 ¥${monthlyContractIncomeAvg.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}。`,
    });
  }

  // Leveraged fund investing alert (upgraded with real YTD fund drawdown when available!)
  const activeLoansWithApr = activeLiabilities.filter(
    (l) => l.kind === 'installment_loan' && (l.aprPct ?? 0) > 0
  );
  if (activeLoansWithApr.length > 0 && fundNetInflowRecent >= 3000) {
    const maxApr = Math.max(...activeLoansWithApr.map((l) => l.aprPct ?? 0));
    const hasHeavyDrawdown = investmentYtdProfit <= -2000;
    score -= hasHeavyDrawdown ? 14 : 10;
    alerts.push({
      id: 'loan-to-fund-leverage',
      severity: hasHeavyDrawdown ? 'critical' : 'warning',
      title: hasHeavyDrawdown
        ? '高风险：用消费贷补仓年内浮亏权益基金'
        : '检测到贷款放款后大额资金转入基金理财',
      metric: hasHeavyDrawdown
        ? `年内浮亏 -¥${Math.abs(investmentYtdProfit).toLocaleString('zh-CN', { minimumFractionDigits: 2 })} · 放款后补仓 ¥${fundNetInflowRecent.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}`
        : `放款后转入 ¥${fundNetInflowRecent.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`,
      detail: `自 ${earliestLoanStart} 贷款放款以来，储蓄卡累计向基金/理财净转出 ¥${fundNetInflowRecent.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}；贷款固定年化成本约 ${maxApr.toFixed(2)}%（剩余利息 ¥${annualLoanInterestRemaining.toFixed(2)}）${
        hasHeavyDrawdown
          ? `，而当前理财账户年内已浮亏 -¥${Math.abs(investmentYtdProfit).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}，属于典型的「固定利率负债 + 高波动权益资产」风险错配。`
          : '，若所购基金含权益波动资产，相当于隐性加杠杆投资。'
      }`,
      actionHint: '切忌继续用借贷资金摊低高波动权益基金成本；建议设定止损/止盈纪律，并把即将到账的季度房租优先留作活期还款垫而非继续加仓。',
    });
  }

  // Fixed commitment vs steady monthly inflow (salary + managed rent)
  if (salaryCoverageRatio !== null && salaryCoverageRatio >= 55) {
    score -= salaryCoverageRatio >= 80 ? 14 : salaryCoverageRatio >= 65 ? 8 : 4;
    alerts.push({
      id: 'fixed-commitment-ratio',
      severity: salaryCoverageRatio >= 80 ? 'critical' : 'warning',
      title:
        monthlyContractIncomeAvg > 0
          ? '房租 + 贷款月供占稳定月收入（工资+托管租金）比例偏高'
          : '房租 + 贷款月供占日常工资比例偏高',
      metric: `刚性占比 ${salaryCoverageRatio.toFixed(0)}%`,
      detail: `按稳定月收入 ¥${steadyDenominator.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}（近6月均薪 ¥${monthlyBaseSalaryAvg.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}${
        monthlyContractIncomeAvg > 0
          ? ` + 托管月均租金 ¥${monthlyContractIncomeAvg.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}`
          : ''
      }）测算，贷款月供 ¥${monthlyDebtService.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} + 月均住房水电 ¥${monthlyHousingAvg.toLocaleString('zh-CN', { minimumFractionDigits: 0 })} 合计 ¥${fixedMonthlyCommitments.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}/月。`,
      actionHint: '注意托管合同中房产年度物业费由甲方承担，建议单独预留年度物业与维修准备金。',
    });
  }

  // Recent 3-month spending acceleration
  if (spendingTrendPct !== null && spendingTrendPct >= 15 && recent3.length >= 2) {
    score -= spendingTrendPct >= 30 ? 10 : 6;
    alerts.push({
      id: 'spending-acceleration',
      severity: 'warning',
      title: '近 3 个完整月消费明显抬头',
      metric: `环比前 3 月 +${spendingTrendPct.toFixed(1)}%`,
      detail: `近 3 个完整月（${recent3.map((m) => m.month).join('、')}）月均净支出 ¥${recent3mAvgExpense.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}，较此前 3 个月（¥${prior3mAvgExpense.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}）上涨 ${spendingTrendPct.toFixed(1)}%。`,
      actionHint: '切换到「收支总览」逐月点击柱状图，排查大额消费与日常点单是否双双抬升。',
    });
  } else if (spendingTrendPct !== null && spendingTrendPct <= -10) {
    score += 4;
    alerts.push({
      id: 'spending-cooling',
      severity: 'positive',
      title: '近 3 个完整月支出趋势回落',
      metric: `环比前 3 月 ${spendingTrendPct.toFixed(1)}%`,
      detail: `近 3 个完整月月均净支出 ¥${recent3mAvgExpense.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}，较前 3 月有所收敛。`,
    });
  }

  // Regular baseline vs monthly budget
  if (snap.monthlyBudget > 0 && regularMonthlyExpense > snap.monthlyBudget) {
    score -= 6;
    alerts.push({
      id: 'regular-over-budget',
      severity: 'info',
      title: '剔除大件后，日常零散支出仍超出月预算',
      metric: `日常月均 ¥${regularMonthlyExpense.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}`,
      detail: `剔除单笔 ≥ ¥2,000 的 ${bigTicketRows.length} 笔大额开支（合计 ¥${bigTicketTotal.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}）后，纯日常消费仍达 ¥${regularMonthlyExpense.toLocaleString('zh-CN', { minimumFractionDigits: 0 })}/月，高于当前设定的 ¥${snap.monthlyBudget.toLocaleString('zh-CN', { minimumFractionDigits: 0 })} 预算。`,
      actionHint: '重点关注下方高频复购商户（外卖、网购、打车、咖啡与订阅），通常削减 20% 即可每月省下 ¥1,200–¥1,800。',
    });
  }

  // Fragmented credit / BNPL usage
  const bnplRows = expenseRows.filter((t) =>
    /(美团月付|抖音月付|海豚小额贷款|中融小额贷款)/.test(`${t.counterparty} ${t.item}`)
  );
  const bnplSum = round2(bnplRows.reduce((s, t) => s + t.amount, 0));
  if (bnplSum >= 1500) {
    alerts.push({
      id: 'bnpl-fragmented',
      severity: 'info',
      title: '存在多平台先用后付 / 月付消费渠道',
      metric: `累计 ¥${bnplSum.toLocaleString('zh-CN', { minimumFractionDigits: 0 })} (${bnplRows.length} 笔)`,
      detail: '除主信用卡外，美团月付、抖音月付等消费信贷产品会分散账单感知、抬高冲动消费概率。',
      actionHint: '建议将日常消费收敛到 1 张主力信用卡或储蓄卡，关闭非必要的先用后付免密扣款。',
    });
  }

  // AI & Software subscription audit
  const aiSubCat = snap.expenseCategories.find((c) => c.category === 'AI与软件订阅');
  if (aiSubCat && aiSubCat.amount >= 2000) {
    const monthlyAi = round2(aiSubCat.amount / effectiveMonthCount);
    alerts.push({
      id: 'ai-sub-audit',
      severity: 'info',
      title: 'AI 与软件订阅属于持续性生产投入',
      metric: `累计 ¥${aiSubCat.amount.toLocaleString('zh-CN', { minimumFractionDigits: 0 })} (月均 ¥${monthlyAi})`,
      detail: `共 ${aiSubCat.count} 笔 AI / API / 云服务 / 软件会员支出。若属于核心生产力与副业开发投入可单独设预算池，但建议每季度清理一次闲置自动续费。`,
    });
  }

  const clampedScore = Math.max(15, Math.min(98, Math.round(score)));
  const healthLabel: '稳健' | '留意' | '承压' =
    clampedScore >= 75 ? '稳健' : clampedScore >= 55 ? '留意' : '承压';

  return {
    healthScore: clampedScore,
    healthLabel,
    assetsVsLiabilities: {
      savingsBalance,
      investmentAssetsTotal,
      investmentYtdProfit,
      totalFinancialAssets,
      totalLiabilities,
      loanPrincipalRemaining,
      creditCardUnbilled,
      netCashPosition,
      netFinancialWorth,
      annualLoanInterestRemaining,
      monthlyDebtService,
      fundNetInflowRecent,
      fundNetInflowTotal,
      monthlyBaseSalaryAvg,
      monthlyContractIncomeAvg,
      monthlySteadyInflow,
      contractRemainingTotal,
      nextContractPayout,
    },
    baselineMetrics: {
      regularMonthlyExpense,
      bigTicketTotal,
      bigTicketCount: bigTicketRows.length,
      recent3mAvgExpense,
      prior3mAvgExpense,
      spendingTrendPct,
      fixedMonthlyCommitments,
      salaryCoverageRatio,
    },
    alerts,
    recurringDrains,
  };
}

// ============================================================================
// Liability / Loan Account Management (负债与贷款台账)
// ============================================================================

export interface UpsertLiabilityInput {
  id?: string;
  name: string;
  institution: string;
  accountTail?: string;
  kind: AccountingLiabilityKind;
  principal: number;
  remainingPrincipal: number;
  creditLimit?: number;
  aprPct?: number;
  totalPeriods?: number;
  paidPeriods?: number;
  monthlyPayment?: number;
  totalInterest?: number;
  remainingInterest?: number;
  statementDay?: number;
  dueDay?: number;
  startDate?: string;
  nextDueDate?: string;
  status?: 'active' | 'paid_off';
  note?: string;
}

export async function upsertAccountingLiability(
  input: UpsertLiabilityInput
): Promise<AccountingLiability> {
  const now = new Date().toISOString();
  const id =
    (input.id || '').trim() ||
    `liab-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const remainingPrincipal = Math.max(0, round2(Number(input.remainingPrincipal) || 0));
  const principal = Math.max(remainingPrincipal, round2(Number(input.principal) || remainingPrincipal));
  const item: AccountingLiability = {
    id,
    name: input.name.trim(),
    institution: input.institution.trim(),
    accountTail: (input.accountTail || '').trim() || undefined,
    kind: input.kind,
    principal,
    remainingPrincipal,
    creditLimit:
      typeof input.creditLimit === 'number' && Number.isFinite(input.creditLimit)
        ? Math.max(0, round2(input.creditLimit))
        : undefined,
    aprPct:
      typeof input.aprPct === 'number' && Number.isFinite(input.aprPct)
        ? Math.max(0, round2(input.aprPct))
        : undefined,
    totalPeriods:
      typeof input.totalPeriods === 'number' && input.totalPeriods > 0
        ? Math.round(input.totalPeriods)
        : undefined,
    paidPeriods:
      typeof input.paidPeriods === 'number' && input.paidPeriods >= 0
        ? Math.round(input.paidPeriods)
        : undefined,
    monthlyPayment:
      typeof input.monthlyPayment === 'number' && Number.isFinite(input.monthlyPayment)
        ? Math.max(0, round2(input.monthlyPayment))
        : undefined,
    totalInterest:
      typeof input.totalInterest === 'number' && Number.isFinite(input.totalInterest)
        ? Math.max(0, round2(input.totalInterest))
        : undefined,
    remainingInterest:
      typeof input.remainingInterest === 'number' && Number.isFinite(input.remainingInterest)
        ? Math.max(0, round2(input.remainingInterest))
        : undefined,
    statementDay:
      typeof input.statementDay === 'number' && input.statementDay >= 1 && input.statementDay <= 31
        ? Math.round(input.statementDay)
        : undefined,
    dueDay:
      typeof input.dueDay === 'number' && input.dueDay >= 1 && input.dueDay <= 31
        ? Math.round(input.dueDay)
        : undefined,
    startDate: (input.startDate || '').trim() || undefined,
    nextDueDate: (input.nextDueDate || '').trim() || undefined,
    status: input.status ?? (remainingPrincipal <= 0 ? 'paid_off' : 'active'),
    note: (input.note || '').trim() || undefined,
    updatedAt: now,
  };

  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.liabilities) ? [...store.liabilities] : [];
    const idx = list.findIndex((l) => l.id === id);
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    store.liabilities = list;
  });

  return item;
}

export function computeNextInstallmentBreakdown(liability: AccountingLiability): {
  nextPeriod: number;
  periodInterest: number;
  periodPrincipal: number;
  newRemainingPrincipal: number;
  newRemainingInterest: number;
  willBePaidOff: boolean;
} {
  const paid = liability.paidPeriods ?? 0;
  const total = liability.totalPeriods ?? paid + 1;
  const nextPeriod = paid + 1;
  const remP = Math.max(0, liability.remainingPrincipal);
  const remI = Math.max(0, liability.remainingInterest ?? 0);
  const periodsLeft = Math.max(1, total - paid);

  if (periodsLeft <= 1) {
    return {
      nextPeriod,
      periodInterest: round2(remI),
      periodPrincipal: round2(remP),
      newRemainingPrincipal: 0,
      newRemainingInterest: 0,
      willBePaidOff: true,
    };
  }

  let periodInterest = 0;
  if (typeof liability.aprPct === 'number' && liability.aprPct > 0) {
    periodInterest = round2(Math.min(remI || Number.POSITIVE_INFINITY, remP * (liability.aprPct / 100 / 12)));
  } else if (remI > 0) {
    periodInterest = round2(remI / periodsLeft);
  }

  const monthly = liability.monthlyPayment ?? round2(remP / periodsLeft + periodInterest);
  const periodPrincipal = round2(Math.min(remP, Math.max(0, monthly - periodInterest)));
  const newRemainingPrincipal = round2(Math.max(0, remP - periodPrincipal));
  const newRemainingInterest = round2(Math.max(0, remI - periodInterest));

  return {
    nextPeriod,
    periodInterest,
    periodPrincipal,
    newRemainingPrincipal,
    newRemainingInterest,
    willBePaidOff: newRemainingPrincipal <= 0.01 || nextPeriod >= total,
  };
}

export async function recordLiabilityPayment(
  id: string,
  options?: { paidDate?: string; recordInterestExpense?: boolean }
): Promise<{ liability: AccountingLiability; interestTx?: AccountingTransaction }> {
  let updatedLiability: AccountingLiability | null = null;
  let interestTx: AccountingTransaction | undefined;
  const paidDate = (options?.paidDate || new Date().toISOString().slice(0, 10)).trim();

  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.liabilities) ? [...store.liabilities] : [];
    const idx = list.findIndex((l) => l.id === id);
    if (idx < 0) {
      throw new Error('未找到对应的负债记录');
    }
    const target = list[idx];
    if (target.kind === 'installment_loan') {
      const calc = computeNextInstallmentBreakdown(target);
      const next: AccountingLiability = {
        ...target,
        paidPeriods: calc.nextPeriod,
        remainingPrincipal: calc.newRemainingPrincipal,
        remainingInterest: calc.newRemainingInterest,
        nextDueDate:
          !calc.willBePaidOff && target.nextDueDate
            ? addMonthsToDateStr(target.nextDueDate, 1)
            : target.nextDueDate,
        status: calc.willBePaidOff ? 'paid_off' : 'active',
        updatedAt: new Date().toISOString(),
      };
      list[idx] = next;
      updatedLiability = next;

      if (options?.recordInterestExpense !== false && calc.periodInterest > 0) {
        const txId = `tx-manual-loan-int-${target.id}-p${calc.nextPeriod}`;
        if (!store.transactions.some((t) => t.id === txId)) {
          const tx: AccountingTransaction = {
            id: txId,
            source: 'manual',
            accountLabel: '手动记账',
            occurredAt: `${paidDate} 10:00:00`,
            date: paidDate,
            month: paidDate.slice(0, 7),
            rawDirection: 'out',
            amount: calc.periodInterest,
            balanceAfter: null,
            counterparty: `${target.institution} ${target.name}${target.accountTail ? `(尾号${target.accountTail})` : ''}`,
            item: `${target.name}第${calc.nextPeriod}/${target.totalPeriods ?? calc.nextPeriod}期分期利息（本金¥${calc.periodPrincipal.toFixed(2)}记入还款）`,
            paymentMethod: '贷款还款拆分',
            rawCategory: '贷款利息',
            rawStatus: '已还款',
            externalId: txId,
            role: 'expense',
            roleReason: '贷款分期利息支出',
            category: '贷款利息',
            note: `自动由负债台账「${target.name}」第${calc.nextPeriod}期拆分记录`,
            batchId: 'manual',
            manualOverride: {
              role: 'expense',
              category: '贷款利息',
              note: `自动由负债台账「${target.name}」第${calc.nextPeriod}期拆分记录`,
            },
          };
          store.transactions.unshift(tx);
          store.transactions = reconcileTransactions(store.transactions);
          interestTx = tx;
        }
      }
    } else {
      // Credit card / credit line: mark current balance cleared
      const next: AccountingLiability = {
        ...target,
        remainingPrincipal: 0,
        nextDueDate: target.nextDueDate ? addMonthsToDateStr(target.nextDueDate, 1) : target.nextDueDate,
        updatedAt: new Date().toISOString(),
      };
      list[idx] = next;
      updatedLiability = next;
    }
    store.liabilities = list;
  });

  return { liability: updatedLiability!, interestTx };
}

export async function deleteAccountingLiability(id: string): Promise<boolean> {
  let removed = false;
  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.liabilities) ? store.liabilities : [];
    const next = list.filter((l) => l.id !== id);
    removed = next.length < list.length;
    store.liabilities = next;
  });
  return removed;
}

// ============================================================================
// Floating Investment Assets (理财/基金每日市值快照，不污染收支流水)
// ============================================================================

export interface UpsertAssetInput {
  id?: string;
  name: string;
  platform: string;
  kind: AccountingAssetKind;
  balance: number;
  ytdProfit?: number;
  ytdReturnPct?: number;
  dailyChange?: number;
  riskLevel?: 'low' | 'medium' | 'high';
  note?: string;
  asOfDate?: string;
}

export async function upsertAccountingAsset(input: UpsertAssetInput): Promise<AccountingAsset> {
  const now = new Date().toISOString();
  const dateKey = (input.asOfDate || now.slice(0, 10)).trim();
  const id =
    (input.id || '').trim() ||
    `asset-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const balance = Math.max(0, round2(Number(input.balance) || 0));
  const ytdProfit =
    typeof input.ytdProfit === 'number' && Number.isFinite(input.ytdProfit)
      ? round2(input.ytdProfit)
      : undefined;
  const ytdReturnPct =
    typeof input.ytdReturnPct === 'number' && Number.isFinite(input.ytdReturnPct)
      ? round2(input.ytdReturnPct)
      : undefined;
  const dailyChange =
    typeof input.dailyChange === 'number' && Number.isFinite(input.dailyChange)
      ? round2(input.dailyChange)
      : undefined;

  let saved: AccountingAsset | null = null;
  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.assets) ? [...store.assets] : [];
    const idx = list.findIndex((a) => a.id === id);
    const prevHistory = idx >= 0 && Array.isArray(list[idx].history) ? [...list[idx].history] : [];
    const histIdx = prevHistory.findIndex((h) => h.date === dateKey);
    const point = { date: dateKey, balance, ...(ytdProfit !== undefined ? { ytdProfit } : {}) };
    if (histIdx >= 0) prevHistory[histIdx] = point;
    else prevHistory.push(point);
    prevHistory.sort((a, b) => a.date.localeCompare(b.date));

    const item: AccountingAsset = {
      id,
      name: input.name.trim(),
      platform: input.platform.trim(),
      kind: input.kind,
      balance,
      ytdProfit,
      ytdReturnPct,
      dailyChange,
      riskLevel: input.riskLevel ?? (input.kind === 'fund' || input.kind === 'stock' ? 'high' : 'low'),
      note: (input.note || '').trim() || undefined,
      updatedAt: now,
      history: prevHistory.slice(-180),
    };
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    store.assets = list;
    saved = item;
  });

  return saved!;
}

export async function quickUpdateAssetValue(
  id: string,
  patch: {
    balance: number;
    ytdProfit?: number;
    ytdReturnPct?: number;
    dailyChange?: number;
    asOfDate?: string;
  }
): Promise<AccountingAsset | null> {
  let updated: AccountingAsset | null = null;
  const now = new Date().toISOString();
  const dateKey = (patch.asOfDate || now.slice(0, 10)).trim();
  const balance = Math.max(0, round2(Number(patch.balance) || 0));

  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.assets) ? [...store.assets] : [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx < 0) return;
    const prev = list[idx];
    const autoDaily =
      typeof patch.dailyChange === 'number' && Number.isFinite(patch.dailyChange)
        ? round2(patch.dailyChange)
        : round2(balance - prev.balance);
    const ytdProfit =
      typeof patch.ytdProfit === 'number' && Number.isFinite(patch.ytdProfit)
        ? round2(patch.ytdProfit)
        : prev.ytdProfit;
    const ytdReturnPct =
      typeof patch.ytdReturnPct === 'number' && Number.isFinite(patch.ytdReturnPct)
        ? round2(patch.ytdReturnPct)
        : prev.ytdReturnPct;

    const history = Array.isArray(prev.history) ? [...prev.history] : [];
    const hIdx = history.findIndex((h) => h.date === dateKey);
    const point = { date: dateKey, balance, ...(ytdProfit !== undefined ? { ytdProfit } : {}) };
    if (hIdx >= 0) history[hIdx] = point;
    else history.push(point);
    history.sort((a, b) => a.date.localeCompare(b.date));

    const next: AccountingAsset = {
      ...prev,
      balance,
      ytdProfit,
      ytdReturnPct,
      dailyChange: autoDaily,
      updatedAt: now,
      history: history.slice(-180),
    };
    list[idx] = next;
    store.assets = list;
    updated = next;
  });

  return updated;
}

export async function deleteAccountingAsset(id: string): Promise<boolean> {
  let removed = false;
  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.assets) ? store.assets : [];
    const next = list.filter((a) => a.id !== id);
    removed = next.length < list.length;
    store.assets = next;
  });
  return removed;
}

// ============================================================================
// Recurring Income Contracts (房租托管/长期应收合同台账 + 安全 PDF 查看)
// ============================================================================

function recalcContractTotals(c: AccountingIncomeContract): AccountingIncomeContract {
  const schedule = [...(c.schedule || [])].sort((a, b) => a.period - b.period);
  const totalContractAmount = round2(schedule.reduce((s, x) => s + x.netAmount, 0));
  const receivedAmount = round2(
    schedule.filter((x) => x.status === 'received').reduce((s, x) => s + x.netAmount, 0)
  );
  const remainingAmount = round2(Math.max(0, totalContractAmount - receivedAmount));

  // Estimate contract duration in months for avgMonthlyNet
  const startMs = Date.parse(`${c.startDate}T00:00:00Z`);
  const endMs = Date.parse(`${c.endDate}T00:00:00Z`);
  const monthsSpan =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(1, Math.round((endMs - startMs) / (30.4375 * 86_400_000)))
      : 12;
  const avgMonthlyNet = round2(totalContractAmount / monthsSpan);
  const allReceived = schedule.length > 0 && schedule.every((x) => x.status === 'received');

  return {
    ...c,
    schedule,
    totalContractAmount,
    receivedAmount,
    remainingAmount,
    avgMonthlyNet,
    status: allReceived ? 'ended' : c.status,
  };
}

export async function upsertIncomeContract(
  input: Omit<
    AccountingIncomeContract,
    'id' | 'totalContractAmount' | 'receivedAmount' | 'remainingAmount' | 'avgMonthlyNet' | 'updatedAt'
  > & { id?: string }
): Promise<AccountingIncomeContract> {
  const now = new Date().toISOString();
  const id =
    (input.id || '').trim() ||
    `contract-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const contract = recalcContractTotals({
    ...input,
    id,
    totalContractAmount: 0,
    receivedAmount: 0,
    remainingAmount: 0,
    avgMonthlyNet: 0,
    updatedAt: now,
  });

  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.incomeContracts) ? [...store.incomeContracts] : [];
    const idx = list.findIndex((c) => c.id === id);
    if (idx >= 0) list[idx] = contract;
    else list.unshift(contract);
    store.incomeContracts = list;
  });

  return contract;
}

export async function markContractInstallmentReceived(
  contractId: string,
  period: number,
  options?: { receivedDate?: string; recordIncomeTx?: boolean }
): Promise<{ contract: AccountingIncomeContract; incomeTx?: AccountingTransaction }> {
  let updatedContract: AccountingIncomeContract | null = null;
  let incomeTx: AccountingTransaction | undefined;
  const receivedDate = (options?.receivedDate || new Date().toISOString().slice(0, 10)).trim();

  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.incomeContracts) ? [...store.incomeContracts] : [];
    const idx = list.findIndex((c) => c.id === contractId);
    if (idx < 0) throw new Error('未找到对应的收入合同');
    const target = list[idx];
    const nextSchedule: AccountingContractInstallment[] = target.schedule.map((item) => {
      if (item.period !== period) return item;
      return {
        ...item,
        status: 'received',
        receivedDate,
      };
    });
    const inst = nextSchedule.find((x) => x.period === period);
    if (!inst) throw new Error(`未找到第 ${period} 期收款计划`);

    if (options?.recordIncomeTx && inst.netAmount > 0) {
      const txId = `tx-manual-contract-${contractId}-p${period}`;
      if (!store.transactions.some((t) => t.id === txId)) {
        const tx: AccountingTransaction = {
          id: txId,
          source: 'manual',
          accountLabel: '手动记账',
          occurredAt: `${receivedDate} 10:00:00`,
          date: receivedDate,
          month: receivedDate.slice(0, 7),
          rawDirection: 'in',
          amount: inst.netAmount,
          balanceAfter: null,
          counterparty: target.counterparty,
          item: `${target.title} · 第${period}次租金（${inst.coverageStart}~${inst.coverageEnd}）`,
          paymentMethod: target.receivingAccount || '银行卡入账',
          rawCategory: '房租收入',
          rawStatus: '已到账',
          externalId: txId,
          role: 'income',
          roleReason: '合同租金入账',
          category: '房租收入',
          note: `由合同「${target.title}」第${period}期标记到账生成`,
          batchId: 'manual',
          manualOverride: {
            role: 'income',
            category: '房租收入',
            note: `由合同「${target.title}」第${period}期标记到账生成`,
          },
        };
        store.transactions.unshift(tx);
        store.transactions = reconcileTransactions(store.transactions);
        incomeTx = tx;
        inst.linkedTxId = txId;
      }
    }

    const recalced = recalcContractTotals({
      ...target,
      schedule: nextSchedule,
      updatedAt: new Date().toISOString(),
    });
    list[idx] = recalced;
    store.incomeContracts = list;
    updatedContract = recalced;
  });

  return { contract: updatedContract!, incomeTx };
}

export async function deleteIncomeContract(id: string): Promise<boolean> {
  let removed = false;
  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.incomeContracts) ? store.incomeContracts : [];
    const next = list.filter((c) => c.id !== id);
    removed = next.length < list.length;
    store.incomeContracts = next;
  });
  return removed;
}

export function resolveContractPdfPath(fileName: string): string | null {
  const base = path.basename(fileName || '').trim();
  if (!base || base !== fileName || !base.toLowerCase().endsWith('.pdf')) {
    return null;
  }
  const full = path.resolve(CONTRACTS_DIR, base);
  const rel = path.relative(CONTRACTS_DIR, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!fsSync.existsSync(full)) return null;
  return full;
}

// ============================================================================
// On-Demand DeepSeek AI Financial Advisor (STRICTLY user-click triggered only)
// ============================================================================

function anonymizeLabel(text: string): string {
  let out = text || '';
  for (const name of getEnvKeywordList('STILLWATER_OWNER_NAMES')) {
    out = out.split(name).join('本人');
  }
  return out
    .replace(/\b\d{17}[\dXx]\b/g, '[身份证号已脱敏]')
    .replace(/\b\d{12,19}\b/g, '[卡号已脱敏]')
    .replace(/\b1[3-9]\d{9}\b/g, '[手机号已脱敏]')
    .trim();
}

export interface AccountingAssistantCandidate {
  moduleLabel: string;
  title: string;
  text: string;
  boost?: number;
}

const QUERY_FINANCE_STOPWORDS = new Set([
  '记账', '账单', '财务', '资金', '数据', '明细', '流水', '记录', '支出', '消费', '花费', '花销', '开销', '收入', '入账', '结余', '统计', '查询', '查一下', '看看', '分析', '一下', '多少', '多少钱', '一共', '总共', '合计', '主要', '哪些', '什么', '地方', '最近', '近月', '今年', '去年', '上月', '上个月', '本月', '这个月', '每个月', '每月', '按月', '帮我', '我的', '请问', '可以', '有没有', '情况', '总结', '汇总',
]);

function resolveQueryMonths(query: string, availableMonths: string[]): string[] {
  if (availableMonths.length === 0) return [];
  const sorted = [...availableMonths].sort();
  const matched = new Set<string>();

  // Explicit YYYY-MM
  for (const m of query.matchAll(/\b(20\d{2})[-/.年](\d{1,2})\b/g)) {
    const key = `${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;
    if (sorted.includes(key)) matched.add(key);
  }
  // Chinese "11月" / "3月份"
  for (const m of query.matchAll(/(?<!\d)(\d{1,2})月份?/g)) {
    const num = Number(m[1]);
    if (num < 1 || num > 12) continue;
    const suffix = `-${String(num).padStart(2, '0')}`;
    const candidates = sorted.filter((mo) => mo.endsWith(suffix));
    if (candidates.length > 0) matched.add(candidates[candidates.length - 1]);
  }
  // Relative: "上个月" / "上月" / "这个月" / "本月"
  if (/上个月|上月/.test(query) && sorted.length >= 2) {
    matched.add(sorted[sorted.length - 2]);
  }
  if (/这个月|本月|当月/.test(query)) {
    matched.add(sorted[sorted.length - 1]);
  }
  return Array.from(matched).sort();
}

function extractQueryMerchantKeywords(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/20\d{2}[-/.年]\d{1,2}月?/g, ' ')
    .replace(/\d{1,2}月份?/g, ' ')
    .replace(/[？?！!，,。.\s/、（）()「」【】"']+/g, ' ');
  const terms = new Set<string>();

  for (const en of cleaned.match(/[a-z][a-z0-9._-]{1,}/g) ?? []) {
    if (!QUERY_FINANCE_STOPWORDS.has(en) && en.length >= 2) terms.add(en);
  }
  // Known finance/lifestyle keywords that users naturally ask about
  const knownTerms = [
    '外卖', '闪购', '美团', '饿了么', '拉扎斯', '咖啡', '瑞幸', '星巴克', 'manner', '奶茶', '餐饮', '吃饭', '超市',
    '打车', '高德', '滴滴', '地铁', '公交', '高铁', '火车', '12306', '机票', '携程', '酒店', '旅行', '电瓶车', '充电',
    '房租', '租金', '物业', '水费', '电费', '电力局', '燃气', '宽带', '车位', '托管',
    '淘宝', '天猫', '京东', '拼多多', '抖音', '闲鱼', '月付', '花呗', '白条', '网购',
    '苹果', 'apple', 'macbook', '电脑', '手机', '数码', '电子',
    '订阅', '会员', 'miyaip', 'api', '云主机', '服务器', '域名', 'app store', 'chatgpt', 'claude', 'cursor', 'deepseek',
    '保险', '微保', '好医保', '天天有保', '医院', '药店', '医疗',
    '基金', '蚂蚁基金', '余额宝', '理财', '股票', '招贷', '贷款', '利息', '信用卡', '工资', '补贴',
  ];
  for (const kw of knownTerms) {
    if (cleaned.includes(kw)) terms.add(kw);
  }
  return Array.from(terms).slice(0, 6);
}

/**
 * Builds privacy-safe, medium-granularity retrieval candidates for Stillwater Deck's
 * built-in Global AI Assistant (`server/aiAssistant.ts`).
 * Supports monthly breakdowns, category breakdowns, major purchases, recurring merchants,
 * and query-adaptive filtered aggregation without dumping thousands of raw rows or PII.
 */
export function buildAccountingAssistantCandidates(
  acc: AccountingSnapshot,
  query: string
): { executiveSummary: string; candidates: AccountingAssistantCandidate[] } {
  const avl = acc.diagnostics.assetsVsLiabilities;
  const topCats = acc.expenseCategories
    .slice(0, 6)
    .map((c) => `${c.category} ¥${c.amount}`)
    .join('、');

  const executiveSummary =
    `【个人记账概况】周期 ${acc.dateRange.start}~${acc.dateRange.end}（${acc.summary.totalRows}笔），净支出 ¥${acc.summary.netExpense}，真实收入 ¥${acc.summary.totalIncome}，净结余 ¥${acc.summary.netCashflow}（结余率 ${acc.summary.savingsRate}%）；储蓄卡 ¥${avl.savingsBalance} + 理财市值 ¥${avl.investmentAssetsTotal} − 负债 ¥${avl.totalLiabilities} = 净金融资产 ¥${avl.netFinancialWorth}${
      avl.contractRemainingTotal > 0 ? `；未来合同待收租金 ¥${avl.contractRemainingTotal}` : ''
    }；Top支出：${topCats}。`;

  const candidates: AccountingAssistantCandidate[] = [];

  // 1. Overview & full 13-month compact series
  candidates.push({
    moduleLabel: '个人记账·总览',
    title: `收支与资产负债总览（${acc.dateRange.start}~${acc.dateRange.end}）`,
    text: `净支出¥${acc.summary.netExpense}，收入¥${acc.summary.totalIncome}，结余¥${acc.summary.netCashflow}，月均支¥${acc.summary.avgMonthlyExpense}，月预算¥${acc.monthlyBudget}；储蓄卡¥${avl.savingsBalance}，理财¥${avl.investmentAssetsTotal}(本年¥${avl.investmentYtdProfit})，负债¥${avl.totalLiabilities}，净金融资产¥${avl.netFinancialWorth}；稳健月入¥${avl.monthlySteadyInflow}(均薪¥${avl.monthlyBaseSalaryAvg}+托管月租¥${avl.monthlyContractIncomeAvg})。`,
    boost: 1.6,
  });

  candidates.push({
    moduleLabel: '个人记账·月度趋势',
    title: '全周期各月收支汇总表',
    text: acc.monthlySeries
      .map((m) => `${m.month}(支¥${Math.round(m.netExpense)}/收¥${Math.round(m.income)})`)
      .join('；'),
    boost: 1.3,
  });

  // 2. Per-month medium-granularity cards (Top 5 categories + Top 3 big non-personal expenses)
  const availableMonths = acc.monthlySeries.map((m) => m.month);
  const queriedMonths = resolveQueryMonths(query, availableMonths);
  const queriedMonthSet = new Set(queriedMonths);

  const txByMonth = new Map<string, AccountingTransaction[]>();
  for (const tx of acc.transactions) {
    const arr = txByMonth.get(tx.month) ?? [];
    arr.push(tx);
    txByMonth.set(tx.month, arr);
  }

  for (const mp of acc.monthlySeries) {
    const mTxs = txByMonth.get(mp.month) ?? [];
    const catMap = new Map<string, number>();
    const bigItems: AccountingTransaction[] = [];
    const incMap = new Map<string, number>();

    for (const tx of mTxs) {
      if (tx.role === 'expense') {
        catMap.set(tx.category, (catMap.get(tx.category) ?? 0) + tx.amount);
        if (tx.category !== '人情转账') bigItems.push(tx);
      } else if (tx.role === 'income') {
        incMap.set(tx.category, (incMap.get(tx.category) ?? 0) + tx.amount);
      }
    }
    const topMCats = Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([c, v]) => `${c}¥${Math.round(v)}`)
      .join('、');
    const topInc = Array.from(incMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([c, v]) => `${c}¥${Math.round(v)}`)
      .join('、');
    const topBig = bigItems
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3)
      .map((t) => `${t.date.slice(5)} ${anonymizeLabel(t.counterparty || t.item).slice(0, 14)}¥${Math.round(t.amount)}`)
      .join('；');

    const monthNum = Number(mp.month.slice(5, 7));
    candidates.push({
      moduleLabel: '个人记账·月度明细',
      title: `月度账单 ${mp.month}（${monthNum}月）`,
      text: `净支出¥${mp.netExpense}，收入¥${mp.income}，结余¥${mp.netCashflow}。支出分类：${topMCats || '无'}。收入：${topInc || '无'}。主要支出：${topBig || '无'}。`,
      boost: queriedMonthSet.has(mp.month) ? 3.5 : 0.8,
    });
  }

  // 3. Per-category medium-granularity cards (all expense + income categories)
  const expMerchantsByCat = new Map<string, Map<string, number>>();
  const expRecentByCat = new Map<string, Map<string, number>>();
  for (const tx of acc.transactions) {
    if (tx.role !== 'expense') continue;
    const mm = expRecentByCat.get(tx.category) ?? new Map<string, number>();
    mm.set(tx.month, (mm.get(tx.month) ?? 0) + tx.amount);
    expRecentByCat.set(tx.category, mm);
    if (tx.category !== '人情转账') {
      const mMap = expMerchantsByCat.get(tx.category) ?? new Map<string, number>();
      const mName = anonymizeLabel(tx.counterparty || tx.item || '未知商户').slice(0, 18);
      mMap.set(mName, (mMap.get(mName) ?? 0) + tx.amount);
      expMerchantsByCat.set(tx.category, mMap);
    }
  }

  const monthCount = Math.max(1, acc.monthlySeries.length);
  for (const cat of acc.expenseCategories) {
    const mMap = expMerchantsByCat.get(cat.category);
    const topM = mMap
      ? Array.from(mMap.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([k, v]) => `${k}¥${Math.round(v)}`)
          .join('、')
      : '个人往来已脱敏汇总';
    const recentMap = expRecentByCat.get(cat.category);
    const recent3 = recentMap
      ? Array.from(recentMap.entries())
          .sort((a, b) => b[0].localeCompare(a[0]))
          .slice(0, 3)
          .map(([mo, v]) => `${mo}:¥${Math.round(v)}`)
          .join(' / ')
      : '';
    candidates.push({
      moduleLabel: '个人记账·支出分类',
      title: `支出分类·${cat.category}`,
      text: `全周期共${cat.count}笔，合计¥${cat.amount}（占${cat.share}%，月均¥${Math.round(cat.amount / monthCount)}）。代表商户：${topM}。近月：${recent3}。`,
      boost: 1.2,
    });
  }

  for (const ic of acc.incomeCategories) {
    candidates.push({
      moduleLabel: '个人记账·收入分类',
      title: `收入分类·${ic.category}`,
      text: `全周期共${ic.count}笔，合计¥${ic.amount}（占总收入${ic.share}%，月均¥${Math.round(ic.amount / monthCount)}）。`,
      boost: 1.2,
    });
  }

  // 4. Big-ticket expenses (>= ¥1,500, non-personal-transfer) & Recurring merchants
  const bigExpenses = acc.transactions
    .filter((t) => t.role === 'expense' && t.amount >= 1500 && t.category !== '人情转账')
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 12);
  if (bigExpenses.length > 0) {
    candidates.push({
      moduleLabel: '个人记账·大额消费',
      title: '大额支出汇总（单笔≥¥1,500，不含个人转账）',
      text: bigExpenses
        .map(
          (t) =>
            `${t.date} ${anonymizeLabel(t.counterparty || t.item).slice(0, 16)}(${t.category})¥${t.amount}`
        )
        .join('；'),
      boost: 1.3,
    });
  }

  if (acc.diagnostics.recurringDrains.length > 0) {
    candidates.push({
      moduleLabel: '个人记账·高频商户',
      title: '高频复购与持续消费商户汇总',
      text: acc.diagnostics.recurringDrains
        .slice(0, 10)
        .map(
          (d) =>
            `${anonymizeLabel(d.merchant)}(${d.category},${d.months}月${d.count}笔,¥${Math.round(d.totalAmount)},月均¥${Math.round(d.monthlyAvg)})`
        )
        .join('；'),
      boost: 1.3,
    });
  }

  // 5. Query-adaptive medium-detail filtered aggregation (handles specific merchant/topic/month queries!)
  const queryKeywords = extractQueryMerchantKeywords(query);
  if (queryKeywords.length > 0 || queriedMonths.length > 0) {
    const matchedTxs = acc.transactions.filter((tx) => {
      if (tx.role === 'duplicate_channel' || tx.role === 'ignored') return false;
      if (queriedMonths.length > 0 && !queriedMonthSet.has(tx.month)) return false;
      if (queryKeywords.length === 0) return tx.role === 'expense' || tx.role === 'income';
      const hay = `${tx.category} ${tx.counterparty} ${tx.item} ${tx.paymentMethod} ${tx.note}`.toLowerCase();
      return queryKeywords.some((kw) => hay.includes(kw));
    });

    if (matchedTxs.length > 0) {
      let expSum = 0;
      let expCount = 0;
      let incSum = 0;
      let incCount = 0;
      let refSum = 0;
      let trSum = 0;
      const byMonth = new Map<string, { sum: number; count: number }>();

      for (const tx of matchedTxs) {
        if (tx.role === 'expense') {
          expSum += tx.amount;
          expCount += 1;
          const m = byMonth.get(tx.month) ?? { sum: 0, count: 0 };
          m.sum += tx.amount;
          m.count += 1;
          byMonth.set(tx.month, m);
        } else if (tx.role === 'refund') {
          refSum += tx.amount;
        } else if (tx.role === 'income') {
          incSum += tx.amount;
          incCount += 1;
        } else if (tx.role === 'transfer') {
          trSum += tx.amount;
        }
      }

      const monthDist = Array.from(byMonth.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .slice(0, 6)
        .map(([mo, v]) => `${mo}:¥${Math.round(v.sum)}(${v.count}笔)`)
        .join('、');

      const reps = [...matchedTxs]
        .filter((t) => t.role === 'expense' || t.role === 'income')
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 6)
        .map((t) => {
          const safeName =
            t.category === '人情转账'
              ? '[个人转账]'
              : anonymizeLabel(t.counterparty || t.item).slice(0, 14);
          return `${t.date} ${safeName} ${t.role === 'income' ? '+' : '-'}¥${t.amount}`;
        })
        .join('；');

      const labelParts: string[] = [];
      if (queriedMonths.length > 0) labelParts.push(queriedMonths.join('/'));
      if (queryKeywords.length > 0) labelParts.push(queryKeywords.join('/'));

      const summaryParts: string[] = [];
      if (expCount > 0) {
        summaryParts.push(
          `支出${expCount}笔合计¥${round2(expSum)}${refSum > 0 ? `(含退款冲销-¥${round2(refSum)}，净¥${round2(Math.max(0, expSum - refSum))})` : ''}`
        );
      }
      if (incCount > 0) summaryParts.push(`收入${incCount}笔合计¥${round2(incSum)}`);
      if (expCount === 0 && incCount === 0 && trSum > 0) {
        summaryParts.push(`内部流转/申赎${matchedTxs.length}笔合计¥${round2(trSum)}`);
      }

      candidates.push({
        moduleLabel: '个人记账·明细聚合',
        title: `条件明细统计（${labelParts.join(' · ')}）`,
        text: `${summaryParts.join('，')}。${monthDist ? `按月：${monthDist}。` : ''}${reps ? `代表记录：${reps}。` : ''}`,
        boost: 4.5,
      });
    }
  }

  // 6. Floating investment assets, income contracts, liabilities, local alerts
  for (const ast of acc.assets) {
    candidates.push({
      moduleLabel: '个人记账·理财资产',
      title: `${ast.platform} ${ast.name}`,
      text: `最新市值¥${ast.balance}（截至${ast.updatedAt.slice(0, 10)}）${
        ast.ytdProfit != null ? `，本年收益¥${ast.ytdProfit}` : ''
      }${ast.ytdReturnPct != null ? `（${ast.ytdReturnPct}%）` : ''}。`,
      boost: 1.5,
    });
  }
  for (const ct of acc.incomeContracts.filter((c) => c.status === 'active')) {
    const nextInst = ct.schedule.find((s) => s.status !== 'received');
    candidates.push({
      moduleLabel: '个人记账·收入合同',
      title: ct.title,
      text: `托管方${ct.counterparty}，租期${ct.startDate}~${ct.endDate}，月租¥${ct.monthlyRent}，免租${ct.freeRentMonths}个月，合同总额¥${ct.totalContractAmount}，已收¥${ct.receivedAmount}，未来待收¥${ct.remainingAmount}(折合月均¥${ct.avgMonthlyNet})${nextInst ? `，下期${nextInst.dueDate}到账¥${nextInst.netAmount}` : ''}。`,
      boost: 1.5,
    });
  }
  for (const liab of acc.liabilities.filter((l) => l.status === 'active')) {
    candidates.push({
      moduleLabel: '个人记账·负债台账',
      title: `${liab.institution} ${liab.name}`,
      text: `剩余本金¥${liab.remainingPrincipal}，原本金¥${liab.principal}${liab.monthlyPayment ? `，月供¥${liab.monthlyPayment}` : ''}${liab.aprPct ? `，年化${liab.aprPct}%` : ''}${liab.totalPeriods ? `，进度${liab.paidPeriods ?? 0}/${liab.totalPeriods}期` : ''}${liab.nextDueDate ? `，下期还款日${liab.nextDueDate}` : ''}。`,
      boost: 1.5,
    });
  }
  for (const alert of acc.diagnostics.alerts) {
    candidates.push({
      moduleLabel: '个人记账·财务体检',
      title: alert.title,
      text: `${alert.metric ? `[${alert.metric}] ` : ''}${alert.detail} ${alert.actionHint ?? ''}`,
      boost: 1.2,
    });
  }

  return { executiveSummary, candidates };
}

export function buildAccountingAiPrompt(
  snapshot: AccountingSnapshot,
  options?: { scopeMonth?: string; focusPrompt?: string }
): { systemPrompt: string; userPrompt: string; scopeMonth: string } {
  const scopeMonth = (options?.scopeMonth || 'all').trim() || 'all';
  const focusPrompt = anonymizeLabel(options?.focusPrompt || '').slice(0, 300);

  const scopedTxs =
    scopeMonth === 'all'
      ? snapshot.transactions
      : snapshot.transactions.filter((t) => t.month === scopeMonth);

  let grossExp = 0;
  let refundSum = 0;
  let incomeSum = 0;
  const catTotals = new Map<string, { amount: number; count: number }>();
  const incTotals = new Map<string, { amount: number; count: number }>();
  const merchantTotals = new Map<string, { amount: number; count: number; category: string }>();

  for (const tx of scopedTxs) {
    if (tx.role === 'expense') {
      grossExp += tx.amount;
      const c = catTotals.get(tx.category) ?? { amount: 0, count: 0 };
      c.amount += tx.amount;
      c.count += 1;
      catTotals.set(tx.category, c);
      if (tx.category !== '人情转账') {
        const mKey = anonymizeLabel(tx.counterparty || tx.item || '未知商户');
        const m = merchantTotals.get(mKey) ?? { amount: 0, count: 0, category: tx.category };
        m.amount += tx.amount;
        m.count += 1;
        merchantTotals.set(mKey, m);
      }
    } else if (tx.role === 'refund') {
      refundSum += tx.amount;
    } else if (tx.role === 'income') {
      incomeSum += tx.amount;
      const ic = incTotals.get(tx.category) ?? { amount: 0, count: 0 };
      ic.amount += tx.amount;
      ic.count += 1;
      incTotals.set(tx.category, ic);
    }
  }

  const netExp = round2(Math.max(0, grossExp - refundSum));
  const netCash = round2(incomeSum - netExp);

  const topCats = Array.from(catTotals.entries())
    .map(([category, v]) => ({ category, amount: round2(v.amount), count: v.count }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10);

  const topMerchants = Array.from(merchantTotals.entries())
    .map(([merchant, v]) => ({ merchant, category: v.category, amount: round2(v.amount), count: v.count }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10);

  const anonymizedPayload = {
    scope: scopeMonth === 'all' ? `全周期 (${snapshot.dateRange.start} ~ ${snapshot.dateRange.end})` : `单月 ${scopeMonth}`,
    monthlyBudget: snapshot.monthlyBudget,
    cashflow: {
      grossExpense: round2(grossExp),
      refundOffset: round2(refundSum),
      netExpense: netExp,
      totalIncome: round2(incomeSum),
      netCashflow: netCash,
    },
    assetsAndLiabilities: snapshot.diagnostics.assetsVsLiabilities,
    baselineMetrics: snapshot.diagnostics.baselineMetrics,
    investmentAssets: snapshot.assets.map((a) => ({
      name: anonymizeLabel(a.name),
      platform: a.platform,
      kind: a.kind,
      balance: a.balance,
      ytdProfit: a.ytdProfit,
      ytdReturnPct: a.ytdReturnPct,
      riskLevel: a.riskLevel,
      asOf: a.updatedAt.slice(0, 10),
    })),
    incomeContracts: snapshot.incomeContracts
      .filter((c) => c.status === 'active')
      .map((c) => ({
        title: anonymizeLabel(c.title),
        startDate: c.startDate,
        endDate: c.endDate,
        monthlyRent: c.monthlyRent,
        freeRentMonths: c.freeRentMonths,
        totalContractAmount: c.totalContractAmount,
        receivedAmount: c.receivedAmount,
        remainingAmount: c.remainingAmount,
        avgMonthlyNet: c.avgMonthlyNet,
        annualCostNote: c.annualCostNote,
      })),
    activeLiabilities: snapshot.liabilities
      .filter((l) => l.status === 'active')
      .map((l) => ({
        name: anonymizeLabel(l.name),
        kind: l.kind,
        principal: l.principal,
        remainingPrincipal: l.remainingPrincipal,
        aprPct: l.aprPct,
        paidPeriods: l.paidPeriods,
        totalPeriods: l.totalPeriods,
        monthlyPayment: l.monthlyPayment,
        remainingInterest: l.remainingInterest,
        dueDay: l.dueDay,
      })),
    monthlyTrendLast6: snapshot.monthlySeries.slice(-6).map((m) => ({
      month: m.month,
      netExpense: m.netExpense,
      income: m.income,
      netCashflow: m.netCashflow,
    })),
    expenseCategories: topCats,
    incomeCategories: Array.from(incTotals.entries()).map(([category, v]) => ({
      category,
      amount: round2(v.amount),
      count: v.count,
    })),
    topMerchantsExcludingPersonalTransfers: topMerchants,
    recurringDrains: snapshot.diagnostics.recurringDrains.slice(0, 8).map((d) => ({
      merchant: anonymizeLabel(d.merchant),
      category: d.category,
      months: d.months,
      count: d.count,
      totalAmount: d.totalAmount,
      monthlyAvg: d.monthlyAvg,
    })),
    localAlerts: snapshot.diagnostics.alerts.map((a) => ({
      severity: a.severity,
      title: a.title,
      metric: a.metric,
    })),
  };

  const systemPrompt = [
    '你是一位极度务实、直击痛点、绝不讲空话套话的注册财务规划师（CFP）与个人现金流审计师。',
    '你会基于用户脱敏后的真实多端记账统计数据，给出一针见血、量化到具体金额和动作的财务诊断与优化方案。',
    '核心要求：',
    '1. 所有结论必须严格引用输入 JSON 中的真实数字，禁止编造未出现的数据。',
    '2. 重点关注：净现金与负债风险（尤其是消费贷成本 vs 理财投资风险）、刚性支出占薪资比、高频小额漏损（外卖/打车/咖啡/网购）、AI/软件生产性订阅与娱乐消费区分、月度预算现实性。',
    '3. 必须严格输出合法 JSON 对象，结构如下：',
    '{',
    '  "score": 0到100之间的整数财务健康分,',
    '  "summary": "2~3句直白的核心诊断总评，点出最大风险与最优先动作",',
    '  "sections": [',
    '    {',
    '      "title": "板块标题（如：现金流与负债风险 / 消费结构与高频漏损 / 资金配置与还款策略）",',
    '      "severity": "critical | warning | info | positive",',
    '      "findings": ["带具体金额的实证发现1", "发现2"],',
    '      "actions": ["具体可执行动作1", "动作2"]',
    '    }',
    '  ],',
    '  "quickWins": [',
    '    {',
    '      "title": "30天内立即可执行的省钱或止损项",',
    '      "estimatedMonthlySave": 数字（人民币元/月）,',
    '      "how": "具体怎么做（1句话）"',
    '    }',
    '  ],',
    '  "budgetRecommendation": {',
    '    "suggestedMonthlyBudget": 建议设置的月度消费预算整数（元）,',
    '    "rationale": "结合当前薪资、月供和日常基线的1~2句预算理由"',
    '  }',
    '}',
  ].join('\n');

  const userPrompt = [
    '以下是脱敏后的个人账本汇总数据（JSON）：',
    JSON.stringify(anonymizedPayload, null, 2),
    focusPrompt ? `\n用户额外关注的问题：${focusPrompt}` : '',
    '\n请输出严格符合上述 Schema 的 JSON 财务诊断报告（中文，sections 3~4 项，quickWins 3~5 项）。',
  ].join('\n');

  return { systemPrompt, userPrompt, scopeMonth };
}

export function parseAccountingAiAdviceJson(
  raw: Record<string, unknown>,
  meta: {
    scopeMonth: string;
    focusPrompt?: string;
    model: DeepSeekModelId;
    usage?: AccountingAiAdviceReport['usage'];
  }
): AccountingAiAdviceReport {
  const clampScore = Math.max(
    1,
    Math.min(100, Math.round(Number(raw.score) || 60))
  );
  const summary =
    typeof raw.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim()
      : '已完成本期账单结构、现金流与负债诊断。';

  const allowedSev = new Set(['critical', 'warning', 'info', 'positive']);
  const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
  const sections: AccountingAiAdviceSection[] = rawSections
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .slice(0, 6)
    .map((s) => ({
      title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : '财务观察',
      severity: allowedSev.has(String(s.severity))
        ? (String(s.severity) as AccountingAiAdviceSection['severity'])
        : 'info',
      findings: Array.isArray(s.findings)
        ? s.findings.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5)
        : [],
      actions: Array.isArray(s.actions)
        ? s.actions.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5)
        : [],
    }))
    .filter((s) => s.findings.length > 0 || s.actions.length > 0);

  const rawWins = Array.isArray(raw.quickWins) ? raw.quickWins : [];
  const quickWins: AccountingAiQuickWin[] = rawWins
    .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
    .slice(0, 6)
    .map((w) => ({
      title: typeof w.title === 'string' && w.title.trim() ? w.title.trim() : '支出优化项',
      estimatedMonthlySave: Math.max(0, round2(Number(w.estimatedMonthlySave) || 0)),
      how: typeof w.how === 'string' ? w.how.trim() : '',
    }))
    .filter((w) => w.title);

  const rawBudget =
    raw.budgetRecommendation && typeof raw.budgetRecommendation === 'object'
      ? (raw.budgetRecommendation as Record<string, unknown>)
      : {};
  const suggestedMonthlyBudget = Math.max(
    1000,
    Math.round(Number(rawBudget.suggestedMonthlyBudget) || 6500)
  );
  const rationale =
    typeof rawBudget.rationale === 'string' && rawBudget.rationale.trim()
      ? rawBudget.rationale.trim()
      : '建议结合月供与日常消费基线设定弹性预算上限。';

  return {
    id: `advice-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: new Date().toISOString(),
    scopeMonth: meta.scopeMonth,
    focusPrompt: meta.focusPrompt?.trim() || undefined,
    model: meta.model,
    score: clampScore,
    summary,
    sections,
    quickWins,
    budgetRecommendation: {
      suggestedMonthlyBudget,
      rationale,
    },
    usage: meta.usage,
  };
}

export async function generateAccountingAiAdvice(options?: {
  scopeMonth?: string;
  focusPrompt?: string;
  model?: DeepSeekModelId;
}): Promise<{ report: AccountingAiAdviceReport; snapshot: AccountingSnapshot }> {
  const snapshot = await getAccountingSnapshot();
  const model = normalizeDeepSeekModel(options?.model);
  const { systemPrompt, userPrompt, scopeMonth } = buildAccountingAiPrompt(snapshot, {
    scopeMonth: options?.scopeMonth,
    focusPrompt: options?.focusPrompt,
  });

  const { data, usage } = await callDeepSeekJson<Record<string, unknown>>({
    systemPrompt,
    userPrompt,
    model,
    maxTokens: model === 'deepseek-reasoner' ? 4096 : 2000,
    temperature: 0.25,
  });

  const report = parseAccountingAiAdviceJson(data, {
    scopeMonth,
    focusPrompt: options?.focusPrompt,
    model,
    usage,
  });

  await mutateAccountingStore((store) => {
    const history = Array.isArray(store.aiAdviceHistory) ? [...store.aiAdviceHistory] : [];
    history.unshift(report);
    store.aiAdviceHistory = history.slice(0, 10);
  });

  return { report, snapshot: await getAccountingSnapshot() };
}

export async function deleteAccountingAiAdvice(id: string): Promise<boolean> {
  let removed = false;
  await mutateAccountingStore((store) => {
    const list = Array.isArray(store.aiAdviceHistory) ? store.aiAdviceHistory : [];
    const next = list.filter((r) => r.id !== id);
    removed = next.length < list.length;
    store.aiAdviceHistory = next;
  });
  return removed;
}

export async function getAccountingSnapshot(): Promise<AccountingSnapshot> {
  const store = await readAccountingStore();
  return buildAccountingSnapshot(store);
}

export async function discoverDownloadBills(
  homeDir = os.homedir()
): Promise<DiscoveredDownloadBill[]> {
  const downloadsDir = path.join(homeDir, 'Downloads');
  let entries;
  try {
    entries = await fs.readdir(downloadsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const billExtRe = /\.(csv|xlsx|zip|pdf)$/i;
  const billHintRe = /支付宝|alipay|微信|wechat|招行|招商|cmb|农行|农业|abc|账单|流水|消费|交易|对账/i;
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const candidates: Array<DiscoveredDownloadBill & { mtimeMs: number }> = [];

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    if (!billExtRe.test(entry.name)) continue;
    const fullPath = path.join(downloadsDir, entry.name);
    try {
      const stat = await fs.stat(fullPath);
      if (stat.mtimeMs < cutoff && !billHintRe.test(entry.name)) continue;
      if (!billHintRe.test(entry.name) && stat.size > 30 * 1024 * 1024) continue;
      let hint = '账单文件';
      if (/支付宝|alipay/i.test(entry.name)) hint = '支付宝账单';
      else if (/微信|wechat/i.test(entry.name)) hint = '微信账单';
      else if (/招行|招商|cmb/i.test(entry.name)) hint = '招商银行流水';
      else if (/农行|农业|abc/i.test(entry.name)) hint = '农业银行流水';
      candidates.push({
        name: entry.name,
        path: fullPath,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        hint,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // ignore stat errors
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return candidates.slice(0, 20).map(({ mtimeMs: _omit, ...rest }) => rest);
}

export async function importStatementFromLocalPath(
  filePath: string
): Promise<{ batches: AccountingImportBatch[]; snapshot: AccountingSnapshot }> {
  const homeDir = path.resolve(os.homedir());
  const downloadsDir = path.resolve(homeDir, 'Downloads');
  const resolved = path.resolve(filePath.trim());
  if (!resolved.startsWith(downloadsDir + path.sep) && !resolved.startsWith(homeDir + path.sep)) {
    throw new Error('仅支持导入个人目录下的账单文件');
  }
  const safeExt = path.extname(resolved).toLowerCase();
  if (!['.zip', '.csv', '.xlsx', '.pdf'].includes(safeExt)) {
    throw new Error(`不支持的文件格式：${safeExt}`);
  }
  const stat = await fs.stat(resolved);
  if (!stat.isFile()) {
    throw new Error('选中的不是有效文件');
  }
  return importStatementFiles([
    {
      path: resolved,
      fileName: path.basename(resolved),
      source: 'auto',
      password: '',
    },
  ]);
}

const VISION_OCR_JXA = `
ObjC.import("Vision");
ObjC.import("Foundation");
function run(argv) {
  var imgPath = argv[0];
  var nsUrl = $.NSURL.fileURLWithPath(imgPath);
  var handler = $.VNImageRequestHandler.alloc.initWithURLOptions(nsUrl, $.NSDictionary.dictionary);
  var req = $.VNRecognizeTextRequest.alloc.init;
  req.recognitionLevel = 0;
  req.recognitionLanguages = $(["zh-Hans", "en-US"]);
  req.usesLanguageCorrection = true;
  var err = Ref();
  handler.performRequestsError($([req]), err);
  var obs = req.results;
  var lines = [];
  if (obs) {
    var count = obs.count;
    for (var i = 0; i < count; i++) {
      var cands = obs.objectAtIndex(i).topCandidates(1);
      if (cands && cands.count > 0) {
        var s = ObjC.unwrap(cands.objectAtIndex(0).string);
        if (s && s.trim()) lines.push(s.trim());
      }
    }
  }
  return JSON.stringify(lines);
}
`;

export async function recognizeImageTextMacOS(imagePath: string): Promise<string[]> {
  const { stdout } = await execFileAsync(
    '/usr/bin/osascript',
    ['-l', 'JavaScript', '-e', VISION_OCR_JXA, imagePath],
    { timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout.trim() || '[]') as unknown;
  return Array.isArray(parsed) ? parsed.map((x) => String(x || '').trim()).filter(Boolean) : [];
}

export function parseBillOcrLines(
  lines: string[],
  fallbackDate = new Date().toISOString().slice(0, 10)
): BillOcrParseResult {
  const cleanLines = lines.map((l) => l.trim()).filter(Boolean);
  const fullText = cleanLines.join('\n');
  const lower = fullText.toLowerCase();

  let source: AccountingSource = 'manual';
  let paymentMethod = '截图识图';
  if (/微信支付|微信零钱|wechat pay|零钱通/i.test(fullText)) {
    source = 'wechat';
    paymentMethod = '微信支付';
  } else if (/支付宝|花呗|余额宝|alipay/i.test(fullText)) {
    source = 'alipay';
    paymentMethod = '支付宝';
  } else if (/招商银行|掌上生活|招行/i.test(fullText)) {
    source = 'cmb';
    paymentMethod = '招商银行';
  } else if (/农业银行|农行/i.test(fullText)) {
    source = 'abc';
    paymentMethod = '农业银行';
  } else if (/apple pay|云闪付|信用卡|储蓄卡/i.test(fullText)) {
    const m = fullText.match(/(Apple Pay|云闪付|[\u4e00-\u9fff]{2,6}银行(?:信用卡|储蓄卡)?)/i);
    if (m) paymentMethod = m[1];
  }

  // Date extraction
  let date = fallbackDate;
  const dateMatch = fullText.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (dateMatch) {
    date = `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`;
  }

  // Direction detection
  let direction: 'out' | 'in' = 'out';
  if (/(收款成功|收入|退款成功|转入成功|到账|\+\s*[¥￥]?\d+\.\d{2})/.test(fullText) && !/付款给|实付|支付成功/.test(fullText)) {
    direction = 'in';
  }

  // Amount extraction: prefer tagged or currency-prefixed amounts, fallback to decimal numbers
  let amount: number | null = null;
  const taggedMatch = fullText.match(
    /(?:实付(?:金额)?|支付金额|合计|总计|应付|订单金额|消费金额|收款金额|付款金额)\s*[:：]?\s*[¥￥RMB]?\s*([+-]?\d+(?:,\d{3})*(?:\.\d{1,2})?)/i
  );
  if (taggedMatch) {
    amount = Math.abs(Number(taggedMatch[1].replace(/,/g, '')));
  } else {
    const currencyMatches = [...fullText.matchAll(/([+-])?\s*[¥￥]\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/g)];
    if (currencyMatches.length > 0) {
      // Pick the largest plausible currency value or explicit signed line
      const signed = currencyMatches.find((m) => m[1] === '-' || m[1] === '+');
      if (signed) {
        if (signed[1] === '+') direction = 'in';
        amount = Number(signed[2].replace(/,/g, ''));
      } else {
        const vals = currencyMatches.map((m) => Number(m[2].replace(/,/g, ''))).filter((n) => n > 0 && n < 1_000_000);
        if (vals.length > 0) amount = Math.max(...vals);
      }
    } else {
      for (const line of cleanLines) {
        const dec = line.match(/^([+-])?\s*(\d{1,6}\.\d{2})$/);
        if (dec) {
          if (dec[1] === '+') direction = 'in';
          const n = Number(dec[2]);
          if (n > 0) {
            amount = n;
            break;
          }
        }
      }
    }
  }

  // Counterparty & item extraction
  let counterparty = '';
  let item = '';
  const merchantMatch = fullText.match(/(?:收款方|商户(?:全称|名称)?|商家|对方账户|付款给)\s*[:：]?\s*([^\n]{2,40})/);
  if (merchantMatch) {
    counterparty = merchantMatch[1].trim();
  }
  const itemMatch = fullText.match(/(?:商品(?:说明|名称)?|交易说明|备注)\s*[:：]?\s*([^\n]{2,60})/);
  if (itemMatch) {
    item = itemMatch[1].trim();
  }
  if (!counterparty) {
    const ignoredRe =
      /^(微信支付|支付宝|支付成功|收款成功|付款成功|全部账单|账单详情|当前状态|支付时间|支付方式|交易单号|商户单号|\d{2}:\d{2}|[¥￥+-]?\d+(\.\d+)?|\d{10,}|20\d{2}[-/年])/;
    const candidateLine = cleanLines.find(
      (l) => l.length >= 2 && l.length <= 32 && !ignoredRe.test(l)
    );
    if (candidateLine) counterparty = candidateLine;
  }
  if (!item) item = counterparty || '截图消费';

  const category =
    direction === 'in'
      ? /退款/.test(lower)
        ? '其他收入'
        : /工资|薪资/.test(lower)
          ? '工资薪酬'
          : '转账收款'
      : classifyExpenseCategory({
          rawCategory: '',
          counterparty,
          item: `${item} ${fullText.slice(0, 200)}`,
          paymentMethod,
        });

  return {
    lines: cleanLines,
    rawText: fullText,
    direction,
    amount: amount && Number.isFinite(amount) ? round2(amount) : null,
    date,
    source,
    paymentMethod,
    counterparty: counterparty || '识别商户',
    item,
    category,
  };
}

export async function ocrReceiptImageBase64(input: {
  imageBase64: string;
  fileName?: string;
}): Promise<{ parsed: BillOcrParseResult; lines: string[] }> {
  const rawExt = path.extname(input.fileName || '').toLowerCase();
  const safeExt = ['.png', '.jpg', '.jpeg', '.webp', '.heic'].includes(rawExt) ? rawExt : '.png';
  const b64 = input.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stillwater-ocr-'));
  const tmpImg = path.join(tmpDir, `receipt${safeExt}`);
  try {
    await fs.writeFile(tmpImg, Buffer.from(b64, 'base64'));
    const lines = await recognizeImageTextMacOS(tmpImg);
    const parsed = parseBillOcrLines(lines);
    return { parsed, lines };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
