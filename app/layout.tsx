import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://driverless.click"),
  title: "Driverless / 鼠标兼容性工作台",
  description: "在浏览器中识别鼠标、体验 DPI 与按键配置，查询设备兼容性资料。",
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
