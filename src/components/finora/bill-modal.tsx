"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useSaveBill } from "@/lib/hooks";
import { FREQUENCY_LABELS } from "@/lib/constants";
import type { RecurringBillInfo, Frequency } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFin } from "@/components/finora/shared";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import { Bell, CalendarDays, Pencil, Plus } from "lucide-react";

const schema = z.object({
  name: z.string().trim().min(1, "Bill name is required").max(80),
  amount: z.string().refine((v) => Number(v) > 0, "Amount must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  dueDate: z.string().min(1, "Select a due date"),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  accountId: z.string(),
  reminderDaysBefore: z.string().refine((v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 30), "0–30 days"),
  notes: z.string().max(300).optional(),
});

type FormValues = z.infer<typeof schema>;

export function BillModal({
  open,
  onOpenChange,
  editBill,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editBill?: RecurringBillInfo | null;
}) {
  const saveBill = useSaveBill();
  const fin = useFin();
  const { data: accountsData } = useAccounts();
  const accounts = (accountsData?.accounts ?? []).filter((a) => a.status === "ACTIVE");

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", amount: "", dueDate: localTodayKey(), frequency: "MONTHLY", accountId: "", reminderDaysBefore: "2", notes: "" },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: editBill?.name ?? "",
        amount: editBill ? String(editBill.amount) : "",
        dueDate: editBill ? dateKey(editBill.dueDate) : localTodayKey(),
        frequency: (editBill?.frequency ?? "MONTHLY") as Frequency,
        accountId: editBill?.accountId ?? "",
        reminderDaysBefore: String(editBill?.reminderDaysBefore ?? 2),
        notes: editBill?.notes ?? "",
      });
    }
  }, [open, editBill, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveBill.mutateAsync({
        id: editBill?.id,
        name: values.name,
        amount: Number(values.amount),
        dueDate: values.dueDate,
        frequency: values.frequency,
        accountId: values.accountId || null,
        reminderDaysBefore: Number(values.reminderDaysBefore || 0),
        notes: values.notes || null,
        ...(editBill?.isActive !== undefined ? { isActive: editBill.isActive } : {}),
      });
      toast.success(editBill ? `Bill "${values.name}" updated.` : `Bill "${values.name}" added — you'll get a reminder before it's due.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the bill.");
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
      icon={<Bell size={17} />}
      iconClassName="bg-savings/12 text-savings border-savings/25"
      title={editBill ? "Edit Bill" : "New Bill / EMI"}
      description="Track upcoming bills and EMIs with reminders. Mark them paid when the money leaves."
      submitLabel={editBill ? "Save Changes" : "Add Bill"}
      submitIcon={editBill ? <Pencil size={14} /> : <Plus size={14} />}
      pending={saveBill.isPending}
      onSubmit={() => void form.handleSubmit(onSubmit)()}
    >
      <div>
        <Label htmlFor="bill-name">Bill Name <span className="text-destructive">*</span></Label>
        <Input id="bill-name" placeholder="e.g. Electricity Bill / Bike EMI" className="mt-1.5" {...form.register("name")} />
        {err("name")}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="bill-amount">Amount <span className="text-destructive">*</span></Label>
          <div className="relative mt-1.5">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
              {getCurrencySymbol(fin.currency)}
            </span>
            <Input id="bill-amount" inputMode="decimal" placeholder="0.00" className="pl-9 finora-numeric" {...form.register("amount")} />
          </div>
          {err("amount")}
        </div>
        <div>
          <Label htmlFor="bill-freq">Frequency <span className="text-destructive">*</span></Label>
          <Select value={form.watch("frequency")} onValueChange={(v) => form.setValue("frequency", v as Frequency)}>
            <SelectTrigger id="bill-freq" className="mt-1.5 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="bill-due">Next Due Date <span className="text-destructive">*</span></Label>
          <div className="relative mt-1.5">
            <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input id="bill-due" type="date" className="pl-9" {...form.register("dueDate")} />
          </div>
          {err("dueDate")}
        </div>
        <div>
          <Label htmlFor="bill-remind">Remind Before <span className="text-muted-foreground font-normal">(days)</span></Label>
          <Input id="bill-remind" inputMode="numeric" placeholder="2" className="mt-1.5 finora-numeric" {...form.register("reminderDaysBefore")} />
          {err("reminderDaysBefore")}
        </div>
      </div>

      <div>
        <Label htmlFor="bill-acc">Linked Bank Account <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Select value={form.watch("accountId") || "none"} onValueChange={(v) => form.setValue("accountId", v === "none" ? "" : v)}>
          <SelectTrigger id="bill-acc" className="mt-1.5 w-full"><SelectValue placeholder="No linked account" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No linked account</SelectItem>
            {accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>{a.name}{a.bankName ? ` · ${a.bankName}` : ""}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">Marking the bill paid can record a real expense through this account.</p>
      </div>

      <div>
        <Label htmlFor="bill-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Textarea id="bill-notes" rows={2} placeholder="e.g. Autopay enabled…" className="mt-1.5 resize-none" {...form.register("notes")} />
      </div>
    </ModalShell>
  );
}
