import { describe, it, expect } from 'vitest'
import { productHostRewrite, apexToApiRedirect, apexToCfoRedirect, isProductHost } from './hostRouting'

describe('productHostRewrite', () => {
  it('api host: root shows the Cashier API landing, /docs the docs', () => {
    expect(productHostRewrite('api.invoices.kz', '/', 'invoices.kz')).toBe('/cashier-api')
    expect(productHostRewrite('api.invoices.kz', '/docs', 'invoices.kz')).toBe('/kaspi-api/docs')
    expect(productHostRewrite('api.invoices.kz', '/docs/', 'invoices.kz')).toBe('/kaspi-api/docs')
  })
  it('api host: other paths pass through', () => {
    expect(productHostRewrite('api.invoices.kz', '/kaspi-api', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('api.invoices.kz', '/login', 'invoices.kz')).toBeNull()
  })
  it('other hosts are untouched', () => {
    expect(productHostRewrite('invoices.kz', '/', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('www.invoices.kz', '/', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('my.invoices.kz', '/', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('api.evil.com', '/', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('x.api.invoices.kz', '/', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('constructor.invoices.kz', '/', 'invoices.kz')).toBeNull()
  })
})

describe('kaspi host', () => {
  it('root opens the Kaspi Bot landing, other paths pass through', () => {
    expect(productHostRewrite('kaspi.invoices.kz', '/', 'invoices.kz')).toBe('/lp/kaspi')
    expect(productHostRewrite('kaspi.invoices.kz', '/kaspi-shop/orders', 'invoices.kz')).toBeNull()
  })
})

describe('agent host', () => {
  it('root opens the AI agent landing, other paths pass through', () => {
    expect(productHostRewrite('agent.invoices.kz', '/', 'invoices.kz')).toBe('/lp/agent')
    expect(productHostRewrite('agent.invoices.kz', '/ai-agent/review', 'invoices.kz')).toBeNull()
  })
})

describe('salon host', () => {
  it('root opens the salon landing; the planner path passes through', () => {
    expect(productHostRewrite('salon.invoices.kz', '/', 'invoices.kz')).toBe('/lp/salon')
    expect(productHostRewrite('salon.invoices.kz', '/planner/demo', 'invoices.kz')).toBeNull()
  })
})

describe('docs host', () => {
  it('root opens the moved Счета marketing page, other paths pass through', () => {
    expect(productHostRewrite('docs.invoices.kz', '/', 'invoices.kz')).toBe('/invoices-landing')
    expect(productHostRewrite('docs.invoices.kz', '/login', 'invoices.kz')).toBeNull()
  })
})

describe('apexToApiRedirect', () => {
  it('is off by default', () => {
    expect(apexToApiRedirect('invoices.kz', '/cashier-api', 'invoices.kz', false)).toBeNull()
  })
  it('redirects only the landing and docs on the apex when enabled', () => {
    expect(apexToApiRedirect('invoices.kz', '/cashier-api', 'invoices.kz', true)).toBe('https://api.invoices.kz/')
    expect(apexToApiRedirect('invoices.kz', '/cashier-api/', 'invoices.kz', true)).toBe('https://api.invoices.kz/')
    expect(apexToApiRedirect('invoices.kz', '/kaspi-api/docs', 'invoices.kz', true)).toBe('https://api.invoices.kz/docs')
    expect(apexToApiRedirect('invoices.kz', '/kaspi-api', 'invoices.kz', true)).toBeNull()
    expect(apexToApiRedirect('invoices.kz', '/', 'invoices.kz', true)).toBeNull()
  })
  it('never loops on the api host itself', () => {
    expect(apexToApiRedirect('api.invoices.kz', '/cashier-api', 'invoices.kz', true)).toBeNull()
  })
})

describe('isProductHost', () => {
  it('true only for product subdomains', () => {
    for (const h of ['api', 'kaspi', 'agent', 'salon', 'docs']) expect(isProductHost(`${h}.invoices.kz`, 'invoices.kz')).toBe(true)
    expect(isProductHost('invoices.kz', 'invoices.kz')).toBe(false)
    expect(isProductHost('www.invoices.kz', 'invoices.kz')).toBe(false)
    expect(isProductHost('my-salon.invoices.kz', 'invoices.kz')).toBe(false)
    expect(isProductHost('localhost', 'invoices.kz')).toBe(false)
  })
})

describe('cfo host', () => {
  it('root opens the CFO landing, cabinet paths pass through', () => {
    expect(productHostRewrite('cfo.invoices.kz', '/', 'invoices.kz')).toBe('/lp/cfo')
    expect(productHostRewrite('cfo.invoices.kz', '/cfo/overview', 'invoices.kz')).toBeNull()
    expect(isProductHost('cfo.invoices.kz', 'invoices.kz')).toBe(true)
  })
})

describe('crm host', () => {
  it('is a product host whose root and cabinet paths pass through (root is a next.config redirect)', () => {
    expect(isProductHost('crm.invoices.kz', 'invoices.kz')).toBe(true)
    expect(productHostRewrite('crm.invoices.kz', '/', 'invoices.kz')).toBeNull()
    expect(productHostRewrite('crm.invoices.kz', '/crm/desk', 'invoices.kz')).toBeNull()
  })
  it('has no apex redirect while the domain is not attached', async () => {
    const { redirectsCrossHost } = await import('./hostRouting')
    expect(redirectsCrossHost('/crm/desk', 'invoices.kz')).toBe(false)
    expect(apexToCfoRedirect('invoices.kz', '/crm/desk', '', 'invoices.kz')).toBeNull()
  })
})

describe('apexToCfoRedirect', () => {
  it('sends apex and www /cfo paths to the cfo subdomain, keeping path and query', () => {
    expect(apexToCfoRedirect('invoices.kz', '/cfo/operations', '?m=1', 'invoices.kz')).toBe('https://cfo.invoices.kz/cfo/operations?m=1')
    expect(apexToCfoRedirect('www.invoices.kz', '/cfo', '', 'invoices.kz')).toBe('https://cfo.invoices.kz/cfo')
  })
  it('leaves everything else alone', () => {
    expect(apexToCfoRedirect('invoices.kz', '/cfoo', '', 'invoices.kz')).toBeNull()
    expect(apexToCfoRedirect('invoices.kz', '/create', '', 'invoices.kz')).toBeNull()
    expect(apexToCfoRedirect('cfo.invoices.kz', '/cfo/overview', '', 'invoices.kz')).toBeNull()
    expect(apexToCfoRedirect('localhost', '/cfo/overview', '', 'invoices.kz')).toBeNull()
  })
})

describe('redirectsCrossHost / linkPrefetch', () => {
  it('отключает префетч у адресов, уходящих редиректом на другой хост', async () => {
    const { redirectsCrossHost, linkPrefetch } = await import('./hostRouting')
    expect(redirectsCrossHost('/kaspi-api/docs')).toBe(true)
    expect(redirectsCrossHost('/cashier-api/')).toBe(true)
    expect(linkPrefetch('/kaspi-api/docs')).toBe(false)
    expect(linkPrefetch('/kaspi-api')).toBeUndefined()
    expect(linkPrefetch('/kaspi-shop/orders')).toBeUndefined()
  })
  it('/cfo редиректит только с apex', async () => {
    const { redirectsCrossHost } = await import('./hostRouting')
    expect(redirectsCrossHost('/cfo/overview', 'invoices.kz')).toBe(true)
    expect(redirectsCrossHost('/cfo/overview', 'www.invoices.kz')).toBe(true)
    expect(redirectsCrossHost('/cfo/overview', 'cfo.invoices.kz')).toBe(false)
    expect(redirectsCrossHost('/cfo/overview', 'localhost')).toBe(false)
  })
})
