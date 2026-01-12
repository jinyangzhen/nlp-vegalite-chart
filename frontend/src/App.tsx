import { useState, useEffect, useRef } from 'react'
import { BarChart3, TrendingUp, PieChart, Dot, Layers, Loader2, X } from 'lucide-react'
import './App.css'

interface ChartResult {
  success: boolean
  vegaLiteSpec: any
  data: any[]
  interpretation: string
  sql: string
}

interface VegaChartProps {
  spec: any
}

function VegaChart({ spec }: VegaChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<any>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const renderChart = async () => {
      const vegaEmbed = (await import('vega-embed')).default

      if (viewRef.current) {
        viewRef.current.finalize()
        viewRef.current = null
      }

      container.innerHTML = ''

      const result = await vegaEmbed(container, spec, {
        actions: true,
        renderer: 'svg',
        defaultStyle: false
      })

      viewRef.current = result.view
    }

    renderChart()

    return () => {
      if (viewRef.current) {
        viewRef.current.finalize()
      }
    }
  }, [spec])

  return <div ref={containerRef} className="vega-chart-inner" />
}

function App() {
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ChartResult | null>(null)
  const [showData, setShowData] = useState(false)

  const examples = [
    { text: 'Create a bar chart showing sales by region', icon: <BarChart3 size={16} /> },
    { text: 'Show me a line chart of sales by date', icon: <TrendingUp size={16} /> },
    { text: 'Create a pie chart of sales distribution by category', icon: <PieChart size={16} /> },
    { text: 'Create a scatter plot of sales vs quantity', icon: <Dot size={16} /> },
    { text: 'Create an area chart of total sales by region', icon: <Layers size={16} /> }
  ]

  const generateChart = async () => {
    if (!query.trim()) {
      setError('Please enter a query')
      return
    }

    setLoading(true)
    setError(null)
    setResult(null)

    try {
      const response = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ naturalLanguageQuery: query })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.message || 'Failed to generate chart')
      }

      const data = await response.json()
      setResult(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate chart')
    } finally {
      setLoading(false)
    }
  }

  const toggleDataView = () => {
    setShowData(!showData)
  }

  return (
    <div className="app">
      <header className="header">
        <h1>🎨 NLP to Vega-Lite Chart Generator</h1>
        <p>Describe your data visualization needs in plain English</p>
      </header>

      <main className="main">
        <div className="query-section">
          <label htmlFor="query-input">Enter your query:</label>
          <div className="query-input-container">
            <input
              id="query-input"
              type="text"
              className="query-input"
              placeholder="e.g., Create a bar chart showing sales by region"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && generateChart()}
            />
            <button className="query-button" onClick={generateChart} disabled={loading}>
              {loading ? <Loader2 className="spinner" size={20} /> : 'Generate Chart'}
            </button>
          </div>

          <div className="examples">
            <h3>Try these examples:</h3>
            <div className="examples-list">
              {examples.map((example, idx) => (
                <button
                  key={idx}
                  className="example-chip"
                  onClick={() => setQuery(example.text)}
                >
                  {example.icon}
                  <span>{example.text}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div className="error">
            <button className="error-close" onClick={() => setError(null)}><X size={16} /></button>
            <h3>Error</h3>
            <p>{error}</p>
          </div>
        )}

        {result && (
          <div className="result-section">
            <div className="interpretation">
              <h3>Interpretation:</h3>
              <p>{result.interpretation}</p>
            </div>

            <div className="sql-section">
              <h3>Generated SQL:</h3>
              <pre className="sql-code">{result.sql}</pre>
            </div>

            <div className="chart-wrapper">
              <div className="chart-header">
                <h2>Generated Chart</h2>
                <button className="toggle-data-btn" onClick={toggleDataView}>
                  {showData ? 'Hide' : 'Show'} Data
                </button>
              </div>
              <div className="chart-container">
                <VegaChart spec={result.vegaLiteSpec} />
              </div>
            </div>

            {showData && (
              <div className="data-section">
                <h3>Query Data</h3>
                <div className="data-table-container">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {result.data.length > 0 && Object.keys(result.data[0]).map((key) => (
                          <th key={key}>{key}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.map((row, idx) => (
                        <tr key={idx}>
                          {Object.values(row).map((val, i) => (
                            <td key={i}>{String(val)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="footer">
        <p>Powered by DuckDB, Vega-Lite, and NLP processing</p>
      </footer>
    </div>
  )
}

export default App
