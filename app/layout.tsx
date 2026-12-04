import type { Metadata, Viewport } from "next";
import { Syne, DM_Sans, Fraunces } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast-provider";
import { SiteFooter } from "@/components/site-footer";
import { SuppressInstallPrompt } from "@/components/suppress-install-prompt";
import "@/styles/globals.css";

const syne = Syne({
  subsets: ["latin"],
  variable: "--font-syne",
  display: "swap"
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-dm-sans",
  display: "swap"
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  weight: ["500", "600", "700"],
  display: "swap"
});

export const metadata: Metadata = {
  title: "Songarr",
  description: "Music discovery and request management for Lidarr",
  appleWebApp: { capable: true, title: "Songarr", statusBarStyle: "default" }
};

// viewportFit "cover" lets the phone tab bar reach behind the home indicator (it pads by safe-area-inset-bottom)
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#faf9f7"
};

export default async function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className={`${syne.variable} ${dmSans.variable} ${fraunces.variable}`}>
        <SuppressInstallPrompt />
        <ToastProvider>
          <div className="relative flex min-h-screen flex-col text-text">
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[9999] focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-[var(--btn-primary-text)] focus:shadow-lg"
            >
              Skip to main content
            </a>

            <div className="flex-1">{children}</div>
            <SiteFooter />
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}
