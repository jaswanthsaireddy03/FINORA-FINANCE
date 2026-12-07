"use client";

import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { api, ApiError, downloadFile } from "@/lib/api";
import { useChangePassword, useUpdateProfile, useUpdateSettings, fetchMe } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import { CURRENCIES, DATE_FORMATS, DASHBOARD_PERIODS } from "@/lib/constants";
import { formatMoney } from "@/lib/format";
import { SectionCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  BadgeIndianRupee, Bell, Camera, Database, Download, KeyRound, Lock, Mail, Moon, Palette, Save, Sun,
  Trash2, TriangleAlert, User2,
} from "lucide-react";

export function SettingsView() {
  const user = useFinoraStore((s) => s.user);
  return (
    <div className="space-y-4 sm:space-y-6 max-w-3xl">
      <ProfileSection key={user?.id ?? "none"} />
      <SecuritySection />
      <FinancialPreferencesSection />
      <AppearanceSection />
      <DataManagementSection />
    </div>
  );
}

// ---------- Profile ----------

function ProfileSection() {
  const user = useFinoraStore((s) => s.user);
  const updateProfile = useUpdateProfile();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [avatar, setAvatar] = useState<string | null>(user?.avatarUrl ?? null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickAvatar = (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Resize to a compact square avatar (keeps payload small).
        const size = 192;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const min = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, size, size);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        if (dataUrl.length > 250_000) {
          toast.error("Image too large after processing — try a simpler picture.");
          return;
        }
        setAvatar(dataUrl);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const save = async () => {
    if (name.trim().length < 2) {
      toast.error("Name must be at least 2 characters.");
      return;
    }
    try {
      await updateProfile.mutateAsync({ name: name.trim(), email: email.trim(), avatarUrl: avatar });
      toast.success("Profile updated.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update the profile.");
    }
  };

  return (
    <SectionCard icon={User2} title="Profile" description="Your identity across FINORA">
      <div className="flex flex-col sm:flex-row gap-5">
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <Avatar className="h-20 w-20 rounded-2xl border-2 border-primary/30">
              {avatar ? <AvatarImage src={avatar} alt={name} /> : null}
              <AvatarFallback className="rounded-2xl bg-primary/15 text-primary text-2xl font-bold">
                {(name || "?").split(" ").map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <button
              type="button"
              aria-label="Change profile picture"
              onClick={() => fileRef.current?.click()}
              className="absolute -bottom-1.5 -right-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground border-2 border-background shadow-md hover:bg-primary/90 transition-colors"
            >
              <Camera size={14} />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) pickAvatar(f);
                e.target.value = "";
              }}
            />
          </div>
          {avatar && (
            <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={() => setAvatar(null)}>
              Remove picture
            </button>
          )}
        </div>

        <div className="flex-1 space-y-4">
          <div>
            <Label htmlFor="settings-name">Full Name</Label>
            <Input id="settings-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="settings-email">Email</Label>
            <div className="relative mt-1.5">
              <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input id="settings-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" />
            </div>
            <p className="mt-1.5 text-[0.68rem] text-muted-foreground">Used to sign in and for account recovery.</p>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => void save()} disabled={updateProfile.isPending} className="font-medium">
              <Save size={14} className="mr-1.5" /> {updateProfile.isPending ? "Saving…" : "Save Profile"}
            </Button>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

// ---------- Security ----------

function SecuritySection() {
  const changePassword = useChangePassword();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const submit = async () => {
    if (next.length < 8) {
      toast.error("New password must be at least 8 characters.");
      return;
    }
    if (next !== confirm) {
      toast.error("New passwords do not match.");
      return;
    }
    try {
      await changePassword.mutateAsync({ currentPassword: current, newPassword: next });
      toast.success("Password changed.");
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not change the password.");
    }
  };

  return (
    <SectionCard icon={KeyRound} title="Security" description="Update your sign-in password">
      <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="cur-pass">Current Password</Label>
          <div className="relative mt-1.5">
            <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input id="cur-pass" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} className="pl-9" />
          </div>
        </div>
        <div>
          <Label htmlFor="new-pass">New Password</Label>
          <Input id="new-pass" type="password" value={next} onChange={(e) => setNext(e.target.value)} className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor="confirm-pass">Confirm New</Label>
          <Input id="confirm-pass" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="mt-1.5" />
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="outline" onClick={() => void submit()} disabled={changePassword.isPending || !current || !next}>
          <KeyRound size={14} className="mr-1.5" /> {changePassword.isPending ? "Updating…" : "Change Password"}
        </Button>
      </div>
    </SectionCard>
  );
}

