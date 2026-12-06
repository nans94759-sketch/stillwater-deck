import { isValidElement, type ReactNode } from 'react';
import {
  Alert as HeroAlert,
  Button as HeroButton,
  Card as HeroCard,
  Checkbox as HeroCheckbox,
  Chip as HeroChip,
  Disclosure as HeroDisclosure,
  Drawer as HeroDrawer,
  Dropdown as HeroDropdown,
  EmptyState as HeroEmptyState,
  Header as HeroHeader,
  Kbd as HeroKbd,
  ListBox as HeroListBox,
  Meter as HeroMeter,
  Modal as HeroModal,
  Popover as HeroPopover,
  ProgressBar as HeroProgressBar,
  ProgressCircle as HeroProgressCircle,
  ScrollShadow as HeroScrollShadow,
  SearchField as HeroSearchField,
  Select as HeroSelect,
  Separator as HeroSeparator,
  Skeleton as HeroSkeleton,
  Spinner as HeroSpinner,
  Surface as HeroSurface,
  Switch as HeroSwitch,
  Tabs as HeroTabs,
  Toast as HeroToast,
  Tooltip as HeroTooltip,
  toast as heroToast,
} from '@heroui/react';

export function Card({
  children,
  className = '',
  variant = 'default',
}: {
  children: ReactNode;
  className?: string;
  variant?: 'default' | 'secondary' | 'tertiary' | 'transparent';
}) {
  return (
    <HeroCard
      variant={variant}
      className={`block gap-0 p-0 rounded-2xl border border-border/55 ${className}`}
    >
      {children}
    </HeroCard>
  );
}

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 pb-4 border-b border-separator sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-xs sm:text-sm leading-relaxed text-muted">
            {description}
          </p>
        )}
      </div>
      {action && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>
      )}
    </div>
  );
}

type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const BADGE_HERO_COLOR: Record<
  BadgeTone,
  'default' | 'accent' | 'success' | 'warning' | 'danger'
