import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { ChartAgent } from './agent/ChartAgent.js';
import { DuckDBService } from './services/DuckDBService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('__dirname:', __dirname);
console.log('__filename:', __filename);
console.log('CWD:', process.cwd());

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(process.cwd(), 'public')));

const duckDBService = new DuckDBService();
const chartAgent = new ChartAgent(duckDBService);

app.post('/api/query', async (req, res) => {
  try {
    const { naturalLanguageQuery } = req.body;
    
    if (!naturalLanguageQuery) {
      return res.status(400).json({ error: 'naturalLanguageQuery is required' });
    }

    const result = await chartAgent.processQuery(naturalLanguageQuery);
    
    res.json({
      success: true,
      vegaLiteSpec: result.vegaLiteSpec,
      data: result.data,
      interpretation: result.interpretation,
      sql: result.sql
    });
  } catch (error) {
    console.error('Error processing query:', error);
    res.status(500).json({ 
      error: 'Failed to process query',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

app.get('/api/tables', async (req, res) => {
  try {
    const tables = await duckDBService.listTables();
    res.json({ tables });
  } catch (error) {
    res.status(500).json({ error: 'Failed to list tables' });
  }
});

app.get('/api/tables/:tableName/schema', async (req, res) => {
  try {
    const { tableName } = req.params;
    const schema = await duckDBService.getTableSchema(tableName);
    res.json({ tableName, schema });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get table schema' });
  }
});

async function initializeDatabase() {
  try {
    const dataPath = path.join(process.cwd(), 'data/sales.csv');
    console.log('Data path:', dataPath);
    await duckDBService.loadCSVFromFile('sales', dataPath);
    console.log('✅ Sample data loaded into DuckDB');
  } catch (error) {
    console.warn('⚠️  Warning: Could not load sample data:', error);
  }
}

app.listen(PORT, async () => {
  console.log(`🚀 NLP-to-VegaLite server running on port ${PORT}`);
  console.log(`📊 Query endpoint: http://localhost:${PORT}/api/query`);
  console.log(`📋 Tables endpoint: http://localhost:${PORT}/api/tables`);
  await initializeDatabase();
});
