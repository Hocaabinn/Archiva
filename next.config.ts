import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Origin Supabase (API, Storage signed URL, Realtime) untuk CSP.
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "";
  }
})();
const supabaseWs = supabaseOrigin.replace(/^https:/, "wss:");

const csp = [
  "default-src 'self'",
  // Next.js memakai skrip inline; 'wasm-unsafe-eval' dibutuhkan OCR Tesseract.js & OpenCV.js WASM di browser; 'unsafe-eval' hanya dev (HMR).
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net${isDev ? " 'unsafe-eval'" : ""}`,
  // Pembuatan Excel besar di browser memakai web worker dari blob.
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseOrigin}`.trim(),
  "font-src 'self' data:",
  `connect-src 'self' https://cdn.jsdelivr.net ${supabaseOrigin} ${supabaseWs}`.trim(),
  // Pratinjau PDF (iframe) memakai URL bertanda waktu / blob.
  `frame-src 'self' blob: data: ${supabaseOrigin}`.trim(),
  "object-src 'self' blob: data:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Kamera dipakai untuk scan QR; fitur lain dimatikan.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  // Default 10 MB memotong unggahan. Berkas utama 25 MB + lampiran 25 MB + isian form.
  experimental: { proxyClientMaxBodySize: "55mb" },
  serverExternalPackages: ["pdfjs-dist", "tesseract.js", "@napi-rs/canvas"],
  // Berkas OCR/PDF dibaca lewat path saat runtime, jadi harus ikut saat deploy.
  outputFileTracingIncludes: {
    "/api/dokumen/ekstrak-metadata": [
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/**",
      "./node_modules/tesseract.js-core/**",
      "./node_modules/pdfjs-dist/{wasm,standard_fonts}/**",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      // Dimuat pdfjs lewat require dinamis, jadi tidak terlacak otomatis
      "./node_modules/@napi-rs/canvas/**",
      "./node_modules/@napi-rs/canvas-linux-x64-gnu/**",
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      {
        source: "/peminjaman-inaktif",
        destination: "/peminjaman",
      },
      {
        source: "/master-lokasi",
        destination: "/master-data",
      },
      {
        source: "/peminjaman-saya",
        destination: "/peminjaman",
      },
      {
        source: "/daftar-dokumen",
        destination: "/dokumen",
      },
    ];
  },
};

export default nextConfig;
