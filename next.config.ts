import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Prompt files are read from disk at runtime. Make sure Vercel ships them.
  outputFileTracingIncludes: {
    '/**': ['./prompts/**/*', './samples/**/*', './src/evals/*.jsonl'],
  },
  serverExternalPackages: ['pg', 'unpdf', 'pdfjs-dist'],
};

export default nextConfig;