> = {
  neutral: 'default',
  accent: 'accent',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
};

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <HeroChip
      size="sm"
      variant="soft"
      color={BADGE_HERO_COLOR[tone]}
      className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${className}`}
    >
      {children}
    </HeroChip>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

const BTN_HERO_VARIANT: Record<
  ButtonVariant,
  'primary' | 'secondary' | 'ghost' | 'danger-soft'
> = {
  primary: 'primary',
  secondary: 'secondary',
  ghost: 'ghost',
  danger: 'danger-soft',
};

const BTN_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 md:h-8 px-3 text-xs gap-1.5',
  md: 'h-9 md:h-9 px-3.5 text-xs sm:text-sm gap-1.5',
};

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  disabled = false,
  onClick,
  title,
  ariaLabel,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  type?: 'button' | 'submit';
  disabled?: boolean;
  onClick?: () => void;
  title?: string;
  ariaLabel?: string;
}) {
  const buttonEl = (
    <HeroButton
      type={type}
      variant={BTN_HERO_VARIANT[variant]}
      size={size}
      isDisabled={disabled}
      onPress={onClick ? () => onClick() : undefined}
      aria-label={ariaLabel || (typeof children === 'string' ? undefined : title)}
      className={`shrink-0 [&_svg]:mx-0 [&_svg]:my-0 ${BTN_SIZES[size]} ${className}`}
    >
      {children}
    </HeroButton>
  );

  if (title) {
    return (
      <Tip content={title} wrapTrigger={disabled}>
        {buttonEl}
      </Tip>
    );
  }

  return buttonEl;
}

export function ProgressBar({
  value,
  tone = 'accent',
  heightClass = 'h-1.5',
  ariaLabel = '进度',
}: {
  value: number;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
  heightClass?: string;
  ariaLabel?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <HeroProgressBar
      aria-label={ariaLabel}
      value={clamped}
      minValue={0}
      maxValue={100}
      color={tone}
      className="w-full gap-0"
    >
      <HeroProgressBar.Track className={`w-full ${heightClass}`}>
        <HeroProgressBar.Fill style={{ width: `${clamped}%` }} />
      </HeroProgressBar.Track>
    </HeroProgressBar>
  );
}

export function AppMeter({
  value,
  maxValue = 100,
  tone = 'accent',
  heightClass = 'h-2',
  ariaLabel = '用量',
  className = '',
}: {
  value: number;
  maxValue?: number;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
  heightClass?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const safeMax = maxValue > 0 ? maxValue : 100;
  const clamped = Math.max(0, Math.min(safeMax, value));
  const pct = Math.round((clamped / safeMax) * 100);
  return (
    <HeroMeter
      aria-label={ariaLabel}
      value={clamped}
      minValue={0}
      maxValue={safeMax}
      color={tone}
      className={`w-full gap-0 ${className}`}
    >
      <HeroMeter.Track className={`w-full ${heightClass}`}>
        <HeroMeter.Fill style={{ width: `${pct}%` }} />
      </HeroMeter.Track>
    </HeroMeter>
  );
}

export function AppProgressCircle({
  value,
  tone = 'accent',
  size = 'md',
  ariaLabel = '完成率',
  className = '',
}: {
  value: number;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  ariaLabel?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <HeroProgressCircle
      aria-label={ariaLabel}
      value={clamped}
      minValue={0}
      maxValue={100}
      color={tone}
      size={size}
      className={className}
    >
      <HeroProgressCircle.Track>
        <HeroProgressCircle.TrackCircle className="stroke-border" />
        <HeroProgressCircle.FillCircle />
      </HeroProgressCircle.Track>
    </HeroProgressCircle>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <HeroEmptyState
      role="status"
      className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-secondary bg-surface shadow-surface px-6 py-12 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-default text-muted">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-xs text-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </HeroEmptyState>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  widthClass = 'max-w-lg',
  dialogClassName = 'max-h-[90vh]',
  bodyClassName = 'overflow-y-auto px-5 sm:px-6 py-4 text-foreground',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  widthClass?: string;
  dialogClassName?: string;
  bodyClassName?: string;
}) {
  return (
    <HeroModal.Backdrop
      isOpen={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      isDismissable
      variant="blur"
    >
      <HeroModal.Container
        placement="center"
        scroll="inside"
        className="w-full sm:w-full p-3 sm:p-6"
      >
        <HeroModal.Dialog
          aria-label={title}
          className={`w-full ${widthClass} ${dialogClassName} flex flex-col overflow-hidden rounded-3xl border border-border/60 bg-overlay p-0 shadow-overlay`}
        >
          <HeroModal.Header className="flex flex-row items-center justify-between gap-3 border-b border-separator px-5 sm:px-6 py-4 shrink-0">
            <HeroModal.Heading className="truncate text-sm sm:text-base font-semibold text-foreground">
              {title}
            </HeroModal.Heading>
            <HeroModal.CloseTrigger
              aria-label="关闭弹窗"
              className="static top-auto right-auto shrink-0"
            />
          </HeroModal.Header>
          <HeroModal.Body className={bodyClassName}>
            {children}
          </HeroModal.Body>
        </HeroModal.Dialog>
      </HeroModal.Container>
    </HeroModal.Backdrop>
  );
}

export function AppAlert({
  status = 'default',
  title,
  description,
  action,
  className = '',
}: {
  status?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <HeroAlert status={status} className={`rounded-2xl ${className}`}>
      <HeroAlert.Indicator />
      <HeroAlert.Content>
        {title && <HeroAlert.Title className="text-xs sm:text-[13px] font-semibold">{title}</HeroAlert.Title>}
        {description && (
          <HeroAlert.Description className="text-xs leading-relaxed">
            {description}
          </HeroAlert.Description>
        )}
      </HeroAlert.Content>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </HeroAlert>
  );
}

export function AppKbd({
  shortcut,
  keyChar,
  className = '',
}: {
  shortcut?: 'command' | 'shift' | 'ctrl' | 'option' | 'enter' | 'escape';
  keyChar?: string;
  className?: string;
}) {
  return (
    <HeroKbd className={`text-[10px] ${className}`}>
      {shortcut && <HeroKbd.Abbr keyValue={shortcut} />}
      {keyChar && <HeroKbd.Content>{keyChar}</HeroKbd.Content>}
    </HeroKbd>
  );
}

export function AppSearchField({
  value,
  onChange,
  placeholder = '搜索...',
  ariaLabel = '搜索',
  className = '',
  fullWidth = false,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  fullWidth?: boolean;
}) {
  return (
    <HeroSearchField
      aria-label={ariaLabel}
      value={value}
      onChange={onChange}
      fullWidth={fullWidth}
      variant="secondary"
      className={`gap-0 ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      <HeroSearchField.Group className="h-9 rounded-xl border border-border/70 bg-field shadow-field">
        <HeroSearchField.SearchIcon />
        <HeroSearchField.Input placeholder={placeholder} className="text-xs sm:text-sm" />
        <HeroSearchField.ClearButton />
      </HeroSearchField.Group>
    </HeroSearchField>
  );
}

