import { defineConfig } from 'astro/config';

const siteUrl = process.env.SITE_URL || 'https://oska-wiki.vercel.app';

export default defineConfig({
  site: siteUrl,
  output: 'static',
});
