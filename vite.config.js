import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { esc, injectHead, plainText, sitemapXml } from './src/seo/render.js'
import { categoryPath, productPath } from './src/utils/seo.js'
import { SITE_URL } from './src/utils/siteInfo.js'
import { SITEMAP_STATIC, STATIC_ROUTES } from './src/seo/routes.js'

// After the build, write dist/<route>/index.html for each static public page with its own
// title, canonical, Open Graph tags, JSON-LD and crawlable text. Vercel serves these before any rewrite.
function prerenderStatic() {
  let outDir = 'dist'
  return {
    name: 'bazaar-prerender-static',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir },
    writeBundle() {
      const shell = readFileSync(join(outDir, 'index.html'), 'utf8')
      // Pristine copy for SPA-only routes and the render function (index.html itself becomes the home page).
      writeFileSync(join(outDir, 'app-shell.html'), shell)
      for (const r of STATIC_ROUTES) {
        const out = injectHead(shell, { ...r, robots: r.noindex ? 'noindex, nofollow' : undefined })
        if (r.path === '/') { writeFileSync(join(outDir, 'index.html'), out); continue }
        mkdirSync(join(outDir, r.path), { recursive: true })
        writeFileSync(join(outDir, r.path, 'index.html'), out)
      }

      // sitemap.xml and the Google Merchant feed come from the deploy-time catalog snapshot
      // (scripts/build-seo-data.mjs). Without a snapshot only the static pages are listed.
      let products = []
      try { products = JSON.parse(readFileSync(join(outDir, 'seo', 'catalog.json'), 'utf8')) } catch { /* no snapshot */ }
      const urls = SITEMAP_STATIC.map((r) => ({ path: r.path, priority: r.priority, changefreq: r.changefreq }))
      for (const c of new Set(products.map((p) => p.category).filter(Boolean))) urls.push({ path: categoryPath(c), priority: 0.8, changefreq: 'daily' })
      for (const p of products) urls.push({ path: productPath(p), priority: 0.7, changefreq: 'weekly' })
      writeFileSync(join(outDir, 'sitemap.xml'), sitemapXml(urls))

      if (products.length) {
        const items = products.filter((p) => p.image).map((p) => `    <item>
      <g:id>${esc(p.id)}</g:id>
      <title>${esc(String(p.name).slice(0, 150))}</title>
      <description>${esc(plainText(p.description, 4900) || p.name)}</description>
      <link>${esc(SITE_URL + productPath(p))}</link>
      <g:image_link>${esc(p.image)}</g:image_link>
      <g:availability>${Number(p.stockQuantity) > 0 ? 'in_stock' : 'out_of_stock'}</g:availability>
      <g:price>${Number(p.price).toFixed(2)} PKR</g:price>${p.salePrice && p.saleEndsAt ? `
      <g:sale_price>${Number(p.salePrice).toFixed(2)} PKR</g:sale_price>
      <g:sale_price_effective_date>${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}/${new Date(p.saleEndsAt).toISOString().replace(/\.\d+Z$/, 'Z')}</g:sale_price_effective_date>` : ''}
      <g:condition>new</g:condition>
      <g:identifier_exists>no</g:identifier_exists>
    </item>`).join('\n')
        mkdirSync(join(outDir, 'feeds'), { recursive: true })
        writeFileSync(join(outDir, 'feeds', 'google-merchant.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>Bazaar Retail</title>\n    <link>${SITE_URL}</link>\n    <description>Bazaar Retail products</description>\n${items}\n  </channel>\n</rss>\n`)
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), prerenderStatic()],
  server: {
    proxy: {
      '/api': {
        target: 'https://api.bazaarretail.com',
        changeOrigin: true,
        secure: true,
      },
    },
  },
})
