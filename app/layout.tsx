import type { Metadata } from "next";
import { metadataBaseFor } from "@/lib/site-origin";
import "./globals.css";

// Read per request: absolute URLs only on the production server, relative
// (the serving origin) everywhere else.
export function generateMetadata(): Metadata {
  const metadataBase = metadataBaseFor(typeof process === "undefined" ? {} : process.env);
  return {
    ...(metadataBase ? { metadataBase } : {}),
    title: "Driverless / 鼠标兼容性工作台",
    description: "在浏览器中识别鼠标、体验 DPI 与按键配置，查询设备兼容性资料。",
    icons: {
      icon: "/favicon.svg?v=20260907-brand2",
      shortcut: "/favicon.svg?v=20260907-brand2",
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
