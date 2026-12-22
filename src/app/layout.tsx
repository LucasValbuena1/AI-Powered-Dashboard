import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Tiendas visibles: monitoreo histórico",
  description: "Dashboard histórico y chatbot sobre la métrica sintética de tiendas visibles, 1 al 11 de febrero de 2026.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-CO" className={`${geistSans.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
