import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "Meterline · LLM Cost Optimizer",
    template: "%s · Meterline LLM Cost Optimizer",
  },
  description:
    "Estimate your LLM API spend and find defensible savings from official list prices — deterministic math, optional plain-English intake, no login required.",
  applicationName: "Meterline LLM Cost Optimizer",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: "/favicon.ico",
  },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    siteName: "Meterline LLM Cost Optimizer",
    title: "Meterline · LLM Cost Optimizer",
    description:
      "Find the defensible savings in your LLM bill. Deterministic scenarios, official prices, visible assumptions.",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Meterline · LLM Cost Optimizer",
    description:
      "Find the defensible savings in your LLM bill. Deterministic scenarios, official prices, visible assumptions.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b1220",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="flex min-h-screen flex-col antialiased">
        <a
          href="#main-content"
          className="sr-only z-[100] rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
