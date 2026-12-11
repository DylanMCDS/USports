import clsx from "clsx";

export type SkeletonProps = {
  /** Tailwind sizing classes, e.g. "h-4 w-32". */
  className?: string;
  shape?: "line" | "tile" | "circle";
};

export function Skeleton({ className, shape = "line" }: SkeletonProps) {
  return (
    <div
      data-skeleton
      aria-hidden
      className={clsx(
        "skeleton",
        shape === "line" && "h-4 w-full rounded-control",
        shape === "tile" && "h-28 w-full rounded-tile",
        shape === "circle" && "h-12 w-12 rounded-full",
        className,
      )}
    />
  );
}
