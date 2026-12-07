"use client";

// Shared modal shell implementing FINORA's proven layout contract:
//
//   DialogContent — flex column, overflow-hidden, p-0, gap-0.
//   ┌──────────────────────────────────────────────┐
//   │  HEADER (row 1: auto) — icon, title, desc    │
//   │ ──────────────────────────────────────────── │
//   │  BODY (row 2: minmax(0,1fr)) ← scrolls       │
//   ├──────────────────────────────────────────────┤
//   │  FOOTER (row 3: auto) — always visible       │
//   └──────────────────────────────────────────────┘
//
// The body is the ONLY vertically scrolling area, the footer is grid-pinned
// (never scrolls away, clears the mobile safe area), and focus keep-visible
// keeps inputs above the mobile keyboard. Every new FINORA modal uses this so
// no modal can ever overlap, clip, or paint outside its bounds.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function ModalShell({
  open,
  onOpenChange,
  icon,
  iconClassName,
  title,
  description,
  children,
  submitLabel,
  submitIcon,
  submitDisabled,
  pending = false,
  pendingLabel = "Saving…",
  onSubmit,
  cancelLabel = "Cancel",
  footerExtra,
  formNoValidate = true,
  size = "md",
  submitVariant = "default",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  icon: ReactNode;
  iconClassName: string;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  submitLabel: ReactNode;
  submitIcon?: ReactNode;
  submitDisabled?: boolean;
  pending?: boolean;
  pendingLabel?: string;
  onSubmit: () => void;
  cancelLabel?: string;
  footerExtra?: ReactNode;
  formNoValidate?: boolean;
  size?: "md" | "lg";
  /** "default" keeps the teal primary action; "destructive" renders the
   *  submit button in red for irreversible/dangerous confirmations. */
  submitVariant?: "default" | "destructive";
}) {
  const keepVisible = (e: React.FocusEvent<HTMLElement>) => {
    window.setTimeout(() => e.target?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex w-full flex-col gap-0 overflow-hidden p-0 max-h-[92dvh] sm:max-h-[90vh] lg:max-h-[85vh]",
          size === "md" ? "sm:w-[480px] sm:max-w-[480px]" : "sm:w-[560px] sm:max-w-[560px]"
        )}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          noValidate={formNoValidate}
          className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto]"
        >
          {/* ── Row 1: Header ── */}
          <DialogHeader className="border-b border-border/70 px-4 pt-4 pb-3.5 text-left sm:px-6 sm:pt-6 sm:pb-4">
            <DialogTitle className="flex items-center gap-2.5 pr-8 text-base sm:text-lg">
              <span className={cn("flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border", iconClassName)}>
                {icon}
              </span>
              {title}
            </DialogTitle>
            {description ? <DialogDescription className="mt-1 text-xs leading-relaxed sm:mt-1.5">{description}</DialogDescription> : null}
          </DialogHeader>

          {/* ── Row 2: scrollable body ── */}
          <div className="relative min-h-0">
            <div className="h-full space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4 sm:space-y-5 sm:px-6 sm:py-5" onFocus={keepVisible}>
              {children}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background via-background/80 to-transparent"
            />
          </div>

          {/* ── Row 3: pinned footer ── */}
          <div
            className={cn(
              "gap-2.5 border-t border-border/70 bg-background px-4 py-3.5 sm:px-6 sm:py-4 max-md:pb-[calc(0.875rem+env(safe-area-inset-bottom))]",
              footerExtra
                ? "flex flex-wrap items-center justify-end"
                : "grid grid-cols-2 sm:flex sm:items-center sm:justify-end"
            )}
          >
            {footerExtra}
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={pending}
              className={!footerExtra ? "w-full max-sm:border max-sm:border-border/70 max-sm:bg-muted/30 sm:w-auto" : undefined}
            >
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              disabled={submitDisabled || pending}
              className={cn(
                "font-semibold sm:min-w-32",
                !footerExtra && "w-full sm:w-auto",
                submitVariant === "destructive" &&
                  "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/30"
              )}
            >
              {pending ? (
                <><Loader2 size={14} className="mr-1.5 animate-spin" /> {pendingLabel}</>
              ) : (
                <>{submitIcon ? <span className="mr-1.5 inline-flex">{submitIcon}</span> : null}{submitLabel}</>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
