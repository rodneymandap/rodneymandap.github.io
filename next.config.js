/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  async rewrites() {
    const discovery = [{ source: "/.well-known/oauth-protected-resource/api/mcp", destination: "/api/mcp/oauth-protected-resource" }];
    if (process.env.NODE_ENV !== "development" || process.env.COPILOT_LOCAL_BUDGET !== "1") return discovery;
    return [...discovery, ...["auth/v1", "rest/v1"].map(path => ({
      source: `/__local_supabase/${path}/:path*`,
      destination: `http://127.0.0.1:54321/${path}/:path*`,
    }))];
  },
  webpack: (config) => {
    config.watchOptions = {
      poll: 1000,
      aggregateTimeout: 300,
    };
    return config;
  },
};

module.exports = nextConfig;
