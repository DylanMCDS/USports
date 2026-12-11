"use client";

import Link from "next/link";
import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Common = {
  variant?: "primary" | "ghost";
  size?: "md" | "lg";
  loading?: boolean;
  full?: boolean;
  children: ReactNode;
  className?: string;
};

export type ButtonProps = Common &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Common> & { href?: undefined };
export type LinkButtonProps = Common & { href: string; onClick?: () => void; "data-testid"?: string };

function styles({ variant = "primary", size = "md", full, disabled, className }: Omit<Common, "children"> & { disabled?: boolean }) {
  return clsx(
    "relative inline-flex select-none items-center justify-center gap-2 rounded-control font-bold",
    "transition-[transform,background-color,color,box-shadow] duration-[160ms] ease-[cubic-bezier(.2,.8,.2,1)]",
    size === "md" ? "min-h-12 px-6 text-body" : "min-h-14 px-8 text-lead",
    full && "w-full",
    disabled
      ? "cursor-not-allowed bg-line text-text-2"
      : variant === "primary"
        ? "bg-accent text-accent-ink hover:bg-[color-mix(in_srgb,var(--accent)_88%,var(--glow))] active:scale-[0.97] shadow-[0_8px_28px_-8px_color-mix(in_srgb,var(--accent)_70%,transparent)]"
        : "border border-line bg-transparent text-text hover:border-text-2 hover:bg-surface active:scale-[0.97]",
    className,
  );
}

function Spinner() {
  return (
    <svg className="ring-spin h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Button(props: ButtonProps | LinkButtonProps) {
  if (props.href !== undefined) {
    const { href, children, onClick, ...rest } = props;
    return (
      <Link href={href} onClick={onClick} className={styles(rest)} data-testid={rest["data-testid"]}>
        {children}
      </Link>
    );
  }
  const { variant, size, loading, full, className, children, disabled, type = "button", ...rest } = props;
  const off = disabled || loading;
  return (
    <button
      {...rest}
      type={type}
      disabled={off}
      aria-busy={loading || undefined}
      className={clsx(styles({ variant, size, full, disabled: disabled && !loading, className }), loading && "cursor-progress")}
    >
      {loading && <Spinner />}
      <span className={clsx(loading && "opacity-90")}>{children}</span>
    </button>
  );
}
