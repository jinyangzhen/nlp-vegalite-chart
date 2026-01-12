# NLP to Vega-Lite Chart Generator

An agentic application that parses natural language queries and generates interactive charts using Vega-Lite declarative language, with data stored and queried from DuckDB.

## Features

- 🎯 Natural Language Processing - Describe your chart in plain English
- 📊 Multiple Chart Types - Bar, line, pie, scatter, area, and histogram charts
- 🗄️ DuckDB Integration - Fast, in-memory SQL database for data storage
- 🎨 Vega-Lite Rendering - Beautiful, interactive visualizations
- 🔄 Real-time Generation - Instant chart creation from your queries

## Quick Start

1. Install dependencies:
   ```bash
   cd nlp-vegalite-chart
   npm install
   ```

2. Start the server:
   ```bash
   npm run dev
   ```

3. Open your browser:
   ```
   http://localhost:3000
   ```

## Natural Language Query Examples

Try these queries:

- "Create a bar chart showing sales by region"
- "Show me a line chart of monthly revenue"
- "Create a scatter plot of price vs quantity"
- "Show the average sales by product"
- "Create a pie chart of sales distribution by region"
- "Display total quantity sold by category"
- "Show me max sales by product"

## API Endpoints

### POST /api/query
Process a natural language query and generate a chart.

**Request:**
```json
{
  "naturalLanguageQuery": "Create a bar chart showing sales by region"
}
```

**Response:**
```json
{
  "success": true,
  "vegaLiteSpec": { /* Vega-Lite specification */ },
  "data": [ /* Query results */ ],
  "interpretation": "Generating bar chart from table \"sales\" showing region vs sales"
}
```

### GET /api/tables
List all available tables in DuckDB.

**Response:**
```json
{
  "tables": ["sales", "products", "customers"]
}
```

### GET /api/tables/:tableName/schema
Get the schema of a specific table.

**Response:**
```json
{
  "tableName": "sales",
  "schema": [
    { "name": "date", "type": "VARCHAR", "nullable": false },
    { "name": "region", "type": "VARCHAR", "nullable": true },
    { "name": "sales", "type": "DOUBLE", "nullable": true }
  ]
}
```

## Data Loading

### Loading CSV Data

```typescript
import { DuckDBService } from './services/DuckDBService.js';

const duckDB = new DuckDBService();
await duckDB.loadCSV('sales', './data/sales.csv');
```

### Loading JSON Data

```typescript
await duckDB.loadJSON('products', './data/products.json');
```

## Chart Types Supported

- **Bar Chart** - Categorical data comparison
- **Line Chart** - Trends over time
- **Pie Chart** - Part-to-whole relationships
- **Scatter Plot** - Correlation between two variables
- **Area Chart** - Quantitative change over time
- **Histogram** - Distribution of data

## Aggregations Supported

- Sum
- Average (avg, mean)
- Count
- Max (maximum)
- Min (minimum)

## Architecture

```
┌─────────────────┐
│  Natural Language│
│     Query       │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   ChartAgent    │  - Interpret natural language
│                 │  - Generate SQL queries
└────────┬────────┘  - Create Vega-Lite specs
         │
         ▼
┌─────────────────┐
│   DuckDB        │  - Execute SQL queries
│                 │  - Store/retrieve data
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   Vega-Lite     │  - Render charts
│   Renderer      │  - Interactive UI
└─────────────────┘
```

## Development

### Build
```bash
npm run build
```

### Test
```bash
npm test
```

### Production
```bash
npm start
```

## Project Structure

```
nlp-vegalite-chart/
├── src/
│   ├── agent/
│   │   └── ChartAgent.ts       # NLP processing & chart generation
│   ├── services/
│   │   └── DuckDBService.ts    # Database operations
│   └── index.ts                # Express server
├── public/
│   └── index.html              # Frontend UI
├── data/
│   └── sales.csv               # Sample data
├── package.json
├── tsconfig.json
└── README.md
```

## Advanced Usage

### Custom Data Sources

Load your own data by extending the DuckDBService:

```typescript
const duckDB = new DuckDBService();
await duckDB.loadCSV('mydata', './path/to/data.csv');
```

### Custom Chart Configurations

Modify the `ChartAgent.generateVegaLite()` method to add custom styling:

```typescript
return {
  $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
  data: { values: data },
  mark,
  encoding,
  config: {
    background: '#ffffff',
    axis: {
      labelFontSize: 12,
      titleFontSize: 14
    }
  }
};
```

## License

MIT
