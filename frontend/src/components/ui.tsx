import { forwardRef, useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-strong shadow-soft',
  secondary: 'bg-surface text-text border border-line hover:bg-surface-2',
  ghost: 'text-text hover:bg-surface-2',
  danger: 'bg-danger-soft text-danger border border-danger/40 hover:border-danger',
}

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  busy?: boolean
  icon?: ReactNode
}>(function Button({ variant = 'secondary', size = 'md', busy, icon, className = '', children, disabled, ...rest }, ref) {
  const sz = size === 'sm' ? 'h-9 px-3 text-sm' : size === 'lg' ? 'h-12 px-5 text-base' : 'h-11 px-4 text-sm'
  return (
    <button
      ref={ref}
      type="button"
      className={`inline-flex min-w-11 items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sz} ${VARIANTS[variant]} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
})

export function Card({ children, className = '', as: As = 'section', ...rest }: {
  children: ReactNode
  className?: string
  as?: 'section' | 'div' | 'article' | 'aside'
} & Record<string, unknown>) {
  return (
    <As className={`rounded-2xl border border-line bg-surface p-5 shadow-soft ${className}`} {...rest}>
      {children}
    </As>
  )
}

export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: 'ok' | 'accent' | 'warn' | 'muted' | 'violet' | 'danger' }) {
  const t = {
    ok: 'bg-accent-soft text-ok',
    accent: 'bg-accent-soft text-accent-strong',
    warn: 'bg-warn-soft text-warn',
    muted: 'bg-surface-2 text-muted',
    violet: 'bg-violet-soft text-violet',
    danger: 'bg-danger-soft text-danger',
  }[tone]
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${t}`}>{children}</span>
}

export function Segmented<T extends string | number>({ label, value, options, onChange, describedBy }: {
  label: string
  value: T
  options: { value: T; label: string; hint?: string }[]
  onChange: (v: T) => void
  describedBy?: string
}) {
  const id = useId()
  return (
    <fieldset className="min-w-0" aria-describedby={describedBy}>
      <legend className="mb-2 text-sm font-medium text-text" id={id}>{label}</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby={id}>
        {options.map((o) => {
          const on = o.value === value
          return (
            <label
              key={String(o.value)}
              className={`flex min-h-11 cursor-pointer items-center rounded-xl border px-3.5 py-2 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${on ? 'border-accent bg-accent-soft text-text' : 'border-line bg-surface hover:bg-surface-2'}`}
            >
              <input type="radio" className="sr-only" name={id} checked={on} onChange={() => onChange(o.value)} />
              <span>
                <span className="font-medium">{o.label}</span>
                {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

export function Toggle({ label, checked, onChange, description, disabled }: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  description?: ReactNode
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {description && <p id={`${id}-d`} className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${id}-d` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${checked ? 'border-accent bg-accent' : 'border-line bg-surface-2'}`}
      >
        <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
      </button>
    </div>
  )
}

export function Alert({ tone = 'info', title, children, action }: {
  tone?: 'info' | 'warn' | 'error' | 'ok'
  title?: string
  children?: ReactNode
  action?: ReactNode
}) {
  const map = {
    info: { cls: 'bg-violet-soft border-violet/30', Icon: Info, role: 'status' },
    ok: { cls: 'bg-accent-soft border-accent/30', Icon: CheckCircle2, role: 'status' },
    warn: { cls: 'bg-warn-soft border-warn/30', Icon: AlertTriangle, role: 'status' },
    error: { cls: 'bg-danger-soft border-danger/40', Icon: XCircle, role: 'alert' },
  }[tone]
  return (
    <div role={map.role} className={`flex gap-3 rounded-xl border p-4 text-sm ${map.cls}`}>
      <map.Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="mt-0.5 text-text/90">{children}</div>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-muted">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}…
    </div>
  )
}

export function EmptyState({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <h3 className="font-display text-xl">{title}</h3>
      {children && <p className="mt-2 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, kicker, children, actions }: { title: string; kicker?: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{kicker}</p>}
        <h1 className="mt-1 font-display text-3xl leading-tight md:text-4xl">{title}</h1>
        {children && <p className="mt-2 max-w-2xl text-muted">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}
