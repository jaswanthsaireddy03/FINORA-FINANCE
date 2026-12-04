"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useSaveNetWorthItem } from "@/lib/hooks";
import type { NetWorthItemInfo } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFin } from "@/components/finora/shared";
import { getCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Minus, Pencil, Plus, Scale } from "lucide-react";

const ASSET_CATEGORIES = [
  { value: "INVESTMENT", label: "Investment (mutual funds, stocks, PPF…)" },
  { value: "PROPERTY", label: "Property / Gold" },
  { value: "OTHER", label: "Other Asset" },
];

const LIABILITY_CATEGORIES = [
  { value: "LOAN", label: "Loan (home, car, personal…)" },
  { value: "CREDIT_CARD", label: "Credit Card Outstanding" },
  { value: "OTHER", label: "Other Debt" },
];

const schema = z.object({
  kind: z.enum(["ASSET", "LIABILITY"]),
  category: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").max(80),
  amount: z.string().refine((v) => Number(v) >= 0 && Number.isFinite(Number(v)), "Enter a valid amount"),
  notes: z.string().max(300).optional(),
});

type FormValues = z.infer<typeof schema>;

export function NetWorthItemModal({
  open,
  onOpenChange,
  editItem,
  defaultKind = "ASSET",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editItem?: NetWorthItemInfo | null;
  defaultKind?: "ASSET" | "LIABILITY";
}) {
  const saveItem = useSaveNetWorthItem();
  const fin = useFin();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { kind: defaultKind, category: defaultKind === "ASSET" ? "INVESTMENT" : "LOAN", name: "", amount: "", notes: "" },
  });

  const kind = form.watch("kind");
  const categories = kind === "ASSET" ? ASSET_CATEGORIES : LIABILITY_CATEGORIES;

  useEffect(() => {
    if (open) {
      form.reset({
        kind: (editItem?.kind ?? defaultKind) as "ASSET" | "LIABILITY",
        category: editItem?.category ?? (defaultKind === "ASSET" ? "INVESTMENT" : "LOAN"),
        name: editItem?.name ?? "",
        amount: editItem ? String(editItem.amount) : "",
        notes: editItem?.notes ?? "",
      });
    }
  }, [open, editItem, defaultKind, form]);

  // Keep the category valid when the kind flips.
  useEffect(() => {
    const valid = categories.some((c) => c.value === form.getValues("category"));
    if (!valid) form.setValue("category", categories[0].value);
  }, [kind, categories, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveItem.mutateAsync({
        id: editItem?.id,
        kind: values.kind,
        category: values.category,
        name: values.name,
        amount: Number(values.amount || 0),
        notes: values.notes || null,
      });
      toast.success(editItem ? "Item updated — net worth recalculated." : `Added to your ${values.kind === "ASSET" ? "assets" : "liabilities"}.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the item.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      icon={<Scale size={17} />}
      iconClassName={kind === "ASSET" ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"}
      title={editItem ? "Edit Item" : "Add Asset / Liability"}
      description="Manually tracked items sit OUTSIDE your bank accounts, so nothing is double-counted in net worth."
      submitLabel={editItem ? "Save Changes" : "Add Item"}
      submitIcon={editItem ? <Pencil size={14} /> : <Plus size={14} />}
      pending={saveItem.isPending}
      onSubmit={() => void form.handleSubmit(onSubmit)()}
    >
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Item kind">
        {(["ASSET", "LIABILITY"] as const).map((k) => {
          const active = kind === k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => form.setValue("kind", k)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-all",
                k === "ASSET"
                  ? active
                    ? "border-income/60 bg-income/12 text-income shadow-md shadow-income/10"
                    : "border-border text-muted-foreground hover:border-income/40 hover:text-income"
                  : active
                    ? "border-expense/60 bg-expense/12 text-expense shadow-md shadow-expense/10"
                    : "border-border text-muted-foreground hover:border-expense/40 hover:text-expense"
              )}
            >
              {k === "ASSET" ? <Plus size={16} /> : <Minus size={16} />}
              {k === "ASSET" ? "Asset" : "Liability"}
            </button>
          );
        })}
      </div>

      <div>
        <Label htmlFor="nw-cat">Category <span className="text-destructive">*</span></Label>
        <Select value={form.watch("category")} onValueChange={(v) => form.setValue("category", v)}>
          <SelectTrigger id="nw-cat" className="mt-1.5 w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {categories.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label htmlFor="nw-name">Name <span className="text-destructive">*</span></Label>
        <Input id="nw-name" placeholder={kind === "ASSET" ? "e.g. Mutual Funds (SIP)" : "e.g. HDFC Credit Card"} className="mt-1.5" {...form.register("name")} />
        {err("name")}
      </div>

      <div>
        <Label htmlFor="nw-amount">Amount <span className="text-destructive">*</span></Label>
        <div className="relative mt-1.5">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
            {getCurrencySymbol(fin.currency)}
          </span>
          <Input id="nw-amount" inputMode="decimal" placeholder="0" className="pl-9 finora-numeric" {...form.register("amount")} />
        </div>
        {err("amount")}
        <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
          {kind === "ASSET"
            ? "Only add investments/property NOT held in your tracked bank accounts."
            : "Enter the outstanding balance you still owe."}
        </p>
      </div>

      <div>
        <Label htmlFor="nw-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Textarea id="nw-notes" rows={2} placeholder="Any additional details…" className="mt-1.5 resize-none" {...form.register("notes")} />
      </div>
    </ModalShell>
  );
}
