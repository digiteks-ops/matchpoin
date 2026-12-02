import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 font-display text-xs font-semibold tracking-[0.04em] transition-colors focus:outline-none focus:ring-2 focus:ring-ball focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-ink text-white",
        tennis: "border-transparent bg-ball text-ink font-bold",
        secondary: "border-line bg-court text-ink",
        outline: "border-line text-ink",
        success: "border-transparent bg-emerald-50 text-win",
        destructive: "border-transparent bg-rose-50 text-danger",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
