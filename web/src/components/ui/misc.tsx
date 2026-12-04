import * as AvatarPrimitive from '@radix-ui/react-avatar';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { Check, Inbox } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useAvatarSrc } from '@/lib/session';
import { cn, hueFor, initials } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-4', className)} aria-hidden />;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} role="status" aria-label="Loading" />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line bg-surface-2 px-1.5 font-sans text-[11px] font-medium text-muted shadow-[0_1px_0_var(--line)]">{children}</kbd>;
}

/**
 * A person's photo, small and round, or their initials on a colour of their own when there is none
 * (or while the photo loads). Pass `src` when the address is known; otherwise it is found by id or name.
 */
export function Avatar({ name, size = 28, className, src, userId }: { name: string; size?: number; className?: string; src?: string | null; userId?: string }) {
  const h = hueFor(name);
  const photo = useAvatarSrc(userId, name, src);
  return (
    <AvatarPrimitive.Root
      className={cn('relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold', photo && 'ring-1 ring-black/[0.06] dark:ring-white/10', className)}
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.38), background: `oklch(0.9 0.06 ${h})`, color: `oklch(0.35 0.09 ${h})` }}
      title={name}
    >
      {photo && <AvatarPrimitive.Image src={photo} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />}
      <AvatarPrimitive.Fallback delayMs={photo ? 300 : 0}>{initials(name)}</AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

export function EmptyState({ icon, title, body, action, className }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 rounded-[var(--radius)] border border-dashed border-line px-6 py-12 text-center animate-fade-in', className)}>
      <div className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">{icon ?? <Inbox className="size-5" />}</div>
      <div className="grid gap-1">
        <p className="font-semibold">{title}</p>
        {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      </div>
      {action}
    </div>
  );
}

export function Switch({ checked, onCheckedChange, label, id }: { checked: boolean; onCheckedChange: (v: boolean) => void; label?: string; id?: string }) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={label}
      className="relative h-6 w-11 shrink-0 cursor-pointer rounded-full border border-line bg-surface-3 transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent"
    >
      <SwitchPrimitive.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform duration-200 data-[state=checked]:translate-x-[21px]" />
    </SwitchPrimitive.Root>
  );
}

/** A switch with its visible label. */
export function SwitchField({ checked, onCheckedChange, label }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2.5">
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <label htmlFor={id} className="cursor-pointer select-none text-sm text-muted">
        {label}
      </label>
    </div>
  );
}

export function Checkbox({ checked, onCheckedChange, id, label, invalid, className }: { checked: boolean; onCheckedChange: (v: boolean) => void; id?: string; label?: string; invalid?: boolean; className?: string }) {
  return (
    <CheckboxPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v === true)}
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={cn(
        'grid size-[18px] shrink-0 place-items-center rounded-[5px] border border-line-strong bg-surface transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent',
        invalid && 'border-danger',
        className,
      )}
    >
      <CheckboxPrimitive.Indicator>
        <Check className="size-3.5 text-accent-fg" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({ content, children, side = 'top' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root delayDuration={250}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={6} className="z-[60] max-w-xs rounded-lg bg-fg px-2.5 py-1.5 text-xs font-medium text-bg shadow-lg animate-pop">
          {content}
          <TooltipPrimitive.Arrow className="fill-fg" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/** Animated number for dashboard figures. Respects the reduced-motion setting. */
export function CountUp({ value, format = (n: number) => String(Math.round(n)) }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduced = document.documentElement.getAttribute('data-motion') === 'reduced';
    const start = from.current;
    if (reduced || start === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    const duration = 900;
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = start + (value - start) * eased;
      from.current = v;
      setShown(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="tabular">{format(shown)}</span>;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 animate-fade-in">
      <div className="grid gap-1">
        {eyebrow && <div className="label-caps">{eyebrow}</div>}
        <h1 className="text-[26px] font-semibold tracking-[-0.02em] leading-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('card', className)}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-[var(--pad-card)] py-3.5">
        <div className="grid gap-0.5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description && <p className="text-[13px] text-muted">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className="card-pad">{children}</div>
    </section>
  );
}

export function DefinitionList({ items, columns = 2 }: { items: { label: ReactNode; value: ReactNode; full?: boolean }[]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4', columns === 1 ? 'grid-cols-1' : columns === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
      {items.map((it, i) => (
        <div key={i} className={cn('grid gap-1 min-w-0', it.full && 'sm:col-span-full')}>
          <dt className="text-xs text-subtle">{it.label}</dt>
          <dd className="text-sm break-words">{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