// ---------- Financial preferences ----------

function FinancialPreferencesSection() {
  const settings = useFinoraStore((s) => s.settings);
  const updateSettings = useUpdateSettings();
  const fin = useFin();
  const [currency, setCurrency] = useState(settings?.currency ?? "INR");
  const [dateFormat, setDateFormat] = useState(settings?.dateFormat ?? "MMM dd, yyyy");
  const [firstDay, setFirstDay] = useState(String(settings?.firstDayOfWeek ?? 1));
  const [defaultPeriod, setDefaultPeriod] = useState(settings?.defaultPeriod ?? "thisMonth");
  const [openingBalance, setOpeningBalance] = useState(String(settings?.openingBalance ?? 0));
  const [lowBalance, setLowBalance] = useState(String(settings?.lowBalanceThreshold ?? 0));
  const [largeExpense, setLargeExpense] = useState(String(settings?.largeExpenseThreshold ?? 0));
  const [savingsDrop, setSavingsDrop] = useState(String(settings?.savingsDropPercent ?? 20));

  const dirty =
    currency !== (settings?.currency ?? "INR") ||
    dateFormat !== (settings?.dateFormat ?? "MMM dd, yyyy") ||
    firstDay !== String(settings?.firstDayOfWeek ?? 1) ||
    defaultPeriod !== (settings?.defaultPeriod ?? "thisMonth") ||
    Number(openingBalance || 0) !== (settings?.openingBalance ?? 0) ||
    Number(lowBalance || 0) !== (settings?.lowBalanceThreshold ?? 0) ||
    Number(largeExpense || 0) !== (settings?.largeExpenseThreshold ?? 0) ||
    Number(savingsDrop || 20) !== (settings?.savingsDropPercent ?? 20);

  const save = async () => {
    const ob = Number(openingBalance);
    if (!Number.isFinite(ob) || ob < 0) {
      toast.error("Opening balance must be a positive number.");
      return;
    }
    const lb = Number(lowBalance || 0);
    const le = Number(largeExpense || 0);
    const sd = Number(savingsDrop || 20);
    if (!Number.isFinite(lb) || lb < 0 || !Number.isFinite(le) || le < 0) {
      toast.error("Alert thresholds must be positive numbers (0 disables them).");
      return;
    }
    if (!Number.isFinite(sd) || sd < 1 || sd > 100) {
      toast.error("Savings-decrease alert must be between 1 and 100 percent.");
      return;
    }
    try {
      await updateSettings.mutateAsync({
        currency,
        dateFormat,
        firstDayOfWeek: Number(firstDay),
        defaultPeriod,
        openingBalance: Math.round(ob * 100) / 100,
        lowBalanceThreshold: Math.round(lb * 100) / 100,
        largeExpenseThreshold: Math.round(le * 100) / 100,
        savingsDropPercent: sd,
      });
      toast.success("Preferences saved. All views now use the new settings.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save preferences.");
    }
  };

  return (
    <SectionCard icon={BadgeIndianRupee} title="Financial Preferences" description="Currency, dates and balance defaults">
      <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2">
        <div>
          <Label>Default Currency</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.values(CURRENCIES).map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.symbol} {c.code} — {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-[0.68rem] text-muted-foreground">
            No conversion is performed — amounts keep their numeric value. Example: {formatMoney(1234.5, currency)}.
          </p>
        </div>
        <div>
          <Label>Date Format</Label>
          <Select value={dateFormat} onValueChange={setDateFormat}>
            <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
            <SelectContent>
              {DATE_FORMATS.map((f) => (
                <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>First Day of the Week</Label>
          <Select value={firstDay} onValueChange={setFirstDay}>
            <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="0">Sunday</SelectItem>
              <SelectItem value="1">Monday</SelectItem>
              <SelectItem value="6">Saturday</SelectItem>
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-[0.68rem] text-muted-foreground">Used by the financial calendar.</p>
        </div>
        <div>
          <Label>Default Dashboard Period</Label>
          <Select value={defaultPeriod} onValueChange={setDefaultPeriod}>
            <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
            <SelectContent>
              {DASHBOARD_PERIODS.map((p) => (
                <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="opening-balance">Opening Balance</Label>
          <div className="relative mt-1.5 max-w-xs">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">
              {CURRENCIES[currency]?.symbol ?? "₹"}
            </span>
            <Input
              id="opening-balance"
              inputMode="decimal"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="pl-9 finora-numeric"
            />
          </div>
          <p className="mt-1.5 text-[0.68rem] text-muted-foreground">
            Your initial balance before any FINORA transactions. Available balance = opening + all income − all expenses.
          </p>
        </div>
      </div>

      {/* Smart alert thresholds (Module 6) */}
      <div className="mt-5 border-t border-border/70 pt-5">
        <p className="text-sm font-semibold flex items-center gap-2"><Bell size={14} className="text-savings" /> Smart Alert Thresholds</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Notifications fire when these levels are crossed. 0 disables an alert.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="alert-low-balance">Low Balance Alert</Label>
            <div className="relative mt-1.5">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">
                {CURRENCIES[currency]?.symbol ?? "₹"}
              </span>
              <Input id="alert-low-balance" inputMode="decimal" value={lowBalance} onChange={(e) => setLowBalance(e.target.value)} className="pl-9 finora-numeric" />
            </div>
            <p className="mt-1 text-[0.65rem] text-muted-foreground">Warns when any account drops below this balance after an expense.</p>
          </div>
          <div>
            <Label htmlFor="alert-large-expense">Large Expense Alert</Label>
            <div className="relative mt-1.5">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">
                {CURRENCIES[currency]?.symbol ?? "₹"}
              </span>
              <Input id="alert-large-expense" inputMode="decimal" value={largeExpense} onChange={(e) => setLargeExpense(e.target.value)} className="pl-9 finora-numeric" />
            </div>
            <p className="mt-1 text-[0.65rem] text-muted-foreground">Notifies when a single expense reaches this amount.</p>
          </div>
          <div>
            <Label htmlFor="alert-savings-drop">Savings Decrease Alert</Label>
            <div className="relative mt-1.5">
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">%</span>
              <Input id="alert-savings-drop" inputMode="numeric" value={savingsDrop} onChange={(e) => setSavingsDrop(e.target.value)} className="pr-8 finora-numeric" />
            </div>
            <p className="mt-1 text-[0.65rem] text-muted-foreground">Alerts when total savings fall this far below the month's starting level.</p>
          </div>
        </div>
        <p className="mt-2.5 text-[0.65rem] text-muted-foreground">
          Savings-account spending warnings, per-account minimum balances, bill reminders and goal milestones are always on — they don't need thresholds here.
        </p>
      </div>
      <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {dirty ? <Badge variant="secondary" className="bg-savings/12 text-savings border-savings/25">Unsaved changes</Badge> : <span />}
        <Button onClick={() => void save()} disabled={updateSettings.isPending || !dirty} className="font-medium">
          <Save size={14} className="mr-1.5" /> {updateSettings.isPending ? "Saving…" : "Save Preferences"}
        </Button>
      </div>
    </SectionCard>
  );
}

// ---------- Appearance ----------

function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const updateSettings = useUpdateSettings();

  const pick = (next: "dark" | "light") => {
    setTheme(next);
    updateSettings.mutate({ theme: next }); // persist to the account as well
    toast.success(`${next === "dark" ? "Dark" : "Light"} mode enabled — preference saved.`);
  };

  return (
    <SectionCard icon={Palette} title="Appearance" description="Theme preference is saved to your account and this device">
      <div className="flex flex-col sm:flex-row gap-3.5">
        <ThemeOption active={theme === "dark"} value="dark" icon={Moon} label="Dark Mode" hint="Deep navy — the signature FINORA look" onPick={pick} />
        <ThemeOption active={theme === "light"} value="light" icon={Sun} label="Light Mode" hint="Clean and bright for daylight use" onPick={pick} />
      </div>
    </SectionCard>
  );
}

function ThemeOption({
  active, value, icon: Icon, label, hint, onPick,
}: {
  active: boolean;
  value: "dark" | "light";
  icon: typeof Moon;
  label: string;
  hint: string;
  onPick: (value: "dark" | "light") => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPick(value)}
      className={cn(
        "flex flex-1 flex-col items-start gap-3 rounded-xl border p-4 text-left transition-all",
        active ? "border-primary/60 bg-primary/8 shadow-md" : "border-border hover:border-primary/35 hover:bg-muted/40"
      )}
      aria-pressed={active}
    >
      <div className="flex w-full items-center justify-between">
        <span className={cn(
          "flex h-10 w-10 items-center justify-center rounded-xl border",
          value === "dark" ? "bg-[#0e1526] text-[#22d3ee] border-[#22d3ee33]" : "bg-white text-[#0d9488] border-[#0d948833]"
        )}>
          <Icon size={18} />
        </span>
        {active && <Badge variant="secondary" className="bg-primary/12 text-primary border-primary/25">Active</Badge>}
      </div>
      <div>
        <p className="text-sm font-semibold">{label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <span className={cn("mt-1 h-2 w-full rounded-full", value === "dark" ? "bg-[#101a2e]" : "bg-[#eef2f7]")}>
        <span className={cn("block h-2 w-2/3 rounded-full", value === "dark" ? "bg-[#16233c]" : "bg-white")} />
      </span>
    </button>
  );
}

// ---------- Data management ----------

function DataManagementSection() {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const qc = useQueryClient();

  const exportAll = () => {
    downloadFile("/api/export-all?format=json", `finora-backup-${new Date().toISOString().slice(0, 10)}.json`);
    toast.success("Full data export downloaded (JSON).");
  };
  const exportCsv = () => {
    downloadFile("/api/export-all?format=csv", `finora-transactions-${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success("Transaction history downloaded (CSV).");
  };

  const deleteAccount = async () => {
    if (confirmText !== "DELETE") {
      toast.error('Type "DELETE" to confirm account removal.');
      return;
    }
    setDeleting(true);
    try {
      await api("/api/account", { method: "DELETE", body: JSON.stringify({ password }) });
      toast.success("Account deleted. All your financial data has been removed.");
      useFinoraStore.getState().setAuth(null, null);
      useFinoraStore.setState({ view: "dashboard" });
      await qc.fetchQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 0 });
      qc.removeQueries({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] !== "me" });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete the account.");
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
      setPassword("");
      setConfirmText("");
    }
  };

  return (
    <>
      <SectionCard icon={Database} title="Data Management" description="Backups, exports and account controls">
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 p-4">
            <div>
              <p className="text-sm font-medium">Export all financial data</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Transactions, categories, budgets, goals, recurring rules and settings (JSON).</p>
            </div>
            <Button variant="outline" size="sm" onClick={exportAll} className="shrink-0">
              <Download size={14} className="mr-1.5" /> Download JSON
            </Button>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 p-4">
            <div>
              <p className="text-sm font-medium">Download transaction history</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Your complete ledger as CSV — importable elsewhere and by FINORA itself.</p>
            </div>
            <Button variant="outline" size="sm" onClick={exportCsv} className="shrink-0">
              <Download size={14} className="mr-1.5" /> Download CSV
            </Button>
          </div>

          <Separator className="my-2" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/6 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-destructive/12 text-destructive border border-destructive/25">
                <TriangleAlert size={16} />
              </span>
              <div>
                <p className="text-sm font-medium text-destructive">Delete account</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Permanently removes your profile and every transaction, budget, goal and notification. This cannot be undone.
                </p>
              </div>
            </div>
            <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)} className="shrink-0">
              <Trash2 size={14} className="mr-1.5" /> Delete Account
            </Button>
          </div>
        </div>
      </SectionCard>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto max-md:max-h-[94dvh]">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <TriangleAlert size={17} /> Delete your FINORA account?
            </DialogTitle>
            <DialogDescription>
              This permanently deletes your profile and <strong>all</strong> financial data — transactions, budgets,
              categories, goals, recurring rules and notifications. It cannot be recovered.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label htmlFor="del-pass">Confirm your password</Label>
              <Input id="del-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5" />
            </div>
            <div>
              <Label htmlFor="del-confirm">Type DELETE to confirm</Label>
              <Input
                id="del-confirm"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                className="mt-1.5"
              />
            </div>
          </div>
          <DialogFooter className="max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={deleting}>Cancel</Button>
            <Button variant="destructive" onClick={() => void deleteAccount()} disabled={deleting || !password || confirmText !== "DELETE"}>
              {deleting ? "Deleting…" : "Delete Everything"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
