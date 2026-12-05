'use client';

import Link from 'next/link';
import { ChevronLeft, MoreHorizontal, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface PageMenuAction {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}

/**
 * The one page header every screen uses: a title, at most one short line of
 * description, one main action, and everything else in a "⋯" menu. Keeping
 * this the same everywhere is what makes pages feel like one app — do not add
 * extra buttons beside `primary`; put them in `more`.
 */
export function PageHeader({
  title, icon: Icon, description, meta, primary, more = [], back, children,
}: {
  title: string;
  /** A page reached from another (a topic from Notes, a case from Cases): a small link back, above the title. */
  back?: { href: string; label: string };
  icon?: LucideIcon;
  description?: React.ReactNode;
  /** Small muted fact shown before the actions, e.g. "37 references". */
  meta?: React.ReactNode;
  /** The single main action (usually a filled Button). */
  primary?: React.ReactNode;
  /** Secondary actions, shown in the "⋯" menu. */
  more?: PageMenuAction[];
  /** Page-specific controls on their own row under the title (e.g. a view toggle). */
  children?: React.ReactNode;
}) {
  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {back && (
            <Link href={back.href} className="mb-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
              <ChevronLeft className="h-3 w-3" />{back.label}
            </Link>
          )}
          <h1 className="flex items-center gap-2 text-xl font-semibold leading-snug [overflow-wrap:anywhere]">
            {Icon && <Icon className="h-5 w-5 shrink-0 text-primary" />}
            {title}
          </h1>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
          {more.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon-sm" aria-label="More actions" title="More actions" />}>
                <MoreHorizontal className="h-4 w-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {more.map((a) => (
                  <DropdownMenuItem
                    key={a.label}
                    disabled={a.disabled}
                    onClick={a.onClick}
                    render={a.href ? <Link href={a.href} /> : undefined}
                    className="text-sm"
                  >
                    {a.icon && <a.icon className="h-4 w-4" />}
                    {a.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {primary}
        </div>
      </div>
      {children}
    </header>
  );
}
