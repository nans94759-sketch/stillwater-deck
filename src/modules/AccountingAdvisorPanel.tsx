import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Edit3,
  ExternalLink,
  FileText,
  Info,
  Landmark,
  LineChart,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  AccountingAiAdviceReport,
  AccountingAsset,
  AccountingAssetKind,
  AccountingLiability,
  AccountingLiabilityKind,
  AccountingSnapshot,
  DeepSeekModelId,
} from '../../shared/types';
import {
  AppSelect,
  AppTabs,
  Badge,
  Button,
  Card,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  ProgressBar,
} from '../components/ui';

function fmtMoney(n: number): string {
  const abs = Math.abs(n);
  return `${n < 0 ? '-' : ''}¥${abs.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 10000) return `${n < 0 ? '-' : ''}¥${(abs / 10000).toFixed(2)}万`;
  return fmtMoney(n);
}

const KIND_LABELS: Record<AccountingLiabilityKind, string> = {
  installment_loan: '分期贷款',
  credit_card: '信用卡账单',
  credit_line: '信用额度/花呗',
  other: '其他负债',
};

const ASSET_KIND_LABELS: Record<AccountingAssetKind, string> = {
  fund: '基金组合',
  cash_wealth: '活期理财',
  stock: '股票/证券',
  deposit: '定期存款',
  other: '其他金融资产',
};

const QUICK_FOCUS_CHIPS = [
  '评估 e招贷（3.41%）要不要提前还，还是留现金/买基金？',
  '帮我把日常消费压到 ¥6,000/月以内，给出具体削减清单',
  '结合公寓租金与年内基金浮亏，给出未来 6 个月资金配置计划',
];

interface AccountingAdvisorPanelProps {
  snapshot: AccountingSnapshot;
  selectedMonth: string;
  onBackToOverview?: () => void;
  onDrilldownMerchant: (merchant: string) => void;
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
  onApplyBudget: (monthlyBudget: number) => Promise<void>;
}

export function AccountingAdvisorPanel({
  snapshot,
  selectedMonth,
  onBackToOverview,
  onDrilldownMerchant,
  onUpsertAsset,
  onQuickUpdateAssetValue,
  onDeleteAsset,
  onMarkContractReceived,
  onUpsertLiability,
  onRecordLiabilityPayment,
  onDeleteLiability,
  onGenerateAiAdvice,
  onDeleteAiAdvice,
  onApplyBudget,
}: AccountingAdvisorPanelProps) {
  const { diagnostics, assets, incomeContracts, liabilities, aiAdviceHistory } = snapshot;
  const avl = diagnostics.assetsVsLiabilities;
  const base = diagnostics.baselineMetrics;

  // Floating asset modals (quick daily valuation update + full add/edit)
  const [quickValAsset, setQuickValAsset] = useState<AccountingAsset | null>(null);
  const [qvBalance, setQvBalance] = useState('');
  const [qvYtdProfit, setQvYtdProfit] = useState('');
  const [qvYtdPct, setQvYtdPct] = useState('');
  const [qvDate, setQvDate] = useState(new Date().toISOString().slice(0, 10));
  const [savingQv, setSavingQv] = useState(false);

  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState<string | undefined>(undefined);
  const [aName, setAName] = useState('');
  const [aPlatform, setAPlatform] = useState('蚂蚁财富');
  const [aKind, setAKind] = useState<AccountingAssetKind>('fund');
  const [aBalance, setABalance] = useState('');
  const [aYtdProfit, setAYtdProfit] = useState('');
  const [aYtdPct, setAYtdPct] = useState('');
  const [aRisk, setARisk] = useState<'low' | 'medium' | 'high'>('high');
  const [aNote, setANote] = useState('');
  const [savingAsset, setSavingAsset] = useState(false);
  const [receivingKey, setReceivingKey] = useState<string | null>(null);

  // Liability modal state
  const [liabModalOpen, setLiabModalOpen] = useState(false);
  const [editingLiabId, setEditingLiabId] = useState<string | undefined>(undefined);
  const [lName, setLName] = useState('');
  const [lInst, setLInst] = useState('');
  const [lTail, setLTail] = useState('');
  const [lKind, setLKind] = useState<AccountingLiabilityKind>('installment_loan');
  const [lPrincipal, setLPrincipal] = useState('');
  const [lRemaining, setLRemaining] = useState('');
  const [lLimit, setLLimit] = useState('');
  const [lApr, setLApr] = useState('');
  const [lTotalPeriods, setLTotalPeriods] = useState('12');
  const [lPaidPeriods, setLPaidPeriods] = useState('0');
  const [lMonthlyPay, setLMonthlyPay] = useState('');
  const [lTotalInterest, setLTotalInterest] = useState('');
  const [lRemInterest, setLRemInterest] = useState('');
  const [lStmtDay, setLStmtDay] = useState('21');
  const [lDueDay, setLDueDay] = useState('9');
  const [lStartDate, setLStartDate] = useState('');
  const [lNextDue, setLNextDue] = useState('');
  const [lStatus, setLStatus] = useState<'active' | 'paid_off'>('active');
  const [lNote, setLNote] = useState('');
  const [savingLiab, setSavingLiab] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);

  // AI advice controls (strictly user-click triggered)
  const [aiScope, setAiScope] = useState<string>(selectedMonth || 'all');
  useEffect(() => {
    setAiScope(selectedMonth || 'all');
  }, [selectedMonth]);
  const [aiModel, setAiModel] = useState<DeepSeekModelId>('deepseek-chat');
  const [focusPrompt, setFocusPrompt] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState('');
  const [activeReportId, setActiveReportId] = useState<string>(
    aiAdviceHistory[0]?.id || ''
  );

  const activeReport =
    aiAdviceHistory.find((r) => r.id === activeReportId) || aiAdviceHistory[0] || null;

  function openNewLiability() {
    setEditingLiabId(undefined);
    setLName('');
    setLInst('');
    setLTail('');
    setLKind('installment_loan');
    setLPrincipal('');
    setLRemaining('');
    setLLimit('');
    setLApr('');
    setLTotalPeriods('12');
    setLPaidPeriods('0');
    setLMonthlyPay('');
    setLTotalInterest('');
    setLRemInterest('');
    setLStmtDay('21');
    setLDueDay('9');
    setLStartDate(new Date().toISOString().slice(0, 10));
    setLNextDue('');
    setLStatus('active');
    setLNote('');
    setLiabModalOpen(true);
  }

  function openEditLiability(l: AccountingLiability) {
    setEditingLiabId(l.id);
    setLName(l.name);
    setLInst(l.institution);
    setLTail(l.accountTail || '');
    setLKind(l.kind);
    setLPrincipal(String(l.principal));
    setLRemaining(String(l.remainingPrincipal));
    setLLimit(l.creditLimit != null ? String(l.creditLimit) : '');
    setLApr(l.aprPct != null ? String(l.aprPct) : '');
    setLTotalPeriods(l.totalPeriods != null ? String(l.totalPeriods) : '');
    setLPaidPeriods(l.paidPeriods != null ? String(l.paidPeriods) : '0');
    setLMonthlyPay(l.monthlyPayment != null ? String(l.monthlyPayment) : '');
    setLTotalInterest(l.totalInterest != null ? String(l.totalInterest) : '');
    setLRemInterest(l.remainingInterest != null ? String(l.remainingInterest) : '');
    setLStmtDay(l.statementDay != null ? String(l.statementDay) : '');
    setLDueDay(l.dueDay != null ? String(l.dueDay) : '');
    setLStartDate(l.startDate || '');
    setLNextDue(l.nextDueDate || '');
    setLStatus(l.status);
    setLNote(l.note || '');
    setLiabModalOpen(true);
  }

  async function handleSaveLiability(e: React.FormEvent) {
    e.preventDefault();
    if (!lName.trim() || !lInst.trim()) return;
    setSavingLiab(true);
    try {
      const optNum = (s: string) => {
        const v = Number(s);
        return s.trim() !== '' && Number.isFinite(v) ? v : undefined;
      };
      const rem = Number(lRemaining || lPrincipal || 0);
      const prin = Number(lPrincipal || lRemaining || 0);
      await onUpsertLiability({
        id: editingLiabId,
        name: lName.trim(),
        institution: lInst.trim(),
        accountTail: lTail.trim() || undefined,
        kind: lKind,
        principal: prin,
        remainingPrincipal: rem,
        creditLimit: optNum(lLimit),
        aprPct: optNum(lApr),
        totalPeriods: optNum(lTotalPeriods),
        paidPeriods: optNum(lPaidPeriods),
        monthlyPayment: optNum(lMonthlyPay),
        totalInterest: optNum(lTotalInterest),
        remainingInterest: optNum(lRemInterest),
        statementDay: optNum(lStmtDay),
        dueDay: optNum(lDueDay),
        startDate: lStartDate.trim() || undefined,
        nextDueDate: lNextDue.trim() || undefined,
        status: lStatus,
        note: lNote.trim() || undefined,
      });
      setLiabModalOpen(false);
    } finally {
      setSavingLiab(false);
    }
  }

  async function handlePayInstallment(l: AccountingLiability) {
    setPayingId(l.id);
    try {
      await onRecordLiabilityPayment(l.id, {
        paidDate: new Date().toISOString().slice(0, 10),
        recordInterestExpense: l.kind === 'installment_loan',
      });
    } finally {
      setPayingId(null);
    }
  }

  async function handleRunAiAdvice() {
    setAiError('');
    setGeneratingAi(true);
    try {
      const report = await onGenerateAiAdvice({
        scopeMonth: aiScope,
        focusPrompt: focusPrompt.trim() || undefined,
        model: aiModel,
      });
      setActiveReportId(report.id);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '生成 AI 财务建议失败');
    } finally {
      setGeneratingAi(false);
    }
  }

  function openQuickValuation(a: AccountingAsset) {
    setQuickValAsset(a);
    setQvBalance(String(a.balance));
    setQvYtdProfit(a.ytdProfit != null ? String(a.ytdProfit) : '');
    setQvYtdPct(a.ytdReturnPct != null ? String(a.ytdReturnPct) : '');
    setQvDate(new Date().toISOString().slice(0, 10));
  }

  async function handleSaveQuickValuation(e: React.FormEvent) {
    e.preventDefault();
    if (!quickValAsset) return;
    setSavingQv(true);
    try {
      const optNum = (s: string) => {
        const v = Number(s);
        return s.trim() !== '' && Number.isFinite(v) ? v : undefined;
      };
      await onQuickUpdateAssetValue(quickValAsset.id, {
        balance: Number(qvBalance || 0),
        ytdProfit: optNum(qvYtdProfit),
        ytdReturnPct: optNum(qvYtdPct),
        asOfDate: qvDate,
      });
      setQuickValAsset(null);
    } finally {
      setSavingQv(false);
    }
  }

  function openNewAsset() {
    setEditingAssetId(undefined);
    setAName('');
    setAPlatform('蚂蚁财富');
    setAKind('fund');
    setABalance('');
    setAYtdProfit('');
    setAYtdPct('');
    setARisk('high');
    setANote('');
    setAssetModalOpen(true);
  }

  async function handleSaveAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!aName.trim() || !aPlatform.trim()) return;
    setSavingAsset(true);
    try {
      const optNum = (s: string) => {
        const v = Number(s);
        return s.trim() !== '' && Number.isFinite(v) ? v : undefined;
      };
      await onUpsertAsset({
        id: editingAssetId,
        name: aName.trim(),
        platform: aPlatform.trim(),
        kind: aKind,
        balance: Number(aBalance || 0),
        ytdProfit: optNum(aYtdProfit),
        ytdReturnPct: optNum(aYtdPct),
        riskLevel: aRisk,
        note: aNote.trim() || undefined,
        asOfDate: new Date().toISOString().slice(0, 10),
      });
      setAssetModalOpen(false);
    } finally {
      setSavingAsset(false);
    }
  }

  async function handleMarkInstallmentReceived(contractId: string, period: number) {
    const key = `${contractId}-${period}`;
    setReceivingKey(key);
    try {
      await onMarkContractReceived(contractId, period, {
        receivedDate: new Date().toISOString().slice(0, 10),
        recordIncomeTx: false,
      });
    } finally {
      setReceivingKey(null);
    }
  }

  const scoreColor =
    diagnostics.healthScore >= 75
      ? 'text-emerald-600 dark:text-emerald-400'
      : diagnostics.healthScore >= 55
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  const scoreTone: 'success' | 'warning' | 'danger' =
    diagnostics.healthScore >= 75
      ? 'success'
      : diagnostics.healthScore >= 55
        ? 'warning'
        : 'danger';

  return (
    <div className="space-y-4">
      {(onBackToOverview || selectedMonth !== 'all') && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {onBackToOverview && (
              <Button size="sm" variant="secondary" onClick={onBackToOverview}>
                <ArrowLeft className="h-3.5 w-3.5" />
                返回收支总览
              </Button>
            )}
            <span className="text-[var(--text-muted)]">
              理财市值、托管合同与负债为当前实时存量，不随上方月份变化；
              {selectedMonth !== 'all'
                ? `下方 DeepSeek AI 分析范围已自动同步为 ${selectedMonth}。`
                : '可随时在下方按全周期或单月触发 AI 诊断。'}
            </span>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECTION 0A: FLOATING INVESTMENT ASSETS (每日市值快照)              */}
      {/* ================================================================= */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <LineChart className="h-4 w-4 text-sky-500" />
              浮动理财资产（市值快照）
              <Badge tone="neutral">不混入收支流水</Badge>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              基金/理财每日净值波动属于存量资产变动，定期点「更新今日市值」即可同步全口径净资产，不扭曲月度收支。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-xs tabular-nums">
              <span>
                理财总市值 <strong className="text-[var(--text-primary)]">{fmtMoney(avl.investmentAssetsTotal)}</strong>
              </span>
              {avl.investmentYtdProfit !== 0 && (
                <span>
                  本年浮盈亏{' '}
                  <strong
                    className={
                      avl.investmentYtdProfit >= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }
                  >
                    {avl.investmentYtdProfit >= 0 ? '+' : ''}
                    {fmtMoney(avl.investmentYtdProfit)}
                  </strong>
                </span>
              )}
              <span>
                净金融资产{' '}
                <strong
                  className={
                    avl.netFinancialWorth >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  {avl.netFinancialWorth >= 0 ? '+' : ''}
                  {fmtMoney(avl.netFinancialWorth)}
                </strong>
              </span>
            </div>
            <Button size="sm" variant="secondary" onClick={openNewAsset}>
              <Plus className="h-3.5 w-3.5" />
              新增理财账户
            </Button>
          </div>
        </div>

        {assets.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-default)] p-5 text-center text-xs text-[var(--text-muted)]">
            暂无理财资产记录，可点击右上角新增基金、余额宝、股票或定期存款。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {assets.map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {a.platform} · {a.name}
                        </span>
                        <Badge tone={a.riskLevel === 'high' ? 'warning' : 'success'}>
                          {ASSET_KIND_LABELS[a.kind]}
                        </Badge>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                        最新估值日期：{a.updatedAt.slice(0, 10)}
                        {a.history.length > 1 ? ` · 已记录 ${a.history.length} 次快照` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-base font-bold text-[var(--text-primary)]">
                        {fmtMoney(a.balance)}
                      </div>
                      {a.dailyChange != null && (
                        <div
                          className={`text-[11px] font-medium ${
                            a.dailyChange >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          昨日 {a.dailyChange >= 0 ? '+' : ''}
                          {fmtMoney(a.dailyChange)}
                        </div>
                      )}
                    </div>
                  </div>

                  {a.ytdProfit != null && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                      <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--text-secondary)]">
                        本年收益：
                        <strong
                          className={
                            a.ytdProfit >= 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {a.ytdProfit >= 0 ? '+' : ''}
                          {fmtMoney(a.ytdProfit)}
                        </strong>
                        {a.ytdReturnPct != null ? ` (${a.ytdReturnPct > 0 ? '+' : ''}${a.ytdReturnPct}%)` : ''}
                      </span>
                    </div>
                  )}

                  {a.note && (
                    <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {a.note}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[var(--border-default)]">
                  <Button size="sm" variant="secondary" onClick={() => openQuickValuation(a)}>
                    <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)]" />
                    更新今日市值
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void onDeleteAsset(a.id)}
                    title="删除该资产"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* ================================================================= */}
      {/* SECTION 0B: RENTAL / RECURRING INCOME CONTRACTS (公寓托管合同)     */}
      {/* ================================================================= */}
      {incomeContracts.length > 0 && (
        <Card className="p-4 space-y-3">
          {incomeContracts.map((c) => {
            const nextInst = c.schedule.find((s) => s.status !== 'received');
            const receivedPeriods = c.schedule.filter((s) => s.status === 'received').length;
            const progressPct =
              c.totalContractAmount > 0
                ? Math.min(100, (c.receivedAmount / c.totalContractAmount) * 100)
                : 0;
            return (
              <div key={c.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5 flex-wrap">
                      <Building2 className="h-4 w-4 text-emerald-600" />
                      {c.title}
                      {c.contractNo && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
                          {c.contractNo}
                        </span>
                      )}
                      <Badge tone="success">履行中</Badge>
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {c.propertyLabel} · 托管方：{c.counterparty} · 租期 {c.startDate} ~ {c.endDate}（{c.paymentCycle}，免租期 {c.freeRentMonths} 个月）
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {nextInst && (
                      <Badge tone="accent">
                        <CalendarClock className="h-3 w-3" />
                        下期 {nextInst.dueDate} 到账 +{fmtMoney(nextInst.netAmount)}
                      </Badge>
                    )}
                    {c.pdfFileName && (
                      <a
                        href={`/api/accounting/contracts/pdf/${encodeURIComponent(c.pdfFileName)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                      >
                        <FileText className="h-3.5 w-3.5 text-rose-500" />
                        查看原版签章 PDF
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    )}
                  </div>
                </div>

                {/* 4 Contract Summary Tiles */}
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 tabular-nums">
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">合同总应收（扣免租后）</div>
                    <div className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                      {fmtMoney(c.totalContractAmount)}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      月租 {fmtMoney(c.monthlyRent)} × 20 期实收
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">已到账金额</div>
                    <div className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
                      {fmtMoney(c.receivedAmount)}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      已完成 {receivedPeriods} / {c.schedule.length} 次收款
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">未来剩余应收</div>
                    <div className="mt-0.5 text-base font-bold text-[var(--accent)]">
                      {fmtMoney(c.remainingAmount)}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      剩余 {c.schedule.length - receivedPeriods} 次 · 入 {c.receivingAccount || '银行卡'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">折合实际月均毛租</div>
                    <div className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                      {fmtMoney(c.avgMonthlyNet)}/月
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      年均 {fmtMoney(c.avgMonthlyNet * 12)}（未扣物业费）
                    </div>
                  </div>
                </div>

                <ProgressBar value={progressPct} tone="success" />

                {c.annualCostNote && (
                  <div className="rounded-lg bg-amber-500/8 border border-amber-500/20 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                    {c.annualCostNote}
                  </div>
                )}

                {/* Schedule Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] text-left text-[var(--text-muted)]">
                        <th className="py-1.5 pr-2 font-medium">期次</th>
                        <th className="py-1.5 px-2 font-medium">约定收款日</th>
                        <th className="py-1.5 px-2 font-medium">对应租期</th>
                        <th className="py-1.5 px-2 font-medium text-right">季度租金</th>
                        <th className="py-1.5 px-2 font-medium text-right">免租扣除</th>
                        <th className="py-1.5 px-2 font-medium text-right">实收金额</th>
                        <th className="py-1.5 pl-2 font-medium text-right">状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {c.schedule.map((inst) => (
                        <tr key={inst.period} className="hover:bg-[var(--bg-subtle)]/50">
                          <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                            第 {inst.period} 次
                          </td>
                          <td className="py-1.5 px-2 text-[var(--text-secondary)]">
                            {inst.dueDate}
                            {inst.receivedDate && inst.receivedDate !== inst.dueDate && (
                              <span className="ml-1 text-[10px] text-emerald-600">
                                (实到 {inst.receivedDate})
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-[var(--text-muted)]">
                            {inst.coverageStart} ~ {inst.coverageEnd}
                          </td>
                          <td className="py-1.5 px-2 text-right text-[var(--text-muted)]">
                            {fmtMoney(inst.grossRent)}
                          </td>
                          <td className="py-1.5 px-2 text-right text-amber-600 dark:text-amber-400">
                            {inst.freeRentDeduction > 0 ? `-${fmtMoney(inst.freeRentDeduction)}` : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            +{fmtMoney(inst.netAmount)}
                          </td>
                          <td className="py-1.5 pl-2 text-right">
                            {inst.status === 'received' ? (
                              <Badge tone="success">已到账</Badge>
                            ) : (
                              <button
                                type="button"
                                disabled={receivingKey === `${c.id}-${inst.period}`}
                                onClick={() => void handleMarkInstallmentReceived(c.id, inst.period)}
                                className="rounded border border-[var(--border-default)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                              >
                                {receivingKey === `${c.id}-${inst.period}` ? '处理中...' : '待收 · 标已到'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {/* ================================================================= */}
      {/* SECTION 1: LIABILITIES & LOANS LEDGER                              */}
      {/* ================================================================= */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <CreditCard className="h-4 w-4 text-rose-500" />
              负债与贷款台账
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              贷款放款与信用卡还款均自动记作流转不重复算收支；真实待还本金、月供与利息在此统一核算。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-xs tabular-nums">
              <span>
                总负债 <strong className="text-rose-600 dark:text-rose-400">{fmtMoney(avl.totalLiabilities)}</strong>
              </span>
              {avl.monthlyDebtService > 0 && (
                <span>
                  固定月供 <strong className="text-[var(--text-primary)]">{fmtMoney(avl.monthlyDebtService)}/月</strong>
                </span>
              )}
              {avl.annualLoanInterestRemaining > 0 && (
                <span>
                  待付利息 <strong className="text-amber-600 dark:text-amber-400">{fmtMoney(avl.annualLoanInterestRemaining)}</strong>
                </span>
              )}
            </div>
            <Button size="sm" variant="secondary" onClick={openNewLiability}>
              <Plus className="h-3.5 w-3.5" />
              新增负债/贷款
            </Button>
          </div>
        </div>

        {liabilities.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-default)] p-6 text-center text-xs text-[var(--text-muted)]">
            暂未登记贷款或信用卡待还账单。如有消费贷、房贷或信用卡未出账单，可点击右上角新增。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {liabilities.map((l) => {
              const isLoan = l.kind === 'installment_loan';
              const paidRatio =
                isLoan && l.totalPeriods
                  ? Math.min(100, ((l.paidPeriods ?? 0) / l.totalPeriods) * 100)
                  : l.creditLimit && l.creditLimit > 0
                    ? Math.min(100, (l.remainingPrincipal / l.creditLimit) * 100)
                    : 0;
              const periodsLeft =
                isLoan && l.totalPeriods ? Math.max(0, l.totalPeriods - (l.paidPeriods ?? 0)) : null;

              return (
                <div
                  key={l.id}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {l.institution} · {l.name}
                          </span>
                          {l.accountTail && (
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              尾号{l.accountTail}
                            </span>
                          )}
                          <Badge tone={l.status === 'paid_off' ? 'success' : isLoan ? 'danger' : 'warning'}>
                            {l.status === 'paid_off' ? '已结清' : KIND_LABELS[l.kind]}
                          </Badge>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-base font-bold text-rose-600 dark:text-rose-400">
                          {fmtMoney(l.remainingPrincipal)}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {isLoan
                            ? `原本金 ${fmtMoney(l.principal)}`
                            : l.creditLimit
                              ? `授信额度 ${fmtCompact(l.creditLimit)}`
                              : '当前待还'}
                        </div>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="mt-2.5 space-y-1">
                      <ProgressBar
                        value={paidRatio}
                        tone={isLoan ? 'accent' : paidRatio > 60 ? 'warning' : 'success'}
                      />
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                        {isLoan && l.totalPeriods ? (
                          <>
                            <span>
                              已还 {l.paidPeriods ?? 0} / {l.totalPeriods} 期（剩 {periodsLeft} 期）
                            </span>
                            <span>
                              月供 {fmtMoney(l.monthlyPayment ?? 0)}
                              {l.aprPct ? ` · APR ${l.aprPct}%` : ''}
                            </span>
                          </>
                        ) : (
                          <>
                            <span>
                              额度使用率 {paidRatio.toFixed(1)}%
                              {l.creditLimit
                                ? ` · 可用 ${fmtMoney(Math.max(0, l.creditLimit - l.remainingPrincipal))}`
                                : ''}
                            </span>
                            <span>
                              {l.statementDay ? `账单日 ${l.statementDay}日` : ''}
                              {l.dueDay ? ` · 还款日 ${l.dueDay}日` : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Metadata chips */}
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {l.nextDueDate && l.status === 'active' && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-2 py-0.5">
                          <CalendarClock className="h-3 w-3 text-[var(--accent)]" />
                          下期还款：{l.nextDueDate}
                        </span>
                      )}
                      {isLoan && l.remainingInterest != null && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-2 py-0.5">
                          剩余利息：{fmtMoney(l.remainingInterest)}
                          {l.totalInterest != null ? ` / 总息 ${fmtMoney(l.totalInterest)}` : ''}
                        </span>
                      )}
                    </div>

                    {l.note && (
                      <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {l.note}
                      </p>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[var(--border-default)]">
                    {l.status === 'active' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={payingId === l.id}
                        onClick={() => void handlePayInstallment(l)}
                        title={
                          isLoan
                            ? '推进已还期数、扣减剩余本金，并自动记录当期贷款利息支出'
                            : '将当前未出账单清零并推进至下个还款日'
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        {payingId === l.id
                          ? '处理中...'
                          : isLoan
                            ? '记下期已还（自动拆息）'
                            : '标记已还清'}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openEditLiability(l)}>
                      <Edit3 className="h-3.5 w-3.5" />
                      编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void onDeleteLiability(l.id)}
                      title="删除此负债"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ================================================================= */}
      {/* SECTION 2: LOCAL DETERMINISTIC FINANCIAL DIAGNOSTICS (¥0)         */}
      {/* ================================================================= */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-500" />
              本地智能财务体检
              <Badge tone="success">¥0 免费 · 实时计算</Badge>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              基于本机 {snapshot.summary.totalRows.toLocaleString()} 笔已去重流水与负债台账直接计算，不消耗任何 API 额度。
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-3 py-1.5">
            <span className="text-xs text-[var(--text-muted)]">现金流健康分</span>
            <span className={`text-lg font-bold tabular-nums ${scoreColor}`}>
              {diagnostics.healthScore}
            </span>
            <Badge tone={scoreTone}>{diagnostics.healthLabel}</Badge>
          </div>
        </div>

        {/* 4 Diagnostic KPI tiles */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 tabular-nums">
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">全口径净金融资产（不含房产）</div>
            <div
              className={`mt-1 text-base font-bold ${
                avl.netFinancialWorth >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {avl.netFinancialWorth >= 0 ? '+' : ''}
              {fmtMoney(avl.netFinancialWorth)}
            </div>
            <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
              卡 {fmtCompact(avl.savingsBalance)} + 理财 {fmtCompact(avl.investmentAssetsTotal)} − 负债 {fmtCompact(avl.totalLiabilities)}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">刚性月支出（月供+住房）</div>
            <div className="mt-1 text-base font-bold text-[var(--text-primary)]">
              {fmtMoney(base.fixedMonthlyCommitments)}/月
            </div>
            <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
              {base.salaryCoverageRatio != null
                ? `占稳健月入(${fmtCompact(avl.monthlySteadyInflow || avl.monthlyBaseSalaryAvg)}) ${base.salaryCoverageRatio.toFixed(0)}%`
                : '按住房与月供测算'}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">日常消费基线（不含≥2千大件）</div>
            <div className="mt-1 text-base font-bold text-[var(--text-primary)]">
              {fmtMoney(base.regularMonthlyExpense)}/月
            </div>
            <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
              另 {base.bigTicketCount} 笔大件合计 {fmtCompact(base.bigTicketTotal)}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">近 3 个完整月趋势</div>
            <div
              className={`mt-1 text-base font-bold ${
                base.spendingTrendPct == null
                  ? 'text-[var(--text-primary)]'
                  : base.spendingTrendPct > 10
                    ? 'text-rose-600 dark:text-rose-400'
                    : base.spendingTrendPct < -5
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--text-primary)]'
              }`}
            >
              {base.spendingTrendPct == null
                ? fmtCompact(base.recent3mAvgExpense)
                : `${base.spendingTrendPct > 0 ? '+' : ''}${base.spendingTrendPct.toFixed(1)}%`}
            </div>
            <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
              近3月均 {fmtCompact(base.recent3mAvgExpense)} vs 前3月 {fmtCompact(base.prior3mAvgExpense)}
            </div>
          </div>
        </div>

        {/* Alerts */}
        <div className="space-y-2">
          {diagnostics.alerts.map((a) => {
            const borderCls =
              a.severity === 'critical'
                ? 'border-l-rose-500 bg-rose-500/5'
                : a.severity === 'warning'
                  ? 'border-l-amber-500 bg-amber-500/5'
                  : a.severity === 'positive'
                    ? 'border-l-emerald-500 bg-emerald-500/5'
                    : 'border-l-sky-500 bg-sky-500/5';
            const icon =
              a.severity === 'critical' ? (
                <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
              ) : a.severity === 'warning' ? (
                <TrendingUp className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              ) : a.severity === 'positive' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
              );

            return (
              <div
                key={a.id}
                className={`rounded-lg border border-[var(--border-default)] border-l-4 p-3 ${borderCls}`}
              >
                <div className="flex items-start gap-2.5">
                  {icon}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {a.title}
                      </span>
                      {a.metric && (
                        <span className="rounded bg-[var(--bg-surface)] border border-[var(--border-default)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                          {a.metric}
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{a.detail}</p>
                    {a.actionHint && (
                      <p className="text-[11px] font-medium text-[var(--accent)]">
                        建议动作：{a.actionHint}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Recurring Drains */}
        {diagnostics.recurringDrains.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-default)]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                高频复购 / 持续支出商户（出现 ≥ 3 个月，点击可查流水）
              </h3>
              <span className="text-[11px] text-[var(--text-muted)]">折合全周期月均</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {diagnostics.recurringDrains.slice(0, 9).map((d) => (
                <button
                  key={d.merchant}
                  type="button"
                  onClick={() => onDrilldownMerchant(d.merchant)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 text-left hover:border-[var(--accent)] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {d.merchant}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                      {d.category} · {d.months}个月 · {d.count}笔
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {fmtMoney(d.totalAmount)}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      ~{fmtMoney(d.monthlyAvg)}/月
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* ================================================================= */}
      {/* SECTION 3: ON-DEMAND DEEPSEEK AI FINANCIAL ADVISOR                */}
      {/* ================================================================= */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              DeepSeek AI 深度财务顾问
              <Badge tone="accent">按需点击触发</Badge>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              仅在你点击下方按钮时调用 DeepSeek；仅发送脱敏汇总数据（不含真实姓名、完整卡号及个人转账对象），单次预估约 ¥0.01–¥0.03。
            </p>
          </div>
        </div>

        {/* Trigger Form */}
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              ariaLabel="AI 诊断周期"
              size="sm"
              value={aiScope}
              onChange={setAiScope}
              className="shrink-0 min-w-[168px]"
              triggerClassName="bg-[var(--bg-surface)]"
              options={[
                {
                  value: 'all',
                  label: `全周期 (${snapshot.dateRange.start.slice(2, 7)} ~ ${snapshot.dateRange.end.slice(2, 7)})`,
                },
                ...[...snapshot.monthlySeries].reverse().map((m) => ({
                  value: m.month,
                  label: `单月：${m.month}`,
                })),
              ]}
            />

            <AppTabs
              ariaLabel="选择财务分析 AI 模型"
              value={aiModel}
              onChange={(v) => setAiModel(v as DeepSeekModelId)}
              items={[
                { id: 'deepseek-chat', label: 'Chat（快 · ~¥0.01）' },
                { id: 'deepseek-reasoner', label: 'Reasoner（深 · ~¥0.03）' },
              ]}
            />

            <Button
              variant="primary"
              size="sm"
              className="ml-auto"
              disabled={generatingAi}
              onClick={() => void handleRunAiAdvice()}
            >
              <Bot className="h-3.5 w-3.5" />
              {generatingAi ? 'DeepSeek 正在深度诊断...' : '生成 AI 深度财务建议'}
            </Button>
          </div>

          <div className="space-y-1.5">
            <input
              value={focusPrompt}
              onChange={(e) => setFocusPrompt(e.target.value)}
              placeholder="可选：补充你想让 AI 重点评估的问题（如提前还贷、预算控制、订阅精简...）"
              className={`${INPUT_CLASS} text-xs bg-[var(--bg-surface)]`}
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_FOCUS_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setFocusPrompt(chip)}
                  className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          {aiError && (
            <div className="rounded-md bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {aiError}
            </div>
          )}
        </div>

        {/* Report Viewer */}
        {activeReport ? (
          <div className="space-y-3">
            {/* History switcher */}
            {aiAdviceHistory.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[var(--text-muted)]">历史报告：</span>
                {aiAdviceHistory.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveReportId(r.id)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] tabular-nums cursor-pointer ${
                      activeReport.id === r.id
                        ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)] font-medium'
                        : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {r.createdAt.slice(5, 16).replace('T', ' ')} · {r.scopeMonth === 'all' ? '全周期' : r.scopeMonth}
                  </button>
                ))}
              </div>
            )}

            {/* Executive summary */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge tone="accent">AI 诊断总评</Badge>
                  <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                    评分 {activeReport.score} / 100
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {activeReport.scopeMonth === 'all' ? '全周期' : activeReport.scopeMonth} ·{' '}
                    {activeReport.model}
                    {activeReport.usage
                      ? ` · ${activeReport.usage.totalTokens} tokens (约 ¥${activeReport.usage.estimatedCostRmb.toFixed(4)})`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteAiAdvice(activeReport.id)}
                  className="text-[11px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                >
                  删除报告
                </button>
              </div>
              {activeReport.focusPrompt && (
                <div className="text-[11px] text-[var(--text-muted)]">
                  追问焦点：{activeReport.focusPrompt}
                </div>
              )}
              <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                {activeReport.summary}
              </p>
            </div>

            {/* Diagnostic Sections */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {activeReport.sections.map((sec, idx) => (
                <div
                  key={`${sec.title}-${idx}`}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">{sec.title}</h3>
                    <Badge
                      tone={
                        sec.severity === 'critical'
                          ? 'danger'
                          : sec.severity === 'warning'
                            ? 'warning'
                            : sec.severity === 'positive'
                              ? 'success'
                              : 'accent'
                      }
                    >
                      {sec.severity === 'critical'
                        ? '高优先级'
                        : sec.severity === 'warning'
                          ? '需关注'
                          : sec.severity === 'positive'
                            ? '保持'
                            : '建议'}
                    </Badge>
                  </div>
                  {sec.findings.length > 0 && (
                    <ul className="space-y-1 text-xs text-[var(--text-secondary)] list-disc pl-4">
                      {sec.findings.map((f, fi) => (
                        <li key={fi} className="leading-relaxed">
                          {f}
                        </li>
                      ))}
                    </ul>
                  )}
                  {sec.actions.length > 0 && (
                    <div className="pt-1.5 border-t border-[var(--border-default)] space-y-1">
                      <div className="text-[11px] font-medium text-[var(--accent)]">执行动作：</div>
                      <ul className="space-y-1 text-xs text-[var(--text-primary)] list-decimal pl-4">
                        {sec.actions.map((act, ai) => (
                          <li key={ai} className="leading-relaxed">
                            {act}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Quick Wins + Budget Recommendation */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              {activeReport.quickWins.length > 0 && (
                <div className="lg:col-span-8 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      30 天可落地省钱 / 止损清单
                    </h3>
                    <span className="text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      预计月省{' '}
                      {fmtMoney(
                        activeReport.quickWins.reduce((s, w) => s + w.estimatedMonthlySave, 0)
                      )}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {activeReport.quickWins.map((w, wi) => (
                      <div
                        key={wi}
                        className="flex items-start justify-between gap-2 rounded-lg bg-[var(--bg-subtle)]/60 px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text-primary)]">{w.title}</div>
                          {w.how && (
                            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{w.how}</div>
                          )}
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          +{fmtMoney(w.estimatedMonthlySave)}/月
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="lg:col-span-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-[var(--accent)]" />
                    AI 建议月度消费预算
                  </div>
                  <div className="mt-2 text-2xl font-bold tabular-nums text-[var(--accent)]">
                    {fmtMoney(activeReport.budgetRecommendation.suggestedMonthlyBudget)}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {activeReport.budgetRecommendation.rationale}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void onApplyBudget(activeReport.budgetRecommendation.suggestedMonthlyBudget)
                  }
                >
                  一键应用为当前月预算
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[var(--border-default)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
            尚未生成过 AI 深度诊断报告。上方可先查看免费的本地实时体检，需要更细致的还款策略与省钱方案时点击「生成 AI 深度财务建议」。
          </div>
        )}
      </Card>

      {/* ================================================================= */}
      {/* MODAL: ADD / EDIT LIABILITY                                       */}
      {/* ================================================================= */}
      <Modal
        open={liabModalOpen}
        onClose={() => setLiabModalOpen(false)}
        title={editingLiabId ? '编辑负债 / 贷款账户' : '新增负债 / 贷款账户'}
        widthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveLiability(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>所属机构 *</label>
              <input
                value={lInst}
                onChange={(e) => setLInst(e.target.value)}
                placeholder="如：招商银行"
                className={INPUT_CLASS}
                required
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>负债名称 *</label>
              <input
                value={lName}
                onChange={(e) => setLName(e.target.value)}
                placeholder="如：e招贷（12期分期）"
                className={INPUT_CLASS}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={LABEL_CLASS}>类型</label>
              <AppSelect
                ariaLabel="负债类型"
                size="md"
                fullWidth
                value={lKind}
                onChange={(v) => setLKind(v as AccountingLiabilityKind)}
                options={[
                  { value: 'installment_loan', label: '分期贷款' },
                  { value: 'credit_card', label: '信用卡账单' },
                  { value: 'credit_line', label: '信用额度/花呗' },
                  { value: 'other', label: '其他负债' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>尾号（仅后4位）</label>
              <input
                value={lTail}
                onChange={(e) => setLTail(e.target.value)}
                placeholder="如：4321"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>状态</label>
              <AppSelect
                ariaLabel="负债状态"
                size="md"
                fullWidth
                value={lStatus}
                onChange={(v) => setLStatus(v as 'active' | 'paid_off')}
                options={[
                  { value: 'active', label: '在还' },
                  { value: 'paid_off', label: '已结清' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>
                {lKind === 'credit_card' ? '当前未出账单 / 待还金额 (¥) *' : '当前剩余本金 (¥) *'}
              </label>
              <input
                type="number"
                step="0.01"
                value={lRemaining}
                onChange={(e) => setLRemaining(e.target.value)}
                className={INPUT_CLASS}
                required
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>
                {lKind === 'credit_card' ? '授信总额度 (¥)' : '原始贷款本金 (¥)'}
              </label>
              <input
                type="number"
                step="0.01"
                value={lKind === 'credit_card' ? lLimit : lPrincipal}
                onChange={(e) =>
                  lKind === 'credit_card'
                    ? setLLimit(e.target.value)
                    : setLPrincipal(e.target.value)
                }
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {lKind === 'installment_loan' && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={LABEL_CLASS}>总期数</label>
                  <input
                    type="number"
                    value={lTotalPeriods}
                    onChange={(e) => setLTotalPeriods(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>已还期数</label>
                  <input
                    type="number"
                    value={lPaidPeriods}
                    onChange={(e) => setLPaidPeriods(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>每期月供 (¥)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={lMonthlyPay}
                    onChange={(e) => setLMonthlyPay(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={LABEL_CLASS}>年化利率 (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={lApr}
                    onChange={(e) => setLApr(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>总利息 (¥)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={lTotalInterest}
                    onChange={(e) => setLTotalInterest(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>剩余利息 (¥)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={lRemInterest}
                    onChange={(e) => setLRemInterest(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={LABEL_CLASS}>账单日 (日)</label>
              <input
                type="number"
                min={1}
                max={31}
                value={lStmtDay}
                onChange={(e) => setLStmtDay(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>还款日 (日)</label>
              <input
                type="number"
                min={1}
                max={31}
                value={lDueDay}
                onChange={(e) => setLDueDay(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>下期还款日期</label>
              <input
                type="date"
                value={lNextDue}
                onChange={(e) => setLNextDue(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>备注说明</label>
            <textarea
              rows={2}
              value={lNote}
              onChange={(e) => setLNote(e.target.value)}
              placeholder="如放款去向、还款方式、减免券说明等"
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLiabModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingLiab}>
              {savingLiab ? '保存中...' : '保存负债账户'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: QUICK DAILY VALUATION UPDATE */}
      <Modal
        open={Boolean(quickValAsset)}
        onClose={() => setQuickValAsset(null)}
        title={quickValAsset ? `更新今日市值 · ${quickValAsset.name}` : '更新今日市值'}
        widthClass="max-w-sm"
      >
        <form onSubmit={(e) => void handleSaveQuickValuation(e)} className="space-y-3">
          <p className="text-xs text-[var(--text-muted)]">
            直接填入理财 App 上显示的最新总市值，系统会自动记录一条净值快照并重算净金融资产，不会污染日常收支流水。
          </p>
          <div>
            <label className={LABEL_CLASS}>最新总市值 (¥) *</label>
            <input
              type="number"
              step="0.01"
              value={qvBalance}
              onChange={(e) => setQvBalance(e.target.value)}
              className={INPUT_CLASS}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>本年收益 (¥，可负数)</label>
              <input
                type="number"
                step="0.01"
                value={qvYtdProfit}
                onChange={(e) => setQvYtdProfit(e.target.value)}
                placeholder="如 -8180.09"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>本年收益率 (%)</label>
              <input
                type="number"
                step="0.01"
                value={qvYtdPct}
                onChange={(e) => setQvYtdPct(e.target.value)}
                placeholder="如 -12.40"
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>估值日期</label>
            <input
              type="date"
              value={qvDate}
              onChange={(e) => setQvDate(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setQuickValAsset(null)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingQv}>
              {savingQv ? '更新中...' : '保存最新市值'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: ADD FLOATING WEALTH ASSET */}
      <Modal
        open={assetModalOpen}
        onClose={() => setAssetModalOpen(false)}
        title="新增理财 / 投资资产账户"
        widthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveAsset(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>平台 / 机构 *</label>
              <input
                value={aPlatform}
                onChange={(e) => setAPlatform(e.target.value)}
                placeholder="如：蚂蚁财富 / 东方财富"
                className={INPUT_CLASS}
                required
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>账户名称 *</label>
              <input
                value={aName}
                onChange={(e) => setAName(e.target.value)}
                placeholder="如：基金组合 / 股票账户"
                className={INPUT_CLASS}
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>类型</label>
              <AppSelect
                ariaLabel="资产类型"
                size="md"
                fullWidth
                value={aKind}
                onChange={(v) => setAKind(v as AccountingAssetKind)}
                options={[
                  { value: 'fund', label: '基金组合' },
                  { value: 'cash_wealth', label: '活期理财 / 货币基金' },
                  { value: 'stock', label: '股票 / 证券' },
                  { value: 'deposit', label: '定期存款' },
                  { value: 'other', label: '其他金融资产' },
                ]}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>风险等级</label>
              <AppSelect
                ariaLabel="风险等级"
                size="md"
                fullWidth
                value={aRisk}
                onChange={(v) => setARisk(v as 'low' | 'medium' | 'high')}
                options={[
                  { value: 'low', label: '低波动' },
                  { value: 'medium', label: '中波动' },
                  { value: 'high', label: '高波动权益' },
                ]}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={LABEL_CLASS}>当前市值 (¥) *</label>
              <input
                type="number"
                step="0.01"
                value={aBalance}
                onChange={(e) => setABalance(e.target.value)}
                className={INPUT_CLASS}
                required
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>本年收益 (¥)</label>
              <input
                type="number"
                step="0.01"
                value={aYtdProfit}
                onChange={(e) => setAYtdProfit(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>收益率 (%)</label>
              <input
                type="number"
                step="0.01"
                value={aYtdPct}
                onChange={(e) => setAYtdPct(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>备注</label>
            <input
              value={aNote}
              onChange={(e) => setANote(e.target.value)}
              placeholder="如持仓板块、定投策略等"
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAssetModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" disabled={savingAsset}>
              {savingAsset ? '保存中...' : '保存资产账户'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
