"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { FinoraLogo, FinoraTagline, FinoraMotto } from "@/components/finora/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  BarChart3, Eye, EyeOff, KeyRound, LineChart, Lock, Mail, PiggyBank, ShieldCheck, Target, User2, Wallet,
} from "lucide-react";

type Mode = "signin" | "signup" | "forgot" | "reset";

const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});
const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name"),
  email: z.email("Enter a valid email address"),
  password: z.string().min(8, "Use at least 8 characters"),
  confirm: z.string(),
}).refine((d) => d.password === d.confirm, { message: "Passwords do not match", path: ["confirm"] });
const forgotSchema = z.object({ email: z.email("Enter a valid email address") });
const resetSchema = z.object({
  email: z.email("Enter a valid email address"),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
  newPassword: z.string().min(8, "Use at least 8 characters"),
  confirm: z.string(),
}).refine((d) => d.newPassword === d.confirm, { message: "Passwords do not match", path: ["confirm"] });

const FEATURES = [
  { icon: Wallet, text: "Track income and expenses" },
  { icon: PiggyBank, text: "Monitor savings and bank accounts" },
  { icon: BarChart3, text: "Understand your financial analytics" },
  { icon: Target, text: "Manage budgets and financial goals" },
  { icon: ShieldCheck, text: "Keep your financial information private" },
];

