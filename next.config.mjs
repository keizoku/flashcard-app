/** @type {import('next').NextConfig} */
const nextConfig = {
  // 語のリスト（data/）は実行中に fs で読むので、Vercel などに公開するときのファイルに必ず含める
  outputFileTracingIncludes: { "/**": ["./data/**/*"] },
  // 許可の画面を、ほかのサイトの中に（見えないように）はめ込んで押させるいたずらを防ぐ
  async headers() {
    return [
      {
        source: "/oauth/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
