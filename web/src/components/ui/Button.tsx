"use client";

import Link from "next/link";
import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Base = {
  variant?: "primary" | "ghost" | "danger";
  size?: "md" | "lg";
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
};
/** Icon-only buttons must carry an accessible name. */
type IconMode = { icon?: false } | { icon: true; "aria-label": string };

export type ButtonProps = Base &
  IconMode &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Base | "aria-label"> & { href?: undefined; "aria-label"?: string };
export type LinkButtonProps = Base & IconMode & { href: string; onClick?: () => void };

type StyleArgs = Pick<Base, "variant" | "size" | "full" | "className"> & { off?: boolean; icon?: boolean };

function styles({ variant = "primary", size = "md", full, off, icon, className }: StyleArgs) {
  return clsx(
    "relative inline-flex select-none items-center justify-center gap-2 rounded-control font-bold",
    "transition-[transform,background-color,color,box-shadow] duration-[160ms] ease-[cubic-bezier(.2,.8,.2,1)]",
    icon ? (size === "md" ? "h-12 w-12" : "h-14 w-14") : size === "md" ? "min-h-12 px-6 text-body" : "min-h-14 px-8 text-lead",
    full && "w-full",
    off
      ? "cursor-not-allowed bg-line text-text-2"
      : variant === "primary"
        ? "bg-accent text-accent-ink hover:bg-[color-mix(in_srgb,var(--accent)_88%,var(--glow))] active:scale-[0.97] shadow-[0_8px_28px_-8px_color-mix(in_srgb,var(--accent)_70%,transparent)]"
        : variant === "danger"
          ? "bg-bad text-bad-ink hover:brightness-110 active:scale-[0.97]"
          : "border border-line-strong bg-transparent text-text hover:border-text hover:bg-surface active:scale-[0.97]",
    className,
  );
}

function Spinner() {
  return (
    <svg className="ring-spin h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Button(props: ButtonProps | LinkButtonProps) {
  if (props.href !== undefined) {
    const { href, children, onClick, loading, disabled, variant, size, full, className, icon } = props;
    const off = disabled || loading;
    const label = (props as { "aria-label"?: string })["aria-label"];
    const cls = styles({ variant, size, full, className, icon, off: disabled && !loading });
    const inner = (
      <>
        {loading && <Spinner />}
        {children}
      </>
    );
    if (off) {
      return (
        <span role="link" aria-disabled="true" aria-busy={loading || undefined} aria-label={label} data-testid={props["data-testid"]} className={clsx(cls, loading && "cursor-progress")}>
          {inner}
        </span>
      );
    }
    return (
      <Link href={href} onClick={onClick} aria-label={label} className={cls} data-testid={props["data-testid"]}>
        {inner}
      </Link>
    );
  }
  const { variant, size, loading, full, className, children, disabled, icon, type = "button", ...rest } = props;
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(styles({ variant, size, full, icon, className, off: disabled && !loading }), loading && "cursor-progress")}
    >
      {loading && <Spinner />}
      {icon ? children : <span>{children}</span>}
    </button>
  );
}