export function AppDisclosure({
  title,
  subtitle,
  leading,
  trailing,
  defaultExpanded = false,
  isExpanded,
  onExpandedChange,
  children,
  className = '',
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  defaultExpanded?: boolean;
  isExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <HeroDisclosure
      defaultExpanded={defaultExpanded}
      isExpanded={isExpanded}
      onExpandedChange={onExpandedChange}
      className={`rounded-2xl border border-border/60 bg-surface shadow-surface overflow-hidden ${className}`}
    >
      <HeroDisclosure.Heading className="m-0">
        <div className="flex items-center gap-2 px-4 py-3">
          <HeroDisclosure.Trigger className="flex min-w-0 flex-1 items-center gap-2.5 text-left text-xs sm:text-sm font-medium text-foreground">
            <HeroDisclosure.Indicator className="shrink-0 text-muted" />
            {leading}
            <span className="truncate font-semibold">{title}</span>
            {subtitle && (
              <span className="hidden sm:inline truncate text-xs font-normal text-muted">
                {subtitle}
              </span>
            )}
          </HeroDisclosure.Trigger>
          {trailing && <div className="shrink-0">{trailing}</div>}
        </div>
      </HeroDisclosure.Heading>
      <HeroDisclosure.Content>
        <HeroDisclosure.Body className="border-t border-separator px-4 py-3">
          {children}
        </HeroDisclosure.Body>
      </HeroDisclosure.Content>
    </HeroDisclosure>
  );
}

export type AppToastTone = 'auto' | 'info' | 'success' | 'warning' | 'danger';

const TOAST_DANGER_RE = /失败|错误|异常|无效|拦截|不可用|超时|拒绝|缺失|未配置/;
const TOAST_WARNING_RE = /注意|警告|暂未|已取消|已停止|未找到|限流|到期/;
const TOAST_SUCCESS_RE = /成功|已保存|已添加|已复制|已删除|已更新|已完成|已刷新|已同步|已开启|已关闭|已切换|已导入|已导出|已清空|已应用|已置顶|已归档|已解锁|已锁定/;

export function notifyToast(message: string, tone: AppToastTone = 'auto'): void {
  const resolved: Exclude<AppToastTone, 'auto'> =
    tone !== 'auto'
      ? tone
      : TOAST_DANGER_RE.test(message)
        ? 'danger'
        : TOAST_WARNING_RE.test(message)
          ? 'warning'
          : TOAST_SUCCESS_RE.test(message)
            ? 'success'
            : 'info';

  if (resolved === 'danger') {
    heroToast.danger(message, { timeout: 4200 });
  } else if (resolved === 'warning') {
    heroToast.warning(message, { timeout: 3600 });
  } else if (resolved === 'success') {
    heroToast.success(message, { timeout: 3200 });
  } else {
    heroToast.info(message, { timeout: 3200 });
  }
}

export function AppToastProvider() {
  return (
    <HeroToast.Provider
      placement="bottom end"
      width={380}
      maxVisibleToasts={3}
      gap={10}
    />
  );
}

export function Tip({
  content,
  children,
  placement = 'bottom',
  delay = 260,
  disabled = false,
  wrapTrigger = false,
}: {
  content: ReactNode;
  children: ReactNode;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  delay?: number;
  disabled?: boolean;
  wrapTrigger?: boolean;
}) {
  if (disabled || !content) return <>{children}</>;
  const triggerNode =
    wrapTrigger || !isValidElement(children) ? (
      <HeroTooltip.Trigger className="inline-flex">{children}</HeroTooltip.Trigger>
    ) : (
      children
    );
  return (
    <HeroTooltip delay={delay} closeDelay={100}>
      {triggerNode}
      <HeroTooltip.Content
        placement={placement}
        showArrow
        className="max-w-xs text-xs"
      >
        <HeroTooltip.Arrow />
        {content}
      </HeroTooltip.Content>
    </HeroTooltip>
  );
}

