import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";

export function NavBar({ playerCode, responsive = true, className }: { playerCode?: string; responsive?: boolean; className?: string }) {
  return (
    <nav
      aria-label="Principal"
      className={clsx(
        "h-16 shrink-0 items-center justify-between border-b border-line px-4 md:px-8",
        responsive ? "hidden md:flex" : "flex",
        className,
      )}
    >
      <Link href="/" className="num flex min-h-11 items-center gap-2 text-title font-extrabold tracking-tight" aria-label="USports, inicio">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="12" cy="12" r="10" fill="var(--accent)" />
          <path d="M12 2v20M2 12h20M5 5c4 3 4 11 0 14M19 5c-4 3-4 11 0 14" stroke="var(--accent-ink)" strokeWidth="1.4" />
        </svg>
        USPORTS
      </Link>
      {playerCode && (
        <span className="num inline-flex min-h-8 items-center rounded-full border border-line-strong bg-surface px-3 text-lead font-bold">
          {playerCode}
        </span>
      )}
    </nav>
  );
}

export function PageHeader({
  title, subtitle, level = 1, className,
}: { title: string; subtitle?: string; /** heading level; use 2 inside previews so a page keeps one h1 */ level?: 1 | 2; className?: string }) {
  const H = level === 1 ? "h1" : "h2";
  return (
    <div className={clsx("flex flex-col gap-2 pb-6 pt-6 md:pt-12", className)}>
      <H className="num text-h1 font-extrabold uppercase md:text-hero">{title}</H>
      {subtitle && <p className="max-w-[56ch] text-body text-text-2">{subtitle}</p>}
    </div>
  );
}

export function PageLayout({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("mx-auto w-full max-w-[1200px] px-4 md:px-8", className)}>{children}</div>;
}

export type AppShellProps = {
  children: ReactNode;
  /** Header slot (e.g. StepHeader on mobile flows). */
  header?: ReactNode;
  playerCode?: string;
  /** Sticky bottom primary action area (one button). */
  action?: ReactNode;
  /** Side panel (400 px from lg up, stacked below on mobile): map + panel screens. */
  aside?: ReactNode;
  /** Render inside a fixed-height frame (kit previews). Uses a div instead of <main>. */
  contained?: boolean;
  /** Show the nav bar at every width (default: md and up). */
  alwaysNav?: boolean;
  noNav?: boolean;
  className?: string;
  "data-testid"?: string;
};

export function AppShell({ children, header, playerCode, action, aside, contained, alwaysNav, noNav, className, ...rest }: AppShellProps) {
  const Body = contained ? "div" : "main";
  return (
    <div
      data-testid={rest["data-testid"]}
      className={clsx(
        "flex w-full flex-col bg-bg text-text",
        contained ? "h-[460px] overflow-y-auto rounded-sheet border border-line" : "min-h-dvh flex-1",
        className,
      )}
    >
      {!noNav && <NavBar playerCode={playerCode} responsive={!alwaysNav} />}
      {header && <div className="px-4 md:px-8">{header}</div>}
      <div className="flex flex-1 flex-col lg:flex-row">
        <Body className="flex min-w-0 flex-1 flex-col">{children}</Body>
        {aside && (
          <aside className="w-full shrink-0 border-t border-line bg-surface p-4 lg:w-[400px] lg:border-l lg:border-t-0 lg:p-6">
            {aside}
          </aside>
        )}
      </div>
      {action && (
        <div className="sticky bottom-0 z-10 mt-auto bg-gradient-to-t from-bg from-70% to-transparent px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-6 md:px-8">
          <div className="mx-auto w-full max-w-[560px]">{action}</div>
        </div>
      )}
    </div>
  );
}
