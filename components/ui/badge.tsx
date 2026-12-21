import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import type { SessionStatus } from "@/types/whatsapp";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors [&_svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive: "border-transparent bg-destructive text-destructive-foreground",
        outline: "text-foreground",
        working: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
        amber: "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400",
        muted: "border-slate-500/30 bg-slate-500/10 text-slate-500 dark:text-slate-400",
        rose: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function StatusBadge({ status }: { status: SessionStatus }) {
  const label =
    status === "WORKING" ? "WORKING" :
    status === "SCAN_QR_CODE" ? "SCAN QR" :
    status;
  return (
    <Badge variant={status === "WORKING" ? "working" : status === "SCAN_QR_CODE" ? "amber" : status === "FAILED" ? "rose" : "muted"}>
      {status === "WORKING" && <span className="size-1.5 rounded-full bg-current animate-pulse" aria-hidden />}
      {label}
    </Badge>
  );
}

export { Badge, badgeVariants };
