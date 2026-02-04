export default async (request) => {
  const symbols = ['GC=F', 'SI=F', 'CADUSD=X']
  
  try {
    const results = await Promise.all(
      symbols.map(async (symbol) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`
        const response = await fetch(url)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        return {
          symbol,
          price: data?.chart?.result?.[0]?.meta?.regularMarketPrice
        }
      })
    )
    
    const prices = {}
    for (const r of results) {
      prices[r.symbol] = r.price
    }
    
    return new Response(JSON.stringify({ success: true, prices }), {
      headers: { 
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    })
  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { 
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    })
  }
}
