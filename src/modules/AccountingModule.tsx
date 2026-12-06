import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileSpreadsheet,
  Filter,
  Landmark,
  Layers,
  PiggyBank,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react';
import type {
  AccountingAiAdviceReport,
  AccountingAssetKind,
  AccountingLiabilityKind,
  AccountingRole,
  AccountingSnapshot,
  AccountingSource,
  AccountingTransaction,
  DeepSeekModelId,
  DiscoveredDownloadBill,
} from '../../shared/types';
import { api } from '../lib/api';
import { AccountingAdvisorPanel } from './AccountingAdvisorPanel';
import {
  AppAlert,
  AppFilterPills,
  AppMeter,
  AppSearchField,
  AppSelect,
  AppTabs,
  Badge,
  Button,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  ProgressBar,
  SectionHeader,
} from '../components/ui';

const EXPENSE_CATEGORIES = [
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
];

const INCOME_CATEGORIES = ['工资薪酬', '房租收入', '转账收款', '红包礼金', '理财收益', '其他收入'];

const NON_PL_CATEGORIES = [
  '退款冲销',
  '内部互转',
  '理财申赎',
  '信用还款',
  '贷款放款',
  '贷款还款',
  '跨端重复',
  '已忽略',
];

const SOURCE_META: Record<
  AccountingSource,
  { label: string; short: string; badgeCls: string; dotColor: string }
> = {
  alipay: {
    label: '支付宝',
    short: '支付宝',
    badgeCls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
    dotColor: '#0284c7',
  },
  wechat: {
    label: '微信支付',
    short: '微信',
    badgeCls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dotColor: '#059669',
  },
  cmb: {
    label: '招商银行',
    short: '招行',
    badgeCls: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dotColor: '#e11d48',
  },
  abc: {
    label: '农业银行',
    short: '农行',
    badgeCls: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/25',
    dotColor: '#0d9488',
  },
  manual: {
    label: '手动记账',
    short: '手动',
    badgeCls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dotColor: '#d97706',
  },
};

const ROLE_META: Record<
  AccountingRole,
  { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }
> = {
  expense: { label: '支出', tone: 'danger' },
  income: { label: '收入', tone: 'success' },
  refund: { label: '退款冲销', tone: 'accent' },
  transfer: { label: '内部流转', tone: 'neutral' },
  duplicate_channel: { label: '跨端重复', tone: 'warning' },
  ignored: { label: '已忽略', tone: 'neutral' },
};

const CAT_COLORS = [
  '#2563eb',
  '#0d9488',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0284c7',
  '#059669',
  '#ea580c',
  '#4f46e5',
  '#db2777',
  '#65a30d',
  '#0891b2',
  '#64748b',
  '#94a3b8',
];

