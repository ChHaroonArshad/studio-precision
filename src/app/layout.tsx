import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Manrope } from "next/font/google";
import { BrowserLifecycle } from "@/components/pwa/browser-lifecycle";
import "./globals.css";

const manrope = Manrope({
  variable: "--font-studio-sans",
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-studio-display",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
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
