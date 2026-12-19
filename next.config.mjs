import { readFileSync } from 'fs';

const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8')
);

// The About page renders the README. This used to come from a custom webpack
// rule importing '*.md' as asset/source, which Next 16's default Turbopack
// builder doesn't honour (and the webpack equivalent would mean pulling in the
// deprecated raw-loader). The README is a build-time constant of a few KB, so
// inlining it the same way the version string already is keeps the default
// builder working with no extra build plugins.
const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf-8');

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: packageJson.version,
    NEXT_PUBLIC_README: readme,
  },

  output: "export",

  images: {
    unoptimized: true,
  },
};

export default nextConfig;