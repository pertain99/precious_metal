import { useState, useEffect, useCallback } from 'react'

const OZ_TO_GRAM = 31.1035

const DEFAULT_PRICES = {
  gold: { usd: 2850, cad: 3990 },
  silver: { usd: 32, cad: 44.8 }
}

const STORAGE_KEYS = {
  transactions: 'pm-transactions',
  prices: 'pm-prices',
  lastUpdate: 'pm-lastUpdate'
}

const storage = {
  get: (key, defaultValue) => {
    try {
      const item = localStorage.getItem(key)
      return item ? JSON.parse(item) : defaultValue
    } catch {
      return defaultValue
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }
}

// Fetch prices via our own Netlify function (no CORS issues)
async function fetchAllPrices() {
  const response = await fetch('/.netlify/functions/prices', { 
    signal: AbortSignal.timeout(15000) 
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const data = await response.json()
  if (!data.success) throw new Error(data.error || 'Unknown error')
  return data.prices
}

function App() {
  const [transactions, setTransactions] = useState(() => storage.get(STORAGE_KEYS.transactions, []))
  const [prices, setPrices] = useState(() => storage.get(STORAGE_KEYS.prices, DEFAULT_PRICES))
  const [currency, setCurrency] = useState('cad')
  const [unit, setUnit] = useState('oz')
  const [loading, setLoading] = useState(false)
  const [lastUpdate, setLastUpdate] = useState(() => {
    const saved = storage.get(STORAGE_KEYS.lastUpdate, null)
    return saved ? new Date(saved) : null
  })
  const [error, setError] = useState(null)
  const [showManual, setShowManual] = useState(false)
  const [manualInput, setManualInput] = useState({ gold: '', silver: '', rate: '1.40' })
  const [newTx, setNewTx] = useState({
    type: 'buy',
    metal: 'gold',
    weight: '',
    unit: 'oz',
    price: '',
    priceCurrency: 'cad',
    date: new Date().toISOString().split('T')[0]
  })

  useEffect(() => {
    storage.set(STORAGE_KEYS.transactions, transactions)
  }, [transactions])

  const fetchPrices = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const prices = await fetchAllPrices()
      const goldPrice = prices['GC=F']
      const silverPrice = prices['SI=F']
      const fxRate = prices['CADUSD=X']
      
      const usdToCad = 1 / (fxRate || 0.714)
      const newPrices = {
        gold: { usd: goldPrice, cad: goldPrice * usdToCad },
        silver: { usd: silverPrice, cad: silverPrice * usdToCad }
      }
      
      setPrices(newPrices)
      storage.set(STORAGE_KEYS.prices, newPrices)
      
      const now = new Date()
      setLastUpdate(now)
      storage.set(STORAGE_KEYS.lastUpdate, now.toISOString())
      setError(null)
    } catch (err) {
      console.error('Price fetch error:', err)
      setError('获取价格失败，请手动输入 / Failed to fetch prices')
    } finally {
      setLoading(false)
    }
  }, [])

  const applyManualPrices = () => {
    const gold = parseFloat(manualInput.gold)
    const silver = parseFloat(manualInput.silver)
    const rate = parseFloat(manualInput.rate) || 1.4
    
    if (gold > 0 && silver > 0) {
      const newPrices = {
        gold: { usd: gold, cad: gold * rate },
        silver: { usd: silver, cad: silver * rate }
      }
      setPrices(newPrices)
      storage.set(STORAGE_KEYS.prices, newPrices)
      
      const now = new Date()
      setLastUpdate(now)
      storage.set(STORAGE_KEYS.lastUpdate, now.toISOString())
      setShowManual(false)
      setError(null)
    }
  }

  const exportData = () => {
    const data = {
      version: 1,
      exportDate: new Date().toISOString(),
      transactions
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `precious-metals-${new Date().toISOString().split('T')[0]}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const importData = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    
    const reader = new FileReader()
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result)
        if (data.transactions && Array.isArray(data.transactions)) {
          setTransactions(data.transactions)
          storage.set(STORAGE_KEYS.transactions, data.transactions)
          alert(`导入成功！共 ${data.transactions.length} 条记录`)
        } else {
          alert('无效的文件格式')
        }
      } catch {
        alert('导入失败，请检查文件格式')
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  // Calculate holdings
  const holdings = transactions.reduce((acc, tx) => {
    const ozWeight = tx.unit === 'g' ? tx.weight / OZ_TO_GRAM : tx.weight
    acc[tx.metal] += tx.type === 'buy' ? ozWeight : -ozWeight
    return acc
  }, { gold: 0, silver: 0 })

  // Calculate costs
  const costs = transactions.reduce((acc, tx) => {
    let priceInCurrency = tx.price
    if (tx.priceCurrency && tx.priceCurrency !== currency) {
      const conversionRate = prices.gold[currency] / prices.gold[tx.priceCurrency]
      priceInCurrency = tx.price * conversionRate
    }
    const ozWeight = tx.unit === 'g' ? tx.weight / OZ_TO_GRAM : tx.weight
    if (tx.type === 'buy') {
      acc[tx.metal].cost += priceInCurrency
      acc[tx.metal].oz += ozWeight
    } else {
      acc[tx.metal].cost -= priceInCurrency
      acc[tx.metal].oz -= ozWeight
    }
    return acc
  }, { gold: { cost: 0, oz: 0 }, silver: { cost: 0, oz: 0 } })

  const fmt = {
    weight: (oz) => `${(unit === 'g' ? oz * OZ_TO_GRAM : oz).toFixed(unit === 'g' ? 1 : 3)} ${unit}`,
    money: (val) => `${currency.toUpperCase()} $${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }

  const goldValue = holdings.gold * prices.gold[currency]
  const silverValue = holdings.silver * prices.silver[currency]
  const totalValue = goldValue + silverValue

  const goldCost = costs.gold.cost
  const silverCost = costs.silver.cost
  const totalCost = goldCost + silverCost

  const pnl = {
    gold: goldValue - goldCost,
    silver: silverValue - silverCost,
    total: totalValue - totalCost
  }

  const pnlPct = {
    gold: goldCost > 0 ? (pnl.gold / goldCost) * 100 : 0,
    silver: silverCost > 0 ? (pnl.silver / silverCost) * 100 : 0,
    total: totalCost > 0 ? (pnl.total / totalCost) * 100 : 0
  }

  const avgCost = {
    gold: costs.gold.oz > 0 ? goldCost / costs.gold.oz : 0,
    silver: costs.silver.oz > 0 ? silverCost / costs.silver.oz : 0
  }

  const addTransaction = () => {
    if (!newTx.weight || !newTx.price) return
    setTransactions([...transactions, { ...newTx, weight: +newTx.weight, price: +newTx.price, id: Date.now() }])
    setNewTx(prev => ({ ...prev, weight: '', price: '' }))
  }

  const deleteTransaction = (id) => setTransactions(transactions.filter(tx => tx.id !== id))

  const PnLDisplay = ({ value, pct }) => (
    <span className={value >= 0 ? 'text-green-400' : 'text-red-400'}>
      {value >= 0 ? '▲' : '▼'} {fmt.money(Math.abs(value))} ({pct >= 0 ? '+' : ''}{pct.toFixed(2)}%)
    </span>
  )

  const Toggle = ({ value, setValue, options }) => (
    <div className="flex gap-1">
      {options.map(([val, label]) => (
        <button
          key={val}
          onClick={() => setValue(val)}
          className={`px-2 py-1 rounded text-sm ${value === val ? 'bg-yellow-600' : 'bg-gray-700 hover:bg-gray-600'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100 p-4">
      <div className="max-w-2xl mx-auto space-y-5">
        
        {/* Header */}
        <div className="text-center">
          <h1 className="text-2xl font-bold text-yellow-500">贵金属持仓追踪</h1>
          <p className="text-gray-400 text-sm">Precious Metals Portfolio Tracker</p>
        </div>

        {/* Toggles */}
        <div className="flex justify-center gap-6 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-gray-400">货币:</span>
            <Toggle value={currency} setValue={setCurrency} options={[['cad', 'CAD'], ['usd', 'USD']]} />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-400">重量:</span>
            <Toggle value={unit} setValue={setUnit} options={[['oz', 'oz'], ['g', 'g']]} />
          </div>
        </div>

        {/* Spot Prices */}
        <div className="bg-gray-800 rounded-lg p-4">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-sm text-gray-400">
              实时金价 Spot Prices ({currency.toUpperCase()}/oz)
              <span className="text-xs ml-2 text-blue-400">via Yahoo Finance</span>
            </h2>
            <div className="flex gap-2">
              <button onClick={() => setShowManual(!showManual)} className="px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded text-sm">
                ✏️
              </button>
              <button onClick={fetchPrices} disabled={loading} className="px-3 py-1 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-600 rounded text-sm flex items-center gap-1">
                {loading ? <span className="animate-spin">⟳</span> : '🔄'} 更新
              </button>
            </div>
          </div>
          
          {error && <p className="text-yellow-400 text-sm mb-2">{error}</p>}
          
          {showManual && (
            <div className="mb-4 p-3 bg-gray-700 rounded space-y-2">
              <p className="text-xs text-gray-400">手动输入 USD/oz:</p>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  placeholder="Gold 2850"
                  value={manualInput.gold}
                  onChange={(e) => setManualInput({ ...manualInput, gold: e.target.value })}
                  className="bg-gray-600 rounded p-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Silver 32"
                  value={manualInput.silver}
                  onChange={(e) => setManualInput({ ...manualInput, silver: e.target.value })}
                  className="bg-gray-600 rounded p-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="USD/CAD 1.40"
                  value={manualInput.rate}
                  onChange={(e) => setManualInput({ ...manualInput, rate: e.target.value })}
                  className="bg-gray-600 rounded p-2 text-sm"
                />
              </div>
              <button onClick={applyManualPrices} className="w-full bg-green-600 hover:bg-green-500 rounded p-2 text-sm">
                应用 Apply
              </button>
            </div>
          )}
          
          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center gap-2">
              <span className="text-yellow-400">🥇 黄金:</span>
              <span className="font-mono text-lg">${prices.gold[currency].toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-300">🥈 白银:</span>
              <span className="font-mono text-lg">${prices.silver[currency].toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            </div>
          </div>
          
          {lastUpdate && <p className="text-xs text-gray-500 mt-2">更新: {lastUpdate.toLocaleString()}</p>}
        </div>

        {/* Holdings */}
        <div className="bg-gray-800 rounded-lg p-4">
          <h2 className="text-sm text-gray-400 mb-3">持仓总览 Holdings</h2>
          
          {/* Gold */}
          <div className="p-3 bg-gray-700 rounded mb-3">
            <div className="flex justify-between mb-2">
              <div>
                <span className="text-yellow-400 font-medium">🥇 黄金 Gold</span>
                <div className="text-sm text-gray-400">{fmt.weight(holdings.gold)}</div>
              </div>
              <div className="font-mono text-lg">{fmt.money(goldValue)}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm border-t border-gray-600 pt-2">
              <div><span className="text-gray-400">成本:</span> <span className="font-mono">{fmt.money(goldCost)}</span></div>
              <div><span className="text-gray-400">均价:</span> <span className="font-mono">{fmt.money(avgCost.gold)}/oz</span></div>
              <div className="col-span-2"><span className="text-gray-400">盈亏:</span> <PnLDisplay value={pnl.gold} pct={pnlPct.gold} /></div>
            </div>
          </div>

          {/* Silver */}
          <div className="p-3 bg-gray-700 rounded mb-3">
            <div className="flex justify-between mb-2">
              <div>
                <span className="text-gray-300 font-medium">🥈 白银 Silver</span>
                <div className="text-sm text-gray-400">{fmt.weight(holdings.silver)}</div>
              </div>
              <div className="font-mono text-lg">{fmt.money(silverValue)}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm border-t border-gray-600 pt-2">
              <div><span className="text-gray-400">成本:</span> <span className="font-mono">{fmt.money(silverCost)}</span></div>
              <div><span className="text-gray-400">均价:</span> <span className="font-mono">{fmt.money(avgCost.silver)}/oz</span></div>
              <div className="col-span-2"><span className="text-gray-400">盈亏:</span> <PnLDisplay value={pnl.silver} pct={pnlPct.silver} /></div>
            </div>
          </div>

          {/* Total */}
          <div className="border-t border-gray-600 pt-3">
            <div className="flex justify-between items-center mb-2">
              <span className="font-medium">总价值 Total</span>
              <span className="text-2xl font-mono text-yellow-500">{fmt.money(totalValue)}</span>
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div><span className="text-gray-400">总成本:</span> <span className="font-mono">{fmt.money(totalCost)}</span></div>
              <div><span className="text-gray-400">总盈亏:</span> <PnLDisplay value={pnl.total} pct={pnlPct.total} /></div>
            </div>
          </div>
        </div>

        {/* Add Transaction */}
        <div className="bg-gray-800 rounded-lg p-4">
          <h2 className="text-sm text-gray-400 mb-3">添加交易 Add Transaction</h2>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <select value={newTx.type} onChange={(e) => setNewTx({ ...newTx, type: e.target.value })} className="bg-gray-700 rounded p-2">
              <option value="buy">买入 Buy</option>
              <option value="sell">卖出 Sell</option>
            </select>
            <select value={newTx.metal} onChange={(e) => setNewTx({ ...newTx, metal: e.target.value })} className="bg-gray-700 rounded p-2">
              <option value="gold">🥇 黄金</option>
              <option value="silver">🥈 白银</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2 mb-2">
            <input type="number" placeholder="重量" value={newTx.weight} onChange={(e) => setNewTx({ ...newTx, weight: e.target.value })} className="bg-gray-700 rounded p-2" />
            <select value={newTx.unit} onChange={(e) => setNewTx({ ...newTx, unit: e.target.value })} className="bg-gray-700 rounded p-2">
              <option value="oz">oz</option>
              <option value="g">g</option>
            </select>
            <input type="date" value={newTx.date} onChange={(e) => setNewTx({ ...newTx, date: e.target.value })} className="bg-gray-700 rounded p-2" />
          </div>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input type="number" placeholder="总价" value={newTx.price} onChange={(e) => setNewTx({ ...newTx, price: e.target.value })} className="bg-gray-700 rounded p-2" />
            <select value={newTx.priceCurrency} onChange={(e) => setNewTx({ ...newTx, priceCurrency: e.target.value })} className="bg-gray-700 rounded p-2">
              <option value="cad">CAD</option>
              <option value="usd">USD</option>
            </select>
          </div>
          <button onClick={addTransaction} className="w-full bg-yellow-600 hover:bg-yellow-500 rounded p-2 font-medium">
            {newTx.type === 'buy' ? '添加买入' : '添加卖出'}
          </button>
        </div>

        {/* Transaction History */}
        {transactions.length > 0 && (
          <div className="bg-gray-800 rounded-lg p-4">
            <div className="flex justify-between items-center mb-2">
              <h2 className="text-sm text-gray-400">交易记录 ({transactions.length})</h2>
              <button onClick={() => setTransactions([])} className="text-xs text-red-400">清空</button>
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {[...transactions].reverse().map((tx) => (
                <div key={tx.id} className="flex justify-between items-center p-2 bg-gray-700 rounded text-sm">
                  <div className="flex items-center gap-2">
                    <span className={tx.type === 'buy' ? 'text-green-400' : 'text-red-400'}>{tx.type === 'buy' ? '▲' : '▼'}</span>
                    <span>{tx.metal === 'gold' ? '🥇' : '🥈'}</span>
                    <span>{tx.weight} {tx.unit}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">{tx.priceCurrency?.toUpperCase() || 'CAD'} ${tx.price}</span>
                    <span className="text-gray-500 text-xs">{tx.date}</span>
                    <button onClick={() => deleteTransaction(tx.id)} className="text-red-400">✕</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Backup */}
        <div className="bg-gray-800 rounded-lg p-4">
          <h2 className="text-sm text-gray-400 mb-3">数据备份 Backup</h2>
          <div className="flex gap-2">
            <button onClick={exportData} className="flex-1 bg-green-600 hover:bg-green-500 rounded p-2 text-sm">📤 导出 Export</button>
            <label className="flex-1">
              <span className="block w-full bg-blue-600 hover:bg-blue-500 rounded p-2 text-sm text-center cursor-pointer">📥 导入 Import</span>
              <input type="file" accept=".json" onChange={importData} className="hidden" />
            </label>
          </div>
          <p className="text-xs text-gray-500 mt-2">导出 JSON 文件备份交易记录，换设备时可导入恢复</p>
        </div>

        <p className="text-center text-xs text-gray-500">数据来源: Yahoo Finance (GC=F, SI=F)</p>
      </div>
    </div>
  )
}

export default App
