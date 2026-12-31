import { defineConfig } from 'astro/config';

const siteUrl = process.env.SITE_URL || 'https://info.zenoska.example';

export default defineConfig({
  site: siteUrl,
  output: 'static',
});