export function AuthScreen({ onAuthed }: { onAuthed: () => void }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetCodeIssued, setResetCodeIssued] = useState<string | null>(null);

  const loginForm = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  const registerForm = useForm({ resolver: zodResolver(registerSchema), defaultValues: { name: "", email: "", password: "", confirm: "" } });
  const forgotForm = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: "" } });
  const resetForm = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { email: "", code: "", newPassword: "", confirm: "" },
  });

  async function submitLogin(values: z.infer<typeof loginSchema>) {
    setBusy(true);
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify(values) });
      // Verify the session actually established before declaring success: a
      // signed-in state only counts when the server set the cookie AND the
      // browser accepted it (cross-site frames can silently drop cookies).
      const me = await api<{ user: { id: string } | null }>("/api/auth/me");
      if (!me.user) {
        throw new ApiError(
          "Signed in, but your browser blocked the session cookie. Allow cookies for this site (including in embedded preview frames) and try again.",
          401,
        );
      }
      toast.success("Welcome back!");
      onAuthed();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Sign in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitRegister(values: z.infer<typeof registerSchema>) {
    setBusy(true);
    try {
      await api("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name: values.name, email: values.email, password: values.password }),
      });
      // The account exists now, but only a verified session counts as signed in.
      const me = await api<{ user: { id: string } | null }>("/api/auth/me");
      if (!me.user) {
        setMode("signin");
        toast.info("Account created, but your browser blocked the automatic sign-in cookie. Please sign in.");
        return;
      }
      toast.success("Account created. Welcome to FINORA!");
      onAuthed();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Registration failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForgot(values: z.infer<typeof forgotSchema>) {
    setBusy(true);
    try {
      const res = await api<{ code: string | null }>("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify(values),
      });
      if (res.code) {
        setResetCodeIssued(res.code);
        resetForm.setValue("email", values.email);
        setMode("reset");
        toast.info("Reset code generated below — use it to set a new password.");
      } else {
        toast.info("If an account exists for this email, a reset code has been issued.");
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(values: z.infer<typeof resetSchema>) {
    setBusy(true);
    try {
      await api("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ email: values.email, code: values.code, newPassword: values.newPassword }),
      });
      toast.success("Password updated. You can sign in now.");
      setResetCodeIssued(null);
      setMode("signin");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Reset failed.");
    } finally {
      setBusy(false);
    }
  }

  const err = (e?: { message?: string }) =>
    e?.message ? <p className="text-xs text-destructive mt-1.5">{e.message}</p> : null;

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword((v) => !v)}
      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
      aria-label={showPassword ? "Hide password" : "Show password"}
      tabIndex={-1}
    >
      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="flex-1 grid lg:grid-cols-2">
        {/* Brand panel */}
        <div className="relative hidden lg:flex flex-col justify-between p-10 xl:p-14 finora-hero-bg overflow-hidden">
          <div className="absolute inset-0 finora-grid-pattern opacity-60" aria-hidden="true" />
          <div className="relative">
            <FinoraLogo size={44} />
            <div className="mt-4"><FinoraTagline /></div>
          </div>
          <div className="relative max-w-md">
            <h1 className="text-4xl xl:text-[2.75rem] font-bold leading-tight tracking-tight">
              Your Money. <span className="finora-gradient-text">Your Future.</span>
            </h1>
            <p className="mt-4 text-muted-foreground leading-relaxed">
              Manage your income, expenses, savings, budgets, and financial goals in one intelligent
              financial dashboard — with analytics that tell you where your money actually goes.
            </p>
            <ul className="mt-8 space-y-3.5">
              {FEATURES.map((f) => (
                <li key={f.text} className="flex items-center gap-3 text-sm">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/12 text-primary border border-primary/25">
                    <f.icon size={15} />
                  </span>
                  {f.text}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative flex items-center gap-6 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><Lock size={13} /> Secure sessions</span>
            <span className="flex items-center gap-1.5"><PiggyBank size={13} /> Savings goals</span>
            <span className="flex items-center gap-1.5"><LineChart size={13} /> Live analytics</span>
          </div>
        </div>

        {/* Form panel */}
        <div className="flex items-center justify-center p-6 sm:p-10 bg-background">
          <div className="w-full max-w-md finora-fade-up">
            <div className="lg:hidden mb-8 flex flex-col items-center gap-3">
              <FinoraLogo size={40} />
              <FinoraTagline />
            </div>

            {mode !== "forgot" && mode !== "reset" && (
              <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)} className="mb-6">
                <TabsList className="grid grid-cols-2 w-full">
                  <TabsTrigger value="signin">Sign In</TabsTrigger>
                  <TabsTrigger value="signup">Create Account</TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            {mode === "signin" && (
              <form onSubmit={loginForm.handleSubmit(submitLogin)} className="space-y-4" noValidate>
                <div>
                  <Label htmlFor="login-email">Email</Label>
                  <div className="relative mt-1.5">
                    <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="login-email" type="email" autoComplete="email" placeholder="you@example.com"
                      className="pl-9" {...loginForm.register("email")} />
                  </div>
                  {err(loginForm.formState.errors.email)}
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="login-password">Password</Label>
                    <button type="button" className="text-xs text-primary hover:underline"
                      onClick={() => { forgotForm.reset({ email: loginForm.getValues("email") }); setMode("forgot"); }}>
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1.5">
                    <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password"
                      placeholder="Your password" className="pl-9 pr-10" {...loginForm.register("password")} />
                    {passwordToggle}
                  </div>
                  {err(loginForm.formState.errors.password)}
                </div>
                <Button type="submit" className="w-full font-semibold" disabled={busy}>
                  {busy ? "Signing in…" : "Sign In"}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  New to FINORA? <button type="button" className="text-primary hover:underline" onClick={() => setMode("signup")}>Create an account</button>
                </p>
              </form>
            )}

            {mode === "signup" && (
              <form onSubmit={registerForm.handleSubmit(submitRegister)} className="space-y-4" noValidate>
                <div>
                  <Label htmlFor="reg-name">Full Name</Label>
                  <div className="relative mt-1.5">
                    <User2 size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="reg-name" autoComplete="name" placeholder="Your name" className="pl-9"
                      {...registerForm.register("name")} />
                  </div>
                  {err(registerForm.formState.errors.name)}
                </div>
                <div>
                  <Label htmlFor="reg-email">Email</Label>
                  <div className="relative mt-1.5">
                    <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="reg-email" type="email" autoComplete="email" placeholder="you@example.com" className="pl-9"
                      {...registerForm.register("email")} />
                  </div>
                  {err(registerForm.formState.errors.email)}
                </div>
                <div>
                  <Label htmlFor="reg-password">Password</Label>
                  <div className="relative mt-1.5">
                    <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="reg-password" type={showPassword ? "text" : "password"} autoComplete="new-password"
                      placeholder="At least 8 characters" className="pl-9 pr-10" {...registerForm.register("password")} />
                    {passwordToggle}
                  </div>
                  {err(registerForm.formState.errors.password)}
                </div>
                <div>
                  <Label htmlFor="reg-confirm">Confirm Password</Label>
                  <div className="relative mt-1.5">
                    <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="reg-confirm" type={showPassword ? "text" : "password"} autoComplete="new-password"
                      placeholder="Repeat your password" className="pl-9" {...registerForm.register("confirm")} />
                  </div>
                  {err(registerForm.formState.errors.confirm)}
                </div>
                <Button type="submit" className="w-full font-semibold" disabled={busy}>
                  {busy ? "Creating account…" : "Create Account"}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  Already have an account? <button type="button" className="text-primary hover:underline" onClick={() => setMode("signin")}>Sign in</button>
                </p>
              </form>
            )}

            {mode === "forgot" && (
              <form onSubmit={forgotForm.handleSubmit(submitForgot)} className="space-y-4" noValidate>
                <div className="rounded-xl border border-primary/25 bg-primary/8 p-4 text-sm">
                  <p className="flex items-center gap-2 font-medium text-primary"><KeyRound size={15} /> Reset your password</p>
                  <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                    Enter your account email. We&apos;ll issue a 6-digit reset code you can use to set a new password.
                  </p>
                </div>
                <div>
                  <Label htmlFor="forgot-email">Email</Label>
                  <div className="relative mt-1.5">
                    <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input id="forgot-email" type="email" placeholder="you@example.com" className="pl-9"
                      {...forgotForm.register("email")} />
                  </div>
                  {err(forgotForm.formState.errors.email)}
                </div>
                <Button type="submit" className="w-full font-semibold" disabled={busy}>
                  {busy ? "Generating code…" : "Send Reset Code"}
                </Button>
                <button type="button" className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setMode("signin")}>Back to sign in</button>
              </form>
            )}

            {mode === "reset" && (
              <form onSubmit={resetForm.handleSubmit(submitReset)} className="space-y-4" noValidate>
                {resetCodeIssued && (
                  <div className="rounded-xl border border-savings/30 bg-savings/10 p-4">
                    <p className="text-xs font-medium text-savings">Your reset code</p>
                    <p className="mt-1 text-2xl font-bold finora-numeric tracking-[0.3em] text-savings">{resetCodeIssued}</p>
                    <p className="mt-1.5 text-[0.7rem] text-muted-foreground">
                      In production this code is emailed to you. Here it is shown directly so you can complete the flow.
                    </p>
                  </div>
                )}
                <div>
                  <Label htmlFor="reset-email">Email</Label>
                  <Input id="reset-email" type="email" className="mt-1.5" {...resetForm.register("email")} />
                  {err(resetForm.formState.errors.email)}
                </div>
                <div>
                  <Label htmlFor="reset-code">Reset Code</Label>
                  <Input id="reset-code" inputMode="numeric" maxLength={6} placeholder="6-digit code" className="mt-1.5 finora-numeric tracking-widest"
                    {...resetForm.register("code")} />
                  {err(resetForm.formState.errors.code)}
                </div>
                <div>
                  <Label htmlFor="reset-password">New Password</Label>
                  <div className="relative mt-1.5">
                    <Input id="reset-password" type={showPassword ? "text" : "password"} autoComplete="new-password"
                      placeholder="At least 8 characters" className="pr-10" {...resetForm.register("newPassword")} />
                    {passwordToggle}
                  </div>
                  {err(resetForm.formState.errors.newPassword)}
                </div>
                <div>
                  <Label htmlFor="reset-confirm">Confirm New Password</Label>
                  <Input id="reset-confirm" type={showPassword ? "text" : "password"} autoComplete="new-password" className="mt-1.5"
                    {...resetForm.register("confirm")} />
                  {err(resetForm.formState.errors.confirm)}
                </div>
                <Button type="submit" className="w-full font-semibold" disabled={busy}>
                  {busy ? "Updating…" : "Set New Password"}
                </Button>
                <button type="button" className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setMode("signin")}>Back to sign in</button>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="border-t border-border/70 py-4 px-6 text-center text-xs text-muted-foreground bg-background">
        <span className="font-semibold text-foreground/80">FINORA</span> — Finance Made Smarter.
        <span className="mx-2 text-border" aria-hidden="true">·</span>
        <FinoraMotto />
        <span className="mx-2 text-border" aria-hidden="true">·</span>
        <span>Private, per-user financial data</span>
      </footer>
    </div>
  );
}
