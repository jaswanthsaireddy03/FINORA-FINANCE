import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/finora/providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FINORA – Finance Made Smarter.",
  description:
    "FINORA is a premium personal finance management platform. Track income, expenses, budgets, savings goals and analytics — all in one intelligent dashboard.",
  applicationName: "FINORA",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png" }],
  },
  keywords: ["finance", "budget", "expenses", "income", "savings", "FINORA"],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // maximumScale=1 stops iOS Safari's input-focus auto-zoom (pinch zoom is
  // still allowed — Apple ignores this for user gestures); combined with
  // viewport-fit=cover it keeps env(safe-area-inset-*) reporting real values
  // on notched phones, which the mobile bottom navigation depends on.
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#07131D",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
