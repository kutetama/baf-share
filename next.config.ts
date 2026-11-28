import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 모든 화면이 사용자별·비공개 데이터라 Cache Components(사전 렌더·캐시)는 켜지 않는다.
  // 화보 데이터가 서버 캐시에 남지 않도록 요청마다 렌더한다.
  poweredByHeader: false,
  serverExternalPackages: ["sharp"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        // 공유 링크 토큰이 검색엔진·캐시에 남지 않게
        source: "/s/:token*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