export interface AppSelectOption {
  value: string;
  label: string;
  description?: string;
  group?: string;
  disabled?: boolean;
}

const EMPTY_SELECT_KEY = '__stillwater_empty__';

const SELECT_TRIGGER_SIZES: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'min-h-8 px-3 py-1 text-xs rounded-full',
  sm: 'min-h-8.5 px-3 py-1 text-xs rounded-xl',
  md: 'min-h-9.5 px-3 py-1.5 text-sm rounded-xl',
};

export function AppSelect({
  id,
  value,
  onChange,
  options,
  ariaLabel,
  placeholder = '请选择',
  size = 'sm',
  fullWidth = false,
  className = '',
  triggerClassName = '',
  popoverClassName = '',
  disabled = false,
  stopPropagation = false,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  ariaLabel?: string;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
  triggerClassName?: string;
  popoverClassName?: string;
  disabled?: boolean;
  stopPropagation?: boolean;
}) {
  const encodeKey = (v: string) => (v === '' ? EMPTY_SELECT_KEY : v);
  const decodeKey = (k: string) => (k === EMPTY_SELECT_KEY ? '' : k);

  const hasEmptyOption = options.some((o) => o.value === '');
  const selectedOption = options.find((o) => o.value === value);
  const resolvedValue =
    value === '' && !hasEmptyOption
      ? null
      : selectedOption
        ? encodeKey(selectedOption.value)
        : null;
  const disabledKeys = options.filter((o) => o.disabled).map((o) => encodeKey(o.value));

  const hasGroups = options.some((o) => Boolean(o.group));
  const groupedSections: Array<{ label: string; items: AppSelectOption[] }> = [];
  if (hasGroups) {
    const map = new Map<string, AppSelectOption[]>();
    for (const opt of options) {
      const g = opt.group || '其他';
      const arr = map.get(g) ?? [];
      arr.push(opt);
      map.set(g, arr);
    }
    for (const [label, items] of map.entries()) {
      groupedSections.push({ label, items });
    }
  }

  const renderItem = (opt: AppSelectOption) => (
    <HeroListBox.Item
      key={encodeKey(opt.value)}
      id={encodeKey(opt.value)}
      textValue={opt.label}
      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs outline-none"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{opt.label}</div>
        {opt.description && (
          <div className="truncate text-[10px] text-muted">{opt.description}</div>
        )}
      </div>
      <HeroListBox.ItemIndicator />
    </HeroListBox.Item>
  );

  const selectEl = (
    <HeroSelect
      aria-label={ariaLabel || placeholder}
      placeholder={placeholder}
      value={resolvedValue}
      onChange={(key) => {
        if (key != null) onChange(decodeKey(String(key)));
      }}
      isDisabled={disabled}
      fullWidth={fullWidth}
      className={`gap-0 ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      <HeroSelect.Trigger
        id={id}
        className={`flex items-center justify-between gap-1.5 border border-border/75 bg-field shadow-field ${
          fullWidth ? 'w-full' : ''
        } ${SELECT_TRIGGER_SIZES[size]} ${triggerClassName}`}
      >
        <HeroSelect.Value className="truncate font-medium">
          {() => selectedOption?.label ?? placeholder}
        </HeroSelect.Value>
        <HeroSelect.Indicator className="shrink-0" />
      </HeroSelect.Trigger>
      <HeroSelect.Popover
        className={`min-w-[170px] max-w-[340px] rounded-2xl border border-border/60 bg-overlay p-1 shadow-overlay ${popoverClassName}`}
      >
        <HeroListBox
          disabledKeys={disabledKeys}
          className="max-h-72 overflow-y-auto gap-0.5 p-0"
        >
          {hasGroups
            ? groupedSections.map((sec) => (
                <HeroListBox.Section key={sec.label}>
                  <HeroHeader className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
                    {sec.label}
                  </HeroHeader>
                  {sec.items.map(renderItem)}
                </HeroListBox.Section>
              ))
            : options.map(renderItem)}
        </HeroListBox>
      </HeroSelect.Popover>
    </HeroSelect>
  );

  if (stopPropagation) {
    return (
      <div
        className={fullWidth ? 'w-full' : 'inline-flex'}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {selectEl}
      </div>
    );
  }

  return selectEl;
}

export function AppSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  size = 'sm',
  className = '',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <HeroSwitch
      isSelected={checked}
      onChange={onChange}
      isDisabled={disabled}
      size={size}
      className={`inline-flex flex-row items-center gap-1.5 whitespace-nowrap ${className}`}
    >
      <HeroSwitch.Control>
        <HeroSwitch.Thumb />
      </HeroSwitch.Control>
      {label && (
        <HeroSwitch.Content className="text-xs text-foreground">
          {label}
        </HeroSwitch.Content>
      )}
    </HeroSwitch>
  );
}

export interface AppTabItem {
  id: string;
  label: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
}

export function AppTabs({
  value,
  onChange,
  items,
  ariaLabel = '切换标签页',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  items: AppTabItem[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <HeroTabs
      selectedKey={value}
      onSelectionChange={(key) => {
        if (key != null) onChange(String(key));
      }}
      className={`w-fit max-w-full ${className}`}
    >
      <HeroTabs.ListContainer className="rounded-full bg-default p-0.5">
        <HeroTabs.List
          aria-label={ariaLabel}
          className="w-fit min-w-0 gap-0.5 bg-transparent p-0.5"
        >
          {items.map((item) => (
            <HeroTabs.Tab
              key={item.id}
              id={item.id}
              isDisabled={item.disabled}
              className="h-7.5 w-auto shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-medium"
            >
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                {item.label}
                {item.badge}
              </span>
              <HeroTabs.Indicator className="rounded-full bg-surface shadow-xs" />
            </HeroTabs.Tab>
          ))}
        </HeroTabs.List>
      </HeroTabs.ListContainer>
    </HeroTabs>
  );
}

export function AppCheckbox({
  checked,
  onChange,
  label,
  ariaLabel,
  disabled = false,
  className = '',
  stopPropagation = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  stopPropagation?: boolean;
}) {
  const el = (
    <HeroCheckbox
      isSelected={checked}
      onChange={onChange}
      isDisabled={disabled}
      aria-label={ariaLabel || (typeof label === 'string' ? label : '选择')}
      className={`inline-flex ${className}`}
    >
      <HeroCheckbox.Content className="inline-flex flex-row items-center gap-2">
        <HeroCheckbox.Control
          className={checked ? '' : 'border border-foreground/25 dark:border-foreground/30'}
        >
          <HeroCheckbox.Indicator />
        </HeroCheckbox.Control>
        {label && <span className="text-xs text-foreground">{label}</span>}
      </HeroCheckbox.Content>
    </HeroCheckbox>
  );

  if (stopPropagation) {
    return (
      <span
        className="inline-flex"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {el}
      </span>
    );
  }

  return el;
}

export interface AppFilterPillItem {
  id: string;
  label: ReactNode;
  count?: number | string;
}

export function AppFilterPills({
  value,
  onChange,
  items,
  ariaLabel = '筛选条件',
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  items: AppFilterPillItem[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {items.map((item) => {
        const active = value === item.id;
        return (
          <HeroButton
            key={item.id}
            type="button"
            size="sm"
            variant={active ? 'primary' : 'tertiary'}
            onPress={() => onChange(item.id)}
            className="h-7.5 md:h-7.5 px-3 text-xs gap-1.5 shrink-0 [&_svg]:mx-0 [&_svg]:my-0"
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="tabular-nums opacity-75">{item.count}</span>
            )}
          </HeroButton>
        );
      })}
    </div>
  );
}

export {
  HeroChip as AppChip,
  HeroDisclosure as AppDisclosurePrimitive,
  HeroDrawer as AppDrawer,
  HeroDropdown as AppDropdown,
  HeroPopover as AppPopover,
  HeroScrollShadow as AppScrollShadow,
  HeroSeparator as AppSeparator,
  HeroSkeleton as AppSkeleton,
  HeroSpinner as AppSpinner,
  HeroSurface as AppSurface,
};

export const INPUT_CLASS =
  'w-full rounded-xl border border-border/80 bg-field px-3 py-2 text-sm text-field-foreground shadow-field placeholder:text-field-placeholder focus:border-focus focus:outline-none focus:ring-2 focus:ring-accent-soft transition-colors';

export const LABEL_CLASS = 'block text-xs font-medium text-muted mb-1.5';
