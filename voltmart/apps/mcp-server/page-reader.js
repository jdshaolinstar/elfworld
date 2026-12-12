// Runs inside the shop page the agent has open. Returns { url, title, products } for stock_store.
(() => {
  const PRICE = /(?:[$£€¥₹]|USD|EUR|GBP|CA\$|A\$)\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|EUR|USD|GBP)/
  const tidy = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const first = (v) => (Array.isArray(v) ? v[0] : v)
  const nameOf = (v) => (typeof v === 'string' ? v : first(v)?.name)
  const products = []

  const visit = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 12) return
    if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1))
    if ([node['@type']].flat().includes('Product') && node.name) {
      const offer = first(node.offers)
      const image = first(node.image)
      products.push({
        name: node.name, price: offer?.price ?? offer?.lowPrice ?? '', currency: offer?.priceCurrency,
        image: typeof image === 'string' ? image : image?.url, url: node.url ?? offer?.url,
        category: nameOf(node.category), brand: nameOf(node.brand), description: node.description,
        rating: node.aggregateRating?.ratingValue, reviewCount: node.aggregateRating?.reviewCount,
        inStock: offer?.availability ? !/OutOfStock|SoldOut/i.test(offer.availability) : undefined,
      })
      return
    }
    Object.values(node).forEach((v) => visit(v, depth + 1))
  }
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { visit(JSON.parse(s.textContent)) } catch { /* skip broken blocks */ }
  }

  // No useful list in the page's data: look for repeated cards with a picture and a price.
  if (products.length < 4) {
    const cards = new Set()
    const heading = tidy(document.querySelector('h1')?.textContent)
    for (const el of document.querySelectorAll('body *')) {
      const own = tidy(el.textContent)
      if (own.length > 40 || !PRICE.test(own)) continue
      let card = el
      while (card && card !== document.body && !card.querySelector('img')) card = card.parentElement
      if (!card || card === document.body || cards.has(card) || card.querySelectorAll('img').length > 6) continue
      cards.add(card)
      const img = [...card.querySelectorAll('img')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
      const link = [...card.querySelectorAll('a[href]')].sort((a, b) => tidy(b.title || b.textContent).length - tidy(a.title || a.textContent).length)[0]
      const title = card.querySelector('h1,h2,h3,h4,h5,[class*="title" i],[class*="name" i]')
      const name = tidy(title?.querySelector('[title]')?.title || title?.title || title?.textContent) || tidy(img.alt) || tidy(link?.textContent)
      if (!name || PRICE.test(name)) continue
      products.push({
        name, price: own.match(PRICE)[0], url: link?.href, category: heading || undefined,
        image: img.currentSrc || img.src || img.dataset.src,
        inStock: /out of stock|sold out/i.test(card.textContent) ? false : undefined,
      })
    }
  }
  return { url: location.href, title: document.title, products: products.slice(0, 300) }
})()
