import type { Metadata, Viewport } from "next";
import { Archivo, Gowun_Batang, IBM_Plex_Sans_KR } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const plex = IBM_Plex_Sans_KR({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-plex", display: "swap", preload: false });
const gowun = Gowun_Batang({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-gowun", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "바프공유",
  description: "바디프로필 사진을 잡지형 온라인 화보로",
  // TODO(탐색 슬라이스): 공개 화보 페이지만 색인 허용
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F0F2EE" },
    { media: "(prefers-color-scheme: dark)", color: "#101312" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko" data-scroll-behavior="smooth" className={`${archivo.variable} ${plex.variable} ${gowun.variable}`}>
      <body>{children}</body>
    </html>
  );
}
