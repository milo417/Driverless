import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://driverless.click"),
  title: "Driverless · 鼠标设置",
  description: "连接鼠标，调整当前 DPI，查看设备回读结果。",
  icons: {
    icon: "/favicon.svg?v=20260907-brand2",
    shortcut: "/favicon.svg?v=20260907-brand2",
  },
};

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
