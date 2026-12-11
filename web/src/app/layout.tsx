import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ToastProvider } from "@/components/ui/Toast";
import "./globals.css";

const display = localFont({
  src: [{ path: "../../public/fonts/BigShouldersDisplay-var.woff2", weight: "100 900", style: "normal" }],
  variable: "--nf-display",
  display: "swap",
});

const body = localFont({
  src: [{ path: "../../public/fonts/Manrope-var.woff2", weight: "200 800", style: "normal" }],
  variable: "--nf-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: "USports",
  description: "Escanea el QR, conviértete en avatar, juega y recibe tu resumen.",
};

export const viewport: Viewport = {
  themeColor: "#0B0D10",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${display.variable} ${body.variable} h-full`}>
      <body className="min-h-full flex flex-col">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
