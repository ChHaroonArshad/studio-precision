import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { BrowserLifecycle } from "@/components/pwa/browser-lifecycle";
import "./globals.css";

const manrope = localFont({
  src: "../assets/fonts/Manrope-variable.ttf",
  variable: "--font-studio-sans",
  weight: "200 800",
  display: "swap",
});

const instrumentSerif = localFont({
  src: [
    { path: "../assets/fonts/InstrumentSerif-Regular.ttf", weight: "400", style: "normal" },
    { path: "../assets/fonts/InstrumentSerif-Italic.ttf", weight: "400", style: "italic" },
  ],
  variable: "--font-studio-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Studio Precision | Gym Operations",
    template: "%s | Studio Precision",
  },
  description: "A refined operations workspace for modern fitness studios.",
  icons: { apple: "/pwa/studio-192.png" },
};

export const viewport: Viewport = { themeColor: "#293f35", viewportFit: "cover" };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${manrope.variable} ${instrumentSerif.variable}`}>
      <body><BrowserLifecycle />{children}</body>
    </html>
  );
}
