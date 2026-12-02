import React from "react";
import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "bg-paper rounded-xl border border-line p-8 sm:p-12 text-center space-y-4 max-w-lg mx-auto",
        className
      )}
    >
      <div className="w-14 h-14 rounded-full bg-court text-slate-500 flex items-center justify-center mx-auto">
        <Icon className="w-7 h-7" />
      </div>

      <div className="space-y-1">
        <h3 className="text-lg font-bold font-heading text-ink">{title}</h3>
        <p className="text-xs sm:text-sm text-slate-500 max-w-sm mx-auto leading-relaxed">
          {description}
        </p>
      </div>

      {action && <div className="pt-2 flex justify-center gap-2">{action}</div>}
    </div>
  );
}
