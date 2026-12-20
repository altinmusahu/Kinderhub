import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdfkit loads its standard-font metrics with runtime requires: keep it (and swissqrbill, which
  // draws into pdfkit documents) out of the server bundle, and ship its files with the routes
  // that render invoice PDFs.
  serverExternalPackages: ["pdfkit", "swissqrbill"],
  outputFileTracingIncludes: {
    "/api/payroll/**": ["./node_modules/pdfkit/js/**"],
    "/api/billing/**": ["./node_modules/pdfkit/js/**"],
    "/api/children/**": ["./node_modules/pdfkit/js/**"],
  },
};

export default nextConfig;