function fmtMoney(n: number): string {
  const abs = Math.abs(n);
  return `${n < 0 ? '-' : ''}¥${abs.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtCompactMoney(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 10000) {
    return `${n < 0 ? '-' : ''}¥${(abs / 10000).toFixed(2)}万`;
  }
  return fmtMoney(n);
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

type AccountingSubTab = 'overview' | 'ledger' | 'advisor' | 'audit';
type LedgerRoleFilter = 'effective' | 'expense' | 'income' | 'refund' | 'transfer' | 'duplicate_channel' | 'all';

interface AccountingModuleProps {
  snapshot: AccountingSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onImportStatement: (payload: {
    fileName: string;
    contentBase64: string;
    source?: string;
    password?: string;
  }) => Promise<void>;
  onAddManual: (payload: {
    date: string;
    time?: string;
    role: 'expense' | 'income' | 'transfer';
    amount: number;
    category: string;
    counterparty: string;
    item?: string;
    paymentMethod?: string;
    note?: string;
  }) => Promise<void>;
  onUpdateTransaction: (
    id: string,
    patch: { role?: AccountingRole; category?: string; note?: string }
  ) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
  onUpdateBudget: (monthlyBudget: number) => Promise<void>;
  onUpsertAsset: (payload: {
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
  }) => Promise<void>;
  onQuickUpdateAssetValue: (
    id: string,
    payload: {
      balance: number;
      ytdProfit?: number;
      ytdReturnPct?: number;
      dailyChange?: number;
      asOfDate?: string;
    }
  ) => Promise<void>;
  onDeleteAsset: (id: string) => Promise<void>;
  onMarkContractReceived: (
    contractId: string,
    period: number,
    payload?: { receivedDate?: string; recordIncomeTx?: boolean }
  ) => Promise<void>;
  onUpsertLiability: (payload: {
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
  }) => Promise<void>;
  onRecordLiabilityPayment: (
    id: string,
    payload?: { paidDate?: string; recordInterestExpense?: boolean }
  ) => Promise<void>;
  onDeleteLiability: (id: string) => Promise<void>;
  onGenerateAiAdvice: (payload: {
    scopeMonth: string;
    focusPrompt?: string;
    model: DeepSeekModelId;
  }) => Promise<AccountingAiAdviceReport>;
  onDeleteAiAdvice: (id: string) => Promise<void>;
}

export function AccountingModule({
  snapshot,
  loading,
  onRefresh,
  onImportStatement,
  onAddManual,
  onUpdateTransaction,
  onDeleteTransaction,
  onUpdateBudget,
  onUpsertAsset,
  onQuickUpdateAssetValue,
  onDeleteAsset,
  onMarkContractReceived,
  onUpsertLiability,
  onRecordLiabilityPayment,
  onDeleteLiability,
  onGenerateAiAdvice,
  onDeleteAiAdvice,
}: AccountingModuleProps) {
  const [subTab, setSubTab] = useState<AccountingSubTab>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<AccountingSource | 'all'>('all');

  // Ledger filters
  const [roleFilter, setRoleFilter] = useState<LedgerRoleFilter>('effective');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'amount_desc'>('date_desc');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 40;

  // Modals
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importSource, setImportSource] = useState<string>('auto');
  const [importPassword, setImportPassword] = useState('');
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState('');
  const [downloadBills, setDownloadBills] = useState<DiscoveredDownloadBill[]>([]);
  const [loadingDownloads, setLoadingDownloads] = useState(false);

  // Screenshot OCR bill entry modal
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrErr, setOcrErr] = useState('');
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState('');
  const [ocrRawText, setOcrRawText] = useState('');
  const [ocrRole, setOcrRole] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [ocrAmount, setOcrAmount] = useState('');
  const [ocrDate, setOcrDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [ocrCategory, setOcrCategory] = useState('餐饮美食');
  const [ocrCounterparty, setOcrCounterparty] = useState('');
  const [ocrItem, setOcrItem] = useState('');
  const [ocrPayment, setOcrPayment] = useState('微信支付');
  const [savingOcr, setSavingOcr] = useState(false);

  useEffect(() => {
    if (!importOpen) return;
    let cancelled = false;
    setLoadingDownloads(true);
    void api
      .discoverDownloadBills()
      .then((res) => {
        if (!cancelled) setDownloadBills(res.files);
      })
      .catch(() => {
        if (!cancelled) setDownloadBills([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDownloads(false);
      });
    return () => {
      cancelled = true;
    };
  }, [importOpen]);

  async function runOcrOnImageFile(file: File) {
    setOcrErr('');
    setOcrLoading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      setOcrPreviewUrl(dataUrl);
      const res = await api.ocrAccountingReceipt({
        imageBase64: dataUrl,
        fileName: file.name || 'receipt.png',
      });
      setOcrRawText(res.parsed.rawText || '');
      setOcrRole(res.parsed.direction === 'in' ? 'income' : 'expense');
      setOcrAmount(res.parsed.amount !== null ? String(res.parsed.amount) : '');
      setOcrDate(res.parsed.date || new Date().toISOString().slice(0, 10));
      setOcrCategory(res.parsed.category || '其他支出');
      setOcrCounterparty(res.parsed.counterparty || '');
      setOcrItem(res.parsed.item || '');
      setOcrPayment(res.parsed.paymentMethod || '截图识图');
    } catch (err) {
      setOcrErr(err instanceof Error ? err.message : '截图识别失败');
    } finally {
      setOcrLoading(false);
    }
  }

  useEffect(() => {
    if (!ocrOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            void runOcrOnImageFile(f);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [ocrOpen]);

  const [manualOpen, setManualOpen] = useState(false);
  const [mDate, setMDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [mRole, setMRole] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [mAmount, setMAmount] = useState('');
  const [mCategory, setMCategory] = useState('餐饮美食');
  const [mCounterparty, setMCounterparty] = useState('');
  const [mItem, setMItem] = useState('');
  const [mPaymentMethod, setMPaymentMethod] = useState('手动记账');
  const [mNote, setMNote] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  const [editingTx, setEditingTx] = useState<AccountingTransaction | null>(null);
  const [editRole, setEditRole] = useState<AccountingRole>('expense');
  const [editCategory, setEditCategory] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const ledgerTopRef = useRef<HTMLDivElement>(null);

  const txById = useMemo(() => {
    const map = new Map<string, AccountingTransaction>();
    for (const tx of snapshot?.transactions ?? []) {
      map.set(tx.id, tx);
    }
    return map;
  }, [snapshot]);

  const availableMonths = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.monthlySeries.map((m) => m.month).slice().reverse();
  }, [snapshot]);

  // Month-scoped counts per channel so the top "渠道" pills update live when switching 周期
  const monthChannelCounts = useMemo(() => {
    const counts = new Map<AccountingSource, number>();
    let total = 0;
    for (const tx of snapshot?.transactions ?? []) {
      if (selectedMonth !== 'all' && tx.month !== selectedMonth) continue;
      total += 1;
      counts.set(tx.source, (counts.get(tx.source) ?? 0) + 1);
    }
    return { total, counts };
  }, [snapshot, selectedMonth]);

  // Scoped transactions for active month + source
  const scopedTxs = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.transactions.filter((tx) => {
      if (selectedMonth !== 'all' && tx.month !== selectedMonth) return false;
      if (selectedSource !== 'all' && tx.source !== selectedSource) return false;
      return true;
    });
  }, [snapshot, selectedMonth, selectedSource]);

  // Live recomputed analytics for current month + source selection
  const scopedStats = useMemo(() => {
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

    const expCatMap = new Map<string, { amount: number; count: number }>();
    const incCatMap = new Map<string, { amount: number; count: number }>();
    const merchantMap = new Map<
      string,
      { amount: number; count: number; category: string; sources: Set<AccountingSource> }
    >();
    const srcMap = new Map<
      AccountingSource,
      { rawCount: number; gross: number; refund: number; income: number; transfer: number; dup: number }
    >();
    const topExpensesList: AccountingTransaction[] = [];

    for (const tx of scopedTxs) {
      const ss = srcMap.get(tx.source) ?? {
        rawCount: 0,
        gross: 0,
        refund: 0,
        income: 0,
        transfer: 0,
        dup: 0,
      };
      ss.rawCount += 1;

      if (tx.role === 'expense') {
        grossExpense += tx.amount;
        expenseCount += 1;
        ss.gross += tx.amount;
        topExpensesList.push(tx);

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
      } else if (tx.role === 'income') {
        totalIncome += tx.amount;
        incomeCount += 1;
        ss.income += tx.amount;

        const ic = incCatMap.get(tx.category) ?? { amount: 0, count: 0 };
        ic.amount += tx.amount;
        ic.count += 1;
        incCatMap.set(tx.category, ic);
      } else if (tx.role === 'transfer') {
        transferCount += 1;
        transferAmount += tx.amount;
        ss.transfer += 1;
      } else if (tx.role === 'duplicate_channel') {
        duplicateCount += 1;
        duplicateAmount += tx.amount;
        ss.dup += 1;
      }
      srcMap.set(tx.source, ss);
    }

    grossExpense = round2(grossExpense);
    refundOffset = round2(refundOffset);
    const netExpense = round2(Math.max(0, grossExpense - refundOffset));
    totalIncome = round2(totalIncome);
    const netCashflow = round2(totalIncome - netExpense);
    const savingsRate = totalIncome > 0 ? round2((netCashflow / totalIncome) * 100) : 0;

    const expenseCategories = Array.from(expCatMap.entries())
      .map(([category, v]) => ({
        category,
        amount: round2(v.amount),
        count: v.count,
        share: grossExpense > 0 ? round2((v.amount / grossExpense) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const incomeCategories = Array.from(incCatMap.entries())
      .map(([category, v]) => ({
        category,
        amount: round2(v.amount),
        count: v.count,
        share: totalIncome > 0 ? round2((v.amount / totalIncome) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const topMerchants = Array.from(merchantMap.entries())
      .map(([merchant, v]) => ({
        merchant,
        amount: round2(v.amount),
        count: v.count,
        category: v.category,
        sources: Array.from(v.sources),
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);

    const topExpenses = topExpensesList.sort((a, b) => b.amount - a.amount).slice(0, 8);

    const sourceOrder: AccountingSource[] = ['alipay', 'wechat', 'cmb', 'abc', 'manual'];
    const sources = sourceOrder
      .filter((s) => srcMap.has(s))
      .map((s) => {
        const st = srcMap.get(s)!;
        return {
          source: s,
          rawCount: st.rawCount,
          netExpense: round2(Math.max(0, st.gross - st.refund)),
          income: round2(st.income),
          refund: round2(st.refund),
          transfer: st.transfer,
          dup: st.dup,
        };
      });

    return {
      grossExpense,
      refundOffset,
      netExpense,
      totalIncome,
      netCashflow,
      savingsRate,
      expenseCount,
      incomeCount,
      refundCount,
      transferCount,
      transferAmount: round2(transferAmount),
      duplicateCount,
      duplicateAmount: round2(duplicateAmount),
      expenseCategories,
      incomeCategories,
      topMerchants,
      topExpenses,
      sources,
    };
  }, [scopedTxs]);

  // Monthly series filtered by selectedSource (so bar chart updates cleanly when clicking Alipay/WeChat/CMB/ABC)
  const monthlyChartData = useMemo(() => {
    if (!snapshot) return [];
    if (selectedSource === 'all') return snapshot.monthlySeries;
    const map = new Map<string, { gross: number; refund: number; income: number; txCount: number }>();
    for (const m of snapshot.monthlySeries) {
      map.set(m.month, { gross: 0, refund: 0, income: 0, txCount: 0 });
    }
    for (const tx of snapshot.transactions) {
      if (tx.source !== selectedSource) continue;
      const entry = map.get(tx.month) ?? { gross: 0, refund: 0, income: 0, txCount: 0 };
      if (tx.role === 'expense') {
        entry.gross += tx.amount;
        entry.txCount += 1;
      } else if (tx.role === 'refund') {
        entry.refund += tx.amount;
      } else if (tx.role === 'income') {
        entry.income += tx.amount;
        entry.txCount += 1;
      }
      map.set(tx.month, entry);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, v]) => {
        const netExpense = round2(Math.max(0, v.gross - v.refund));
        const income = round2(v.income);
        return {
          month,
          grossExpense: round2(v.gross),
          refundOffset: round2(v.refund),
          netExpense,
          income,
          netCashflow: round2(income - netExpense),
          txCount: v.txCount,
        };
      });
  }, [snapshot, selectedSource]);

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scopedTxs.filter((tx) => {
      if (roleFilter === 'effective') {
        if (tx.role !== 'expense' && tx.role !== 'income' && tx.role !== 'refund') return false;
      } else if (roleFilter !== 'all' && tx.role !== roleFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
      if (q) {
        const hay =
          `${tx.counterparty} ${tx.item} ${tx.category} ${tx.paymentMethod} ${tx.note} ${tx.externalId} ${tx.roleReason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === 'amount_desc') {
      return list.slice().sort((a, b) => b.amount - a.amount || b.occurredAt.localeCompare(a.occurredAt));
    }
    return list;
  }, [scopedTxs, roleFilter, categoryFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredLedger.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredLedger.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const dedupAuditRows = useMemo(() => {
    return scopedTxs.filter((tx) => tx.role === 'duplicate_channel');
  }, [scopedTxs]);

  const allCategoriesInScope = useMemo(() => {
    const set = new Set<string>();
    for (const tx of scopedTxs) set.add(tx.category);
    return Array.from(set);
  }, [scopedTxs]);

  const scrollToLedgerTop = () => {
    requestAnimationFrame(() => {
      ledgerTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleSelectMonth = (nextMonth: string) => {
    setSelectedMonth(nextMonth);
    setPage(1);
    if (categoryFilter !== 'all' && snapshot) {
      const stillExists = snapshot.transactions.some(
        (tx) =>
          (nextMonth === 'all' || tx.month === nextMonth) &&
          (selectedSource === 'all' || tx.source === selectedSource) &&
          tx.category === categoryFilter
      );
      if (!stillExists) setCategoryFilter('all');
    }
  };

  const openCategoryInLedger = (cat: string, role: LedgerRoleFilter = 'expense') => {
    setSearchQuery('');
    setCategoryFilter(cat);
    setRoleFilter(role);
    setPage(1);
    setSubTab('ledger');
    scrollToLedgerTop();
  };

  const openMerchantInLedger = (merchant: string) => {
    setSearchQuery(merchant);
    setRoleFilter('expense');
    setCategoryFilter('all');
    setPage(1);
    setSubTab('ledger');
    scrollToLedgerTop();
  };

  const handleBackToOverview = () => {
    setCategoryFilter('all');
    setSearchQuery('');
    setRoleFilter('effective');
    setPage(1);
    setSubTab('overview');
  };

  const openEditModal = (tx: AccountingTransaction) => {
    setEditingTx(tx);
    setEditRole(tx.role);
    setEditCategory(tx.category);
    setEditNote(tx.note || '');
  };

  const handleImportSubmit = async () => {
    if (!importFile) {
      setImportErr('请先选择一个账单文件');
      return;
    }
    setImporting(true);
    setImportErr('');
    try {
      const buf = await importFile.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const contentBase64 = btoa(binary);
      await onImportStatement({
        fileName: importFile.name,
        contentBase64,
        source: importSource,
        password: importPassword,
      });
      setImportOpen(false);
      setImportFile(null);
      setImportPassword('');
    } catch (err) {
      setImportErr(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImporting(false);
    }
  };

  const handleManualSubmit = async () => {
    const amt = Number(mAmount);
    if (!amt || amt <= 0) return;
    setSavingManual(true);
    try {
      await onAddManual({
        date: mDate,
        role: mRole,
        amount: amt,
        category: mCategory,
        counterparty: mCounterparty.trim() || '手动记录',
        item: mItem.trim() || mCategory,
        paymentMethod: mPaymentMethod.trim() || '手动记账',
        note: mNote.trim(),
      });
      setManualOpen(false);
      setMAmount('');
      setMCounterparty('');
      setMItem('');
      setMNote('');
    } finally {
      setSavingManual(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingTx) return;
    setSavingEdit(true);
    try {
      await onUpdateTransaction(editingTx.id, {
        role: editRole,
        category: editCategory,
        note: editNote,
      });
      setEditingTx(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const maxChartVal = useMemo(() => {
    let m = 1000;
    for (const pt of monthlyChartData) {
      if (pt.netExpense > m) m = pt.netExpense;
      if (pt.income > m) m = pt.income;
    }
    return m * 1.12;
  }, [monthlyChartData]);

  const budgetVal = snapshot?.monthlyBudget ?? 8000;
  const budgetRatio =
    selectedMonth !== 'all' && budgetVal > 0
      ? round2((scopedStats.netExpense / budgetVal) * 100)
      : 0;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="个人记账"
        description={
          snapshot && snapshot.summary.totalRows > 0
            ? `已整合 ${snapshot.sourceStats.map((s) => s.label).join(' · ')} 共 ${snapshot.summary.totalRows.toLocaleString()} 笔流水（${snapshot.dateRange.start} ~ ${snapshot.dateRange.end}），自动完成跨端扣款去重与退款冲销，数据仅存于本机 data/accounting.json。`
            : '支持导入支付宝（加密 ZIP/CSV）、微信支付（XLSX/CSV）、招商银行与农业银行（PDF/加密 ZIP）账单，自动跨端去重统计。'
        }
        action={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setBudgetDraft(String(budgetVal));
                setBudgetOpen(true);
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              月预算 {fmtCompactMoney(budgetVal)}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
              <Upload className="h-3.5 w-3.5" />
              导入账单
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setOcrErr('');
                setOcrPreviewUrl('');
                setOcrRawText('');
                setOcrAmount('');
                setOcrCounterparty('');
                setOcrItem('');
                setOcrOpen(true);
              }}
            >
              <Camera className="h-3.5 w-3.5" />
              截图记账
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setMRole('expense');
                setMCategory('餐饮美食');
                setManualOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              记一笔
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void onRefresh()}
              disabled={loading}
              title="重新加载账本数据"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </>
        }
      />

      {!snapshot || snapshot.summary.totalRows === 0 ? (
        <EmptyState
          icon={<Wallet className="h-8 w-8 text-[var(--text-muted)]" />}
          title="还没有记账数据"
          description="点击右上角「导入账单」上传支付宝、微信、招行或农行账单，或点击「记一笔」手动记账。"
          action={
            <Button variant="primary" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" />
              立即导入账单
            </Button>
          }
        />
      ) : (
        <>
          {/* Global Month & Source Filter Strip */}
          <Card className="p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-muted)] mr-0.5 flex items-center gap-1">
                <Filter className="h-3.5 w-3.5" />
                周期
              </span>
              <AppFilterPills
                ariaLabel="按月份周期筛选账单"
                value={selectedMonth}
                onChange={handleSelectMonth}
                items={[
                  { id: 'all', label: '全部周期' },
                  ...availableMonths.map((m) => ({
                    id: m,
                    label: <span className="tabular-nums">{m}</span>,
                  })),
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[var(--text-muted)] mr-0.5 flex items-center gap-1">
                  <Layers className="h-3.5 w-3.5" />
                  渠道
                </span>
                <AppFilterPills
                  ariaLabel="按账单渠道筛选"
                  value={selectedSource}
                  onChange={(v) => {
                    setSelectedSource(v as 'all' | AccountingSource);
                    setPage(1);
                  }}
                  items={[
                    { id: 'all', label: '全部渠道', count: monthChannelCounts.total },
                    ...snapshot.sourceStats.map((st) => {
                      const cnt = monthChannelCounts.counts.get(st.source) ?? 0;
                      return {
                        id: st.source,
                        label: (
                          <span className={`inline-flex items-center gap-1.5 ${cnt === 0 ? 'opacity-60' : ''}`}>
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: SOURCE_META[st.source].dotColor }}
                            />
                            {st.label}
                          </span>
                        ),
                        count: cnt,
                      };
                    }),
                  ]}
                />
              </div>

              {/* Sub-tab switcher */}
              <AppTabs
                ariaLabel="记账视图切换"
                value={subTab}
                onChange={(v) => setSubTab(v as AccountingSubTab)}
                items={[
                  { id: 'overview', label: '收支总览' },
                  { id: 'ledger', label: `流水明细 (${filteredLedger.length})` },
                  {
                    id: 'advisor',
                    label: `资产、负债与 AI (${snapshot.diagnostics.alerts.filter((a) => a.severity === 'critical' || a.severity === 'warning').length})`,
                  },
                  { id: 'audit', label: `去重与批次 (${dedupAuditRows.length})` },
                ]}
              />
            </div>
          </Card>

          {/* 4 Top KPI Cards in a balanced single row + slim dedup status bar */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Net Expense */}
            <Card className="p-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5 font-medium">
                  <TrendingDown className="h-3.5 w-3.5 text-rose-500" />
                  真实净支出
                </span>
                <span className="tabular-nums">{scopedStats.expenseCount} 笔</span>
              </div>
              <div className="mt-1.5 text-xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {fmtMoney(scopedStats.netExpense)}
              </div>
              <div className="mt-1.5 space-y-1">
                <div className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                  毛支出 {fmtCompactMoney(scopedStats.grossExpense)}
                  {scopedStats.refundOffset > 0 && (
                    <span className="text-sky-600 dark:text-sky-400">
                      {' '}
                      · 退款 -{fmtCompactMoney(scopedStats.refundOffset)}
                    </span>
                  )}
                </div>
                {selectedMonth !== 'all' && budgetVal > 0 ? (
                  <div className="space-y-1">
                    <AppMeter
                      ariaLabel="月度预算使用率"
                      value={Math.min(100, budgetRatio)}
                      maxValue={100}
                      tone={budgetRatio > 100 ? 'danger' : budgetRatio > 80 ? 'warning' : 'success'}
                    />
                    <div className="flex justify-between text-[11px] text-muted tabular-nums">
                      <span>预算 {fmtCompactMoney(budgetVal)}</span>
                      <span className={budgetRatio > 100 ? 'text-danger font-medium' : ''}>
                        已用 {budgetRatio.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    月均净支出 {fmtCompactMoney(snapshot.summary.avgMonthlyExpense)}
                  </div>
                )}
              </div>
            </Card>

            {/* 2. Real Income */}
            <Card className="p-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5 font-medium">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
                  真实收入
                </span>
                <span className="tabular-nums">{scopedStats.incomeCount} 笔</span>
              </div>
              <div className="mt-1.5 text-xl font-bold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400">
                {fmtMoney(scopedStats.totalIncome)}
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--text-muted)] truncate">
                {scopedStats.incomeCategories[0]
                  ? `主来源：${scopedStats.incomeCategories[0].category} (${scopedStats.incomeCategories[0].share.toFixed(1)}%)`
                  : '当前周期暂无入账'}
              </div>
            </Card>

            {/* 3. Net Cashflow */}
            <Card className="p-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5 font-medium">
                  <PiggyBank className="h-3.5 w-3.5 text-[var(--accent)]" />
                  净结余
                </span>
                <Badge tone={scopedStats.netCashflow >= 0 ? 'success' : 'warning'}>
                  {scopedStats.totalIncome > 0
                    ? `结余率 ${scopedStats.savingsRate.toFixed(1)}%`
                    : '无入账'}
                </Badge>
              </div>
              <div
                className={`mt-1.5 text-xl font-bold tracking-tight tabular-nums ${
                  scopedStats.netCashflow >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {scopedStats.netCashflow >= 0 ? '+' : ''}
                {fmtMoney(scopedStats.netCashflow)}
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--text-muted)] truncate">
                收入 − 净支出（不含互转与申赎）
              </div>
            </Card>

            {/* 4. Net Financial Worth (Savings + Investments - Liabilities) */}
            <Card className="p-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5 font-medium whitespace-nowrap">
                  <Landmark className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                  净金融资产
                </span>
                <Badge tone="success">
                  <CheckCircle2 className="h-3 w-3" />
                  卡核验无误
                </Badge>
              </div>
              <div
                className={`mt-1.5 text-xl font-bold tracking-tight tabular-nums ${
                  snapshot.diagnostics.assetsVsLiabilities.netFinancialWorth >= 0
                    ? 'text-[var(--text-primary)]'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {snapshot.diagnostics.assetsVsLiabilities.netFinancialWorth >= 0 ? '+' : ''}
                {fmtMoney(snapshot.diagnostics.assetsVsLiabilities.netFinancialWorth)}
              </div>
              <div className="mt-1.5 space-y-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span>储蓄卡 ({snapshot.bankBalances.length}张)</span>
                  <span className="font-medium text-[var(--text-secondary)]">
                    {fmtMoney(snapshot.diagnostics.assetsVsLiabilities.savingsBalance)}
                  </span>
                </div>
                {snapshot.diagnostics.assetsVsLiabilities.investmentAssetsTotal > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>理财市值 (浮动)</span>
                    <span className="font-medium text-sky-600 dark:text-sky-400">
                      +{fmtMoney(snapshot.diagnostics.assetsVsLiabilities.investmentAssetsTotal)}
                    </span>
                  </div>
                )}
                {snapshot.diagnostics.assetsVsLiabilities.totalLiabilities > 0 && (
                  <button
                    type="button"
                    onClick={() => setSubTab('advisor')}
                    className="mt-0.5 pt-1 border-t border-[var(--border-default)] w-full flex items-center justify-between gap-1 text-left hover:underline cursor-pointer"
                  >
                    <span className="text-rose-600 dark:text-rose-400 font-medium">已知负债</span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      -{fmtMoney(snapshot.diagnostics.assetsVsLiabilities.totalLiabilities)}
                    </span>
                  </button>
                )}
              </div>
            </Card>
          </div>

          {/* Slim Smart Dedup & Transfer Hygiene Strip */}
          <AppAlert
            status="accent"
            title="防重复统计已生效"
            description={
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                <span>
                  已去重跨端银行扣款 <strong className="text-foreground">{scopedStats.duplicateCount}</strong> 笔（{fmtCompactMoney(scopedStats.duplicateAmount)}）
                </span>
                <span>
                  内部互转/理财/还款 <strong className="text-foreground">{scopedStats.transferCount}</strong> 笔（{fmtCompactMoney(scopedStats.transferAmount)}）
                </span>
                <span>
                  退款冲销 <strong className="text-foreground">{scopedStats.refundCount}</strong> 笔（-{fmtCompactMoney(scopedStats.refundOffset)}）
                </span>
              </span>
            }
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="danger" size="sm" onClick={() => setSubTab('advisor')}>
                  负债体检与 AI 顾问 →
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setSubTab('audit')}>
                  去重审计 →
                </Button>
              </div>
            }
          />

          {/* ================================================================ */}
          {/* TAB 1: OVERVIEW                                                  */}
          {/* ================================================================ */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* Monthly Trend Bar Chart */}
              <Card className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      月度收支趋势
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      点击任意月份柱状图可下钻查看当月分类与明细
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                      真实收入
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                      净支出
                    </span>
                    {hoveredMonth && (() => {
                      const pt = monthlyChartData.find((x) => x.month === hoveredMonth);
                      if (!pt) return null;
                      return (
                        <span className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium tabular-nums text-[var(--text-primary)]">
                          {pt.month} · 收 {fmtCompactMoney(pt.income)} / 支{' '}
                          {fmtCompactMoney(pt.netExpense)} / 结余{' '}
                          {pt.netCashflow >= 0 ? '+' : ''}
                          {fmtCompactMoney(pt.netCashflow)}
                        </span>
                      );
                    })()}
                  </div>
                </div>

                <div className="overflow-x-auto pb-1">
                  <div className="min-w-[640px]">
                    <div className="grid grid-cols-13 gap-2 items-end h-48 pt-4 px-1" style={{ gridTemplateColumns: `repeat(${Math.max(1, monthlyChartData.length)}, minmax(0, 1fr))` }}>
                      {monthlyChartData.map((pt) => {
                        const incH = Math.max(2, (pt.income / maxChartVal) * 100);
                        const expH = Math.max(2, (pt.netExpense / maxChartVal) * 100);
                        const isSel = selectedMonth === pt.month;
                        return (
                          <button
                            key={pt.month}
                            type="button"
                            onMouseEnter={() => setHoveredMonth(pt.month)}
                            onMouseLeave={() => setHoveredMonth(null)}
                            onClick={() =>
                              handleSelectMonth(selectedMonth === pt.month ? 'all' : pt.month)
                            }
                            className={`group flex flex-col items-center h-full justify-end rounded-lg px-1 py-1.5 transition-colors cursor-pointer ${
                              isSel
                                ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]'
                                : 'hover:bg-[var(--bg-subtle)]'
                            }`}
                            title={`${pt.month}\n收入: ${fmtMoney(pt.income)}\n净支出: ${fmtMoney(pt.netExpense)}\n净结余: ${fmtMoney(pt.netCashflow)}`}
                          >
                            <div className="flex items-end gap-1 h-36 w-full justify-center">
                              <div
                                className="w-3 sm:w-3.5 rounded-t bg-emerald-500/85 group-hover:bg-emerald-500 transition-all"
                                style={{ height: `${pt.income > 0 ? incH : 0}%` }}
                              />
                              <div
                                className="w-3 sm:w-3.5 rounded-t bg-rose-500/85 group-hover:bg-rose-500 transition-all"
                                style={{ height: `${pt.netExpense > 0 ? expH : 0}%` }}
                              />
                            </div>
                            <span
                              className={`mt-1.5 text-[11px] tabular-nums ${
                                isSel
                                  ? 'font-semibold text-[var(--accent)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {pt.month.slice(2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </Card>

              {/* 2-Column Analytics Breakdown */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Expense Categories */}
                <Card className="p-4 lg:col-span-6">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        支出分类结构
                        {selectedMonth !== 'all' && <Badge tone="accent">{selectedMonth}</Badge>}
                      </h2>
                      <p className="text-xs text-[var(--text-muted)]">
                        按毛支出统计（点击分类直达明细）
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {selectedMonth !== 'all' && (
                        <button
                          type="button"
                          onClick={() => handleSelectMonth('all')}
                          className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          看全周期
                        </button>
                      )}
                      <span className="text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                        共 {scopedStats.expenseCategories.length} 类
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {scopedStats.expenseCategories.map((cat, idx) => (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() => openCategoryInLedger(cat.category, 'expense')}
                        className="w-full text-left group rounded-lg px-2 py-1.5 -mx-2 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: CAT_COLORS[idx % CAT_COLORS.length] }}
                            />
                            {cat.category}
                            <span className="text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
                              {cat.count} 笔
                            </span>
                          </span>
                          <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                            {fmtMoney(cat.amount)}{' '}
                            <span className="font-normal text-[var(--text-muted)]">
                              ({cat.share.toFixed(1)}%)
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.max(1.5, cat.share)}%`,
                              backgroundColor: CAT_COLORS[idx % CAT_COLORS.length],
                            }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </Card>

                {/* Right Column: Income + Source Breakdown + Top Merchants */}
                <div className="space-y-4 lg:col-span-6">
                  {/* Income Sources */}
                  <Card className="p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        收入来源分布
                        {selectedMonth !== 'all' && <Badge tone="accent">{selectedMonth}</Badge>}
                      </h2>
                      <span className="text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {fmtMoney(scopedStats.totalIncome)}
                      </span>
                    </div>
                    {scopedStats.incomeCategories.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">该周期暂无收入记录</p>
                    ) : (
                      <div className="space-y-2">
                        {scopedStats.incomeCategories.map((ic) => (
                          <button
                            key={ic.category}
                            type="button"
                            onClick={() => openCategoryInLedger(ic.category, 'income')}
                            className="w-full text-left rounded-lg px-2 py-1 -mx-2 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-medium text-[var(--text-primary)]">
                                {ic.category}{' '}
                                <span className="font-normal text-[var(--text-muted)]">
                                  ({ic.count} 笔)
                                </span>
                              </span>
                              <span className="tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                                +{fmtMoney(ic.amount)}{' '}
                                <span className="font-normal text-[var(--text-muted)]">
                                  ({ic.share.toFixed(1)}%)
                                </span>
                              </span>
                            </div>
                            <ProgressBar value={ic.share} tone="success" />
                          </button>
                        ))}
                      </div>
                    )}
                  </Card>

                  {/* Channel Breakdown */}
                  <Card className="p-4">
                    <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3 flex items-center gap-1.5">
                      四端渠道贡献（去重后）
                      {selectedMonth !== 'all' && <Badge tone="accent">{selectedMonth}</Badge>}
                    </h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-default)] text-[var(--text-muted)] text-left">
                            <th className="pb-2 font-medium">渠道</th>
                            <th className="pb-2 font-medium text-right">净支出</th>
                            <th className="pb-2 font-medium text-right">收入</th>
                            <th className="pb-2 font-medium text-right">已去重</th>
                            <th className="pb-2 font-medium text-right">内部流转</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)] tabular-nums">
                          {scopedStats.sources.map((s) => (
                            <tr key={s.source} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="py-2 font-medium">
                                <span
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${SOURCE_META[s.source].badgeCls}`}
                                >
                                  {SOURCE_META[s.source].label}
                                </span>
                              </td>
                              <td className="py-2 text-right font-medium text-[var(--text-primary)]">
                                {fmtMoney(s.netExpense)}
                              </td>
                              <td className="py-2 text-right text-emerald-600 dark:text-emerald-400">
                                {fmtMoney(s.income)}
                              </td>
                              <td className="py-2 text-right text-amber-600 dark:text-amber-400">
                                {s.dup > 0 ? `${s.dup} 笔` : '—'}
                              </td>
                              <td className="py-2 text-right text-[var(--text-muted)]">
                                {s.transfer > 0 ? `${s.transfer} 笔` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>

                  {/* Top Merchants */}
                  <Card className="p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        消费排行 Top 10 商户 / 对象
                        {selectedMonth !== 'all' && <Badge tone="accent">{selectedMonth}</Badge>}
                      </h2>
                      <span className="text-[11px] text-[var(--text-muted)]">点击可按商户筛选</span>
                    </div>
                    <div className="space-y-1.5">
                      {scopedStats.topMerchants.map((m, i) => (
                        <button
                          key={m.merchant}
                          type="button"
                          onClick={() => openMerchantInLedger(m.merchant)}
                          className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-4 text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                              {i + 1}
                            </span>
                            <span className="truncate font-medium text-[var(--text-primary)]">
                              {m.merchant}
                            </span>
                            <Badge tone="neutral">{m.category}</Badge>
                          </div>
                          <div className="shrink-0 tabular-nums text-right">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {fmtMoney(m.amount)}
                            </span>
                            <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">
                              {m.count}笔
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </Card>
                </div>
              </div>

              {/* Largest Single Expenses */}
              <Card className="p-4">
                <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3 flex items-center gap-1.5">
                  大额支出 Top 8
                  {selectedMonth !== 'all' && <Badge tone="accent">{selectedMonth}</Badge>}
                </h2>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {scopedStats.topExpenses.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => openEditModal(tx)}
                      className="text-left rounded-lg border border-[var(--border-default)] p-3 hover:border-[var(--accent)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                          -{fmtMoney(tx.amount)}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] ${SOURCE_META[tx.source].badgeCls}`}
                        >
                          {SOURCE_META[tx.source].short}
                        </span>
                      </div>
                      <div className="mt-1.5 text-xs font-medium text-[var(--text-primary)] truncate">
                        {tx.counterparty || tx.item}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                        {tx.item}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                        <span>{tx.date}</span>
                        <span>{tx.category}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: LEDGER TABLE                                              */}
          {/* ================================================================ */}
          {subTab === 'ledger' && (
            <div ref={ledgerTopRef} className="scroll-mt-4">
            <Card className="p-4 space-y-3">
              {/* Back-to-overview & active drilldown breadcrumb bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-default)]">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Button size="sm" variant="secondary" onClick={handleBackToOverview}>
                    <ArrowLeft className="h-3.5 w-3.5" />
                    返回收支总览
                  </Button>
                  <span className="text-[var(--text-muted)]">当前范围：</span>
                  <Badge tone="accent">
                    {selectedMonth === 'all' ? '全部周期' : selectedMonth}
                  </Badge>
                  {selectedSource !== 'all' && (
                    <Badge tone="neutral">{SOURCE_META[selectedSource].label}</Badge>
                  )}
                  {categoryFilter !== 'all' && (
                    <Badge tone="warning">分类：{categoryFilter}</Badge>
                  )}
                  {searchQuery.trim() && (
                    <Badge tone="warning">关键词：{searchQuery.trim()}</Badge>
                  )}
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    共 <strong className="text-[var(--text-primary)]">{filteredLedger.length}</strong> 笔 · 合计{' '}
                    <strong className="text-[var(--text-primary)]">
                      {fmtMoney(filteredLedger.reduce((s, x) => s + x.amount, 0))}
                    </strong>
                  </span>
                </div>
                {(categoryFilter !== 'all' || searchQuery.trim() || roleFilter !== 'effective') && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setSearchQuery('');
                      setRoleFilter('effective');
                      setPage(1);
                    }}
                    className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    清除下钻筛选
                  </button>
                )}
              </div>

              {/* Filter bar */}
              <div className="flex flex-wrap items-center gap-2">
                <AppSearchField
                  ariaLabel="搜索记账流水"
                  value={searchQuery}
                  onChange={(v) => {
                    setSearchQuery(v);
                    setPage(1);
                  }}
                  placeholder="搜索商户、商品、支付方式、备注、订单号..."
                  className="flex-1 min-w-[220px]"
                  fullWidth
                />
                <AppSelect
                  ariaLabel="按分类筛选"
                  size="sm"
                  value={categoryFilter}
                  onChange={(v) => {
                    setCategoryFilter(v);
                    setPage(1);
                  }}
                  className="shrink-0 min-w-[132px]"
                  options={[
                    { value: 'all', label: '全部分类' },
                    ...allCategoriesInScope.map((c) => ({ value: c, label: c })),
                  ]}
                />
                <AppSelect
                  ariaLabel="流水排序方式"
                  size="sm"
                  value={sortBy}
                  onChange={(v) => setSortBy(v as 'date_desc' | 'amount_desc')}
                  className="shrink-0 min-w-[144px]"
                  options={[
                    { value: 'date_desc', label: '按时间最新' },
                    { value: 'amount_desc', label: '按金额从大到小' },
                  ]}
                />
              </div>

              {/* Role pills */}
              <div className="flex flex-wrap items-center gap-2">
                <AppFilterPills
                  ariaLabel="按流水角色筛选明细"
                  value={roleFilter}
                  onChange={(v) => {
                    setRoleFilter(v as LedgerRoleFilter);
                    setPage(1);
                  }}
                  items={[
                    { id: 'effective', label: '有效收支 (支/收/退)' },
                    { id: 'expense', label: '仅支出' },
                    { id: 'income', label: '仅收入' },
                    { id: 'refund', label: '退款冲销' },
                    { id: 'transfer', label: '内部流转/还款' },
                    { id: 'duplicate_channel', label: '跨端已去重' },
                    { id: 'all', label: '全部原始流水' },
                  ]}
                />
                {(searchQuery || categoryFilter !== 'all' || roleFilter !== 'effective') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('all');
                      setRoleFilter('effective');
                      setPage(1);
                    }}
                    className="ml-auto text-xs text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    重置筛选
                  </button>
                )}
              </div>

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-default)] text-left text-[var(--text-muted)]">
                      <th className="py-2 pr-1.5 font-medium whitespace-nowrap">时间</th>
                      <th className="py-2 px-1.5 font-medium whitespace-nowrap">渠道</th>
                      <th className="py-2 px-1.5 font-medium whitespace-nowrap">分类</th>
                      <th className="py-2 px-1.5 font-medium">交易对方 / 商品说明</th>
                      <th className="py-2 px-1.5 font-medium whitespace-nowrap">支付方式</th>
                      <th className="py-2 px-1.5 font-medium whitespace-nowrap">状态</th>
                      <th className="py-2 px-1.5 font-medium text-right whitespace-nowrap">金额</th>
                      <th className="py-2 pl-1.5 font-medium text-right whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-[var(--text-muted)]">
                          当前筛选条件下没有流水记录
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((tx) => {
                        const isOut = tx.role === 'expense';
                        const isIn = tx.role === 'income' || tx.role === 'refund';
                        return (
                          <tr key={tx.id} className="hover:bg-[var(--bg-subtle)]/60">
                            <td className="py-2.5 pr-1.5 whitespace-nowrap tabular-nums text-[var(--text-muted)]">
                              <div>{tx.date}</div>
                              {!tx.occurredAt.endsWith('00:00:00') && (
                                <div className="text-[10px] opacity-75">{tx.occurredAt.slice(11, 16)}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-1.5 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-medium ${SOURCE_META[tx.source].badgeCls}`}
                              >
                                {SOURCE_META[tx.source].short}
                              </span>
                            </td>
                            <td className="py-2.5 px-1.5 whitespace-nowrap">
                              <Badge tone="neutral">{tx.category}</Badge>
                            </td>
                            <td className="py-2.5 px-1.5 max-w-[200px]">
                              <div className="font-medium text-[var(--text-primary)] truncate">
                                {tx.counterparty || '—'}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {tx.item || tx.rawCategory}
                                {tx.note ? ` · 备注: ${tx.note}` : ''}
                              </div>
                              {(tx.role === 'duplicate_channel' || tx.role === 'transfer') && (
                                <div className="text-[10px] text-amber-600 dark:text-amber-400 truncate mt-0.5">
                                  {tx.roleReason}
                                </div>
                              )}
                            </td>
                            <td
                              className="py-2.5 px-1.5 max-w-[110px] truncate text-[var(--text-secondary)]"
                              title={tx.paymentMethod || tx.accountLabel}
                            >
                              {tx.paymentMethod || tx.accountLabel}
                            </td>
                            <td className="py-2.5 px-1.5 whitespace-nowrap">
                              <Badge tone={ROLE_META[tx.role].tone}>
                                {ROLE_META[tx.role].label}
                              </Badge>
                            </td>
                            <td
                              className={`py-2.5 px-1.5 whitespace-nowrap text-right font-semibold tabular-nums ${
                                isOut
                                  ? 'text-[var(--text-primary)]'
                                  : isIn
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-[var(--text-muted)] line-through'
                              }`}
                            >
                              {isOut ? '-' : isIn ? '+' : ''}
                              {fmtMoney(tx.amount)}
                            </td>
                            <td className="py-2.5 pl-1.5 whitespace-nowrap text-right">
                              <button
                                type="button"
                                onClick={() => openEditModal(tx)}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                title="调整分类或账目角色"
                              >
                                <Edit3 className="h-3 w-3" />
                                调整
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                <span className="tabular-nums">
                  共 {filteredLedger.length.toLocaleString()} 条 · 第 {safePage} / {totalPages} 页
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    上一页
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    下一页
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 3: DEDUP AUDIT & IMPORT BATCHES                              */}
          {/* ================================================================ */}
          {subTab === 'audit' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
                <Button size="sm" variant="secondary" onClick={handleBackToOverview}>
                  <ArrowLeft className="h-3.5 w-3.5" />
                  返回收支总览
                </Button>
                <span className="text-[var(--text-muted)]">
                  当前去重审计周期：{selectedMonth === 'all' ? '全部周期' : selectedMonth}（{dedupAuditRows.length} 笔跨端镜像扣款）
                </span>
              </div>
              {/* Imported Batches */}
              <Card className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      已导入账单批次
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      重复导入同一份账单会自动按唯一交易哈希幂等跳过，不会产生重复记录
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    追加导入新账单
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {snapshot.batches.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-lg border border-[var(--border-default)] p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${SOURCE_META[b.source].badgeCls}`}
                          >
                            {b.accountLabel}
                          </span>
                          <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {b.fileName}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          周期：{b.dateStart} ~ {b.dateEnd} · 解析 {b.rawCount} 笔（新增{' '}
                          {b.addedCount}，跳过 {b.skippedCount}）
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        {b.latestBalance != null && (
                          <div className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            余额 {fmtMoney(b.latestBalance)}
                          </div>
                        )}
                        {b.balanceChecked && (
                          <Badge tone="success">
                            <CheckCircle2 className="h-3 w-3" />
                            余额核验通过
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              {/* Cross-channel deduplication audit */}
              <Card className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      跨渠道去重审计明细（已排除 {dedupAuditRows.length} 笔 ·{' '}
                      {fmtMoney(scopedStats.duplicateAmount)}）
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      以下为银行卡端通过支付宝或微信扣款的镜像流水，已自动关联并保留商品信息更完整的支付端记录；若某笔误判可点右侧「调整」手动恢复。
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] text-left text-[var(--text-muted)]">
                        <th className="py-2 pr-2 font-medium">银行时间</th>
                        <th className="py-2 px-2 font-medium">被去重银行流水</th>
                        <th className="py-2 px-2 font-medium">对应保留的消费端流水</th>
                        <th className="py-2 px-2 font-medium text-right">金额</th>
                        <th className="py-2 pl-2 font-medium text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {dedupAuditRows.slice(0, 60).map((tx) => {
                        const linked = tx.linkedTxId ? txById.get(tx.linkedTxId) : null;
                        return (
                          <tr key={tx.id} className="hover:bg-[var(--bg-subtle)]/50">
                            <td className="py-2 pr-2 whitespace-nowrap tabular-nums text-[var(--text-muted)]">
                              {tx.occurredAt.slice(0, 16)}
                            </td>
                            <td className="py-2 px-2">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded border px-1.5 py-0.2 text-[10px] ${SOURCE_META[tx.source].badgeCls}`}
                                >
                                  {SOURCE_META[tx.source].short}
                                </span>
                                <span className="font-medium text-[var(--text-primary)]">
                                  {tx.counterparty || tx.rawCategory}
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate max-w-[240px]">
                                {tx.item}
                              </div>
                            </td>
                            <td className="py-2 px-2">
                              {linked ? (
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`rounded border px-1.5 py-0.2 text-[10px] ${SOURCE_META[linked.source].badgeCls}`}
                                    >
                                      {SOURCE_META[linked.source].short}
                                    </span>
                                    <span className="font-medium text-[var(--text-primary)]">
                                      {linked.counterparty || linked.item}
                                    </span>
                                    <Badge tone="neutral">{linked.category}</Badge>
                                  </div>
                                  <div className="text-[11px] text-[var(--text-muted)] truncate max-w-[280px]">
                                    {linked.occurredAt.slice(0, 16)} · {linked.item} ·{' '}
                                    {linked.paymentMethod}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[var(--text-muted)]">{tx.roleReason}</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              {fmtMoney(tx.amount)}
                            </td>
                            <td className="py-2 pl-2 text-right">
                              <button
                                type="button"
                                onClick={() => openEditModal(tx)}
                                className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                              >
                                调整
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {dedupAuditRows.length > 60 && (
                    <div className="pt-2 text-center text-[11px] text-[var(--text-muted)]">
                      仅预览前 60 条，完整 {dedupAuditRows.length} 条可在「流水明细 → 跨端已去重」分页检索
                    </div>
                  )}
                </div>
              </Card>
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 4: LIABILITIES, LOCAL DIAGNOSTICS & ON-DEMAND AI ADVISOR     */}
          {/* ================================================================ */}
          {subTab === 'advisor' && (
            <AccountingAdvisorPanel
              snapshot={snapshot}
              selectedMonth={selectedMonth}
              onBackToOverview={handleBackToOverview}
              onDrilldownMerchant={(merchant) => openMerchantInLedger(merchant)}
              onUpsertAsset={onUpsertAsset}
              onQuickUpdateAssetValue={onQuickUpdateAssetValue}
              onDeleteAsset={onDeleteAsset}
              onMarkContractReceived={onMarkContractReceived}
              onUpsertLiability={onUpsertLiability}
              onRecordLiabilityPayment={onRecordLiabilityPayment}
              onDeleteLiability={onDeleteLiability}
              onGenerateAiAdvice={onGenerateAiAdvice}
              onDeleteAiAdvice={onDeleteAiAdvice}
              onApplyBudget={onUpdateBudget}
            />
          )}
        </>
      )}

      {/* Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => {
          if (!importing) {
            setImportOpen(false);
            setImportErr('');
          }
        }}
        title="导入账单文件（支付宝 / 微信 / 招行 / 农行）"
      >
        <div className="space-y-4">
          <div className="rounded-lg bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)] space-y-1 leading-relaxed">
            <div>• 支持 <strong>支付宝</strong>（加密 ZIP / CSV）、<strong>微信支付</strong>（XLSX / CSV）、<strong>招商银行</strong>（加密 ZIP / PDF）、<strong>农业银行</strong>（AES 加密 ZIP / PDF）。</div>
            <div>• 解压密码仅在本次内存解析中使用，<strong>不会落盘或写入代码</strong>；重复导入同一份账单会自动按唯一交易哈希去重。</div>
          </div>

          {!loadingDownloads && downloadBills.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--text-muted)]">
                最近在 ~/Downloads 发现的账单文件（未加密可直接点导入）
              </div>
              <div className="max-h-32 overflow-y-auto divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)]">
                {downloadBills.slice(0, 6).map((f) => (
                  <div key={f.path} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text-primary)]">{f.name}</div>
                      <div className="text-[10.5px] text-[var(--text-muted)]">{f.hint}</div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={importing}
                      onClick={async () => {
                        setImporting(true);
                        setImportErr('');
                        try {
                          await api.importAccountingLocalFile(f.path);
                          await onRefresh();
                          setImportOpen(false);
                        } catch (err) {
                          setImportErr(
                            err instanceof Error ? err.message : '导入失败（如已加密请在下方选择并输入密码）'
                          );
                        } finally {
                          setImporting(false);
                        }
                      }}
                    >
                      一键导入
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className={LABEL_CLASS}>选择账单文件</label>
            <input
              type="file"
              accept=".zip,.csv,.xlsx,.pdf"
              onChange={(e) => {
                setImportFile(e.target.files?.[0] ?? null);
                setImportErr('');
              }}
              className={`${INPUT_CLASS} py-1.5`}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>来源渠道</label>
              <AppSelect
                ariaLabel="来源渠道"
                size="md"
                fullWidth
                value={importSource}
                onChange={setImportSource}
                options={[
                  { value: 'auto', label: '自动识别（推荐）' },
                  { value: 'alipay', label: '支付宝' },
                  { value: 'wechat', label: '微信支付' },
                  { value: 'cmb', label: '招商银行' },
                  { value: 'abc', label: '农业银行' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>解压 / PDF 密码（如已加密）</label>
              <input
                type="password"
                value={importPassword}
                onChange={(e) => setImportPassword(e.target.value)}
                placeholder="未加密可留空"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {importErr && (
            <div className="rounded-md bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {importErr}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setImportOpen(false)} disabled={importing}>
              取消
            </Button>
            <Button variant="primary" onClick={() => void handleImportSubmit()} disabled={importing || !importFile}>
              {importing ? '正在解密解析...' : '开始导入并自动去重'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Quick Manual Add Modal */}
      <Modal open={manualOpen} onClose={() => setManualOpen(false)} title="手动记一笔">
        <div className="space-y-3.5">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'expense', label: '支出', icon: ArrowUpRight },
                { id: 'income', label: '收入', icon: ArrowDownLeft },
                { id: 'transfer', label: '内部互转', icon: ArrowLeftRight },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMRole(opt.id);
                    setMCategory(
                      opt.id === 'income'
                        ? '工资薪酬'
                        : opt.id === 'transfer'
                          ? '内部互转'
                          : '餐饮美食'
                    );
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                    mRole === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-default)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>金额 (元) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={mAmount}
                onChange={(e) => setMAmount(e.target.value)}
                placeholder="0.00"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>日期 *</label>
              <input
                type="date"
                value={mDate}
                onChange={(e) => setMDate(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>分类</label>
              <AppSelect
                ariaLabel="分类"
                size="md"
                fullWidth
                value={mCategory}
                onChange={setMCategory}
                options={(mRole === 'income'
                  ? INCOME_CATEGORIES
                  : mRole === 'transfer'
                    ? ['内部互转', '理财申赎', '信用还款']
                    : EXPENSE_CATEGORIES
                ).map((c) => ({ value: c, label: c }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>支付账户</label>
              <input
                value={mPaymentMethod}
                onChange={(e) => setMPaymentMethod(e.target.value)}
                placeholder="现金 / 支付宝 / 招行卡"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>交易对方 / 商户</label>
            <input
              value={mCounterparty}
              onChange={(e) => setMCounterparty(e.target.value)}
              placeholder="如：楼下咖啡店、公司发薪"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>商品 / 用途说明</label>
            <input
              value={mItem}
              onChange={(e) => setMItem(e.target.value)}
              placeholder="选填"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className={LABEL_CLASS}>备注</label>
            <input
              value={mNote}
              onChange={(e) => setMNote(e.target.value)}
              placeholder="选填"
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setManualOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleManualSubmit()}
              disabled={savingManual || !mAmount || Number(mAmount) <= 0}
            >
              {savingManual ? '保存中...' : '保存记账'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Transaction Override Modal */}
      <Modal
        open={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        title="调整流水分类与账目角色"
      >
        {editingTx && (
          <div className="space-y-3.5">
            <div className="rounded-lg bg-[var(--bg-subtle)] p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">
                  {editingTx.counterparty || editingTx.item}
                </span>
                <span className="font-bold tabular-nums text-[var(--text-primary)]">
                  {fmtMoney(editingTx.amount)}
                </span>
              </div>
              <div className="text-[var(--text-muted)]">
                {editingTx.occurredAt} · {editingTx.accountLabel} · {editingTx.paymentMethod}
              </div>
              <div className="text-[var(--text-secondary)]">{editingTx.item}</div>
              <div className="text-[11px] text-amber-600 dark:text-amber-400">
                当前判定依据：{editingTx.roleReason}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>账目角色</label>
                <AppSelect
                  ariaLabel="账目角色"
                  size="md"
                  fullWidth
                  value={editRole}
                  onChange={(v) => setEditRole(v as AccountingRole)}
                  options={[
                    { value: 'expense', label: '真实支出（计入支出）' },
                    { value: 'income', label: '真实收入（计入收入）' },
                    { value: 'refund', label: '退款冲销（冲减支出）' },
                    { value: 'transfer', label: '内部流转（不计收支）' },
                    { value: 'duplicate_channel', label: '跨端重复（不计收支）' },
                    { value: 'ignored', label: '忽略（不计收支）' },
                  ]}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>分类</label>
                <AppSelect
                  ariaLabel="分类"
                  size="md"
                  fullWidth
                  value={editCategory}
                  onChange={setEditCategory}
                  options={Array.from(
                    new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, ...NON_PL_CATEGORIES])
                  ).map((c) => ({ value: c, label: c }))}
                />
              </div>
            </div>

            <div>
              <label className={LABEL_CLASS}>备注</label>
              <input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="补充说明（后续重新导入账单也会保留）"
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              {editingTx.source === 'manual' ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={async () => {
                    await onDeleteTransaction(editingTx.id);
                    setEditingTx(null);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除手动记录
                </Button>
              ) : (
                <span className="text-[11px] text-[var(--text-muted)]">
                  手动调整后即使重新导入账单也不会被覆盖
                </span>
              )}
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setEditingTx(null)}>
                  取消
                </Button>
                <Button variant="primary" onClick={() => void handleSaveEdit()} disabled={savingEdit}>
                  {savingEdit ? '保存中...' : '保存调整'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Monthly Budget Modal */}
      <Modal open={budgetOpen} onClose={() => setBudgetOpen(false)} title="设置月度消费预算">
        <div className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS}>每月预算上限（元）</label>
            <input
              type="number"
              min="0"
              step="100"
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setBudgetOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                await onUpdateBudget(Number(budgetDraft || 0));
                setBudgetOpen(false);
              }}
            >
              保存预算
            </Button>
          </div>
        </div>
      </Modal>

      {/* Receipt / Screenshot Vision OCR Modal */}
      <Modal
        open={ocrOpen}
        onClose={() => {
          if (!ocrLoading && !savingOcr) setOcrOpen(false);
        }}
        title="截图 / 小票识图记账（本机离线识别）"
        widthClass="max-w-lg"
      >
        <div className="space-y-4">
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f && f.type.startsWith('image/')) {
                void runOcrOnImageFile(f);
              }
            }}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--border-default)] hover:border-[var(--accent-border)] bg-[var(--bg-canvas)]/50 px-4 py-5 text-center text-xs cursor-pointer transition-colors"
          >
            <Camera className="h-5 w-5 text-[var(--accent)]" />
            <span className="font-medium text-[var(--text-primary)]">
              {ocrLoading ? '正在离线识图解析...' : '按 ⌘V 直接粘贴截图，或点击 / 拖入消费图片'}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              支持微信/支付宝/银行卡付款截图与小票照片，全程本机识别、不传云端
            </span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={ocrLoading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void runOcrOnImageFile(f);
              }}
            />
          </label>

          {ocrErr && (
            <div className="rounded-md bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {ocrErr}
            </div>
          )}

          {ocrPreviewUrl && (
            <div className="flex items-start gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5">
              <img
                src={ocrPreviewUrl}
                alt="账单截图预览"
                className="h-20 w-20 shrink-0 rounded object-cover border border-[var(--border-default)]"
              />
              <div className="min-w-0 flex-1 text-[11px] text-[var(--text-secondary)]">
                <div className="font-semibold text-[var(--text-primary)] mb-1">识图原文提取</div>
                <div className="max-h-16 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[10.5px] text-[var(--text-muted)]">
                  {ocrRawText || '未识别到清晰文字，请手动核对下方字段'}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>金额（元）*</label>
              <input
                type="number"
                step="0.01"
                value={ocrAmount}
                onChange={(e) => setOcrAmount(e.target.value)}
                placeholder="0.00"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>收支类型</label>
              <AppSelect
                ariaLabel="收支类型"
                size="md"
                fullWidth
                value={ocrRole}
                onChange={(v) => setOcrRole(v as 'expense' | 'income' | 'transfer')}
                options={[
                  { value: 'expense', label: '支出' },
                  { value: 'income', label: '收入' },
                  { value: 'transfer', label: '内部互转' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>消费日期</label>
              <input
                type="date"
                value={ocrDate}
                onChange={(e) => setOcrDate(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>分类</label>
              <AppSelect
                ariaLabel="账单分类"
                size="md"
                fullWidth
                value={ocrCategory}
                onChange={setOcrCategory}
                options={(ocrRole === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => ({
                  value: c,
                  label: c,
                }))}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>商户 / 收款方</label>
              <input
                value={ocrCounterparty}
                onChange={(e) => setOcrCounterparty(e.target.value)}
                className={INPUT_CLASS}
                placeholder="识别后可手动修改"
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>支付方式</label>
              <input
                value={ocrPayment}
                onChange={(e) => setOcrPayment(e.target.value)}
                className={INPUT_CLASS}
                placeholder="微信支付 / 支付宝 / 银行卡"
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>商品 / 消费说明</label>
            <input
              value={ocrItem}
              onChange={(e) => setOcrItem(e.target.value)}
              className={INPUT_CLASS}
              placeholder="例如：午餐 / 打车 / 咖啡"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setOcrOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={savingOcr || !ocrAmount || Number(ocrAmount) <= 0}
              onClick={async () => {
                const amt = Number(ocrAmount);
                if (!amt || amt <= 0) return;
                setSavingOcr(true);
                try {
                  await onAddManual({
                    date: ocrDate,
                    role: ocrRole,
                    amount: amt,
                    category: ocrCategory,
                    counterparty: ocrCounterparty.trim() || '截图消费',
                    item: ocrItem.trim() || ocrCategory,
                    paymentMethod: ocrPayment.trim() || '截图识图',
                    note: '来自截图识图记账',
                  });
                  setOcrOpen(false);
                } finally {
                  setSavingOcr(false);
                }
              }}
            >
              <Check className="h-3.5 w-3.5" />
              {savingOcr ? '保存中...' : '确认记一笔'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
