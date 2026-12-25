/** @type {import('next').NextConfig} */
const nextConfig = {
  // The dev-only Next.js badge sits on top of the Log out button, so it is turned off.
  devIndicators: false,
  // Lets a second copy run for testing without clashing with the main one.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Template files (HTML, logo, signature, fonts) are uploaded through forms; 2 MB each at most.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // On Vercel, PDFs are made with @sparticuz/chromium. It finds its compressed browser files with a
  // path built at runtime, which the bundler cannot follow, so they are listed here for the routes
  // that draw documents (pages, their server actions, and the PDF links).
  outputFileTracingIncludes: Object.fromEntries(
    ["/documents", "/documents/**", "/papers/**", "/offers/**", "/p/**", "/api/papers/**", "/api/documents/**", "/api/document-templates/**"].map((route) => [
      route,
      ["./node_modules/@sparticuz/chromium/bin/**"],
    ])
  ),
};

export default nextConfig;
