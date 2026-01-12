import initSqlJs from 'sql.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export interface ColumnInfo {
  name: string;
  type: string;
  nullable: boolean;
}

export class DuckDBService {
  private db: any;
  private SQL: any;
  private initialized: boolean = false;
  private initPromise: Promise<void> | null = null;

  private async ensureInitialized() {
    if (this.initialized) return;
    
    if (!this.initPromise) {
      this.initPromise = this.doInitialize();
    }
    
    await this.initPromise;
  }

  private async doInitialize() {
    const SQL = await initSqlJs();
    this.SQL = SQL;
    this.db = new SQL.Database();
    this.initialized = true;
  }

  constructor() {
    this.ensureInitialized();
  }

  async query(sql: string, params: any[] = []): Promise<any[]> {
    await this.ensureInitialized();
    
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    
    const results: any[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject();
      results.push(row);
    }
    
    stmt.free();
    return results;
  }

  async execute(sql: string): Promise<void> {
    await this.ensureInitialized();
    this.db.run(sql);
  }

  async listTables(): Promise<string[]> {
    const result = await this.query(`
      SELECT name FROM sqlite_master 
      WHERE type='table' AND name NOT LIKE 'sqlite_%'
    `);
    return result.map((row: any) => row.name);
  }

  async getTableSchema(tableName: string): Promise<ColumnInfo[]> {
    const result = await this.query(`PRAGMA table_info(${tableName})`);
    return result.map((row: any) => ({
      name: row.name,
      type: row.type,
      nullable: row.notnull === 0
    }));
  }

  async loadCSV(tableName: string, csvContent: string): Promise<void> {
    await this.ensureInitialized();
    
    console.log('Parsing CSV...');
    const lines = csvContent.trim().split('\n').filter(line => line.trim());
    console.log('Number of lines:', lines.length);
    
    if (lines.length === 0) return;
    
    const headers = lines[0].split(',');
    console.log('Headers:', headers);
    
    const dataRows = lines.slice(1);
    console.log('Data rows:', dataRows.length);
    
    let createSQL = `CREATE TABLE IF NOT EXISTS ${tableName} (`;
    createSQL += headers.map(h => `"${h.trim()}" TEXT`).join(', ');
    createSQL += ')';
    
    console.log('Create SQL:', createSQL);
    await this.execute(createSQL);
    
    console.log('Inserting data...');
    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      const values = row.split(',').map(v => {
        const val = v.trim();
        if (!isNaN(parseFloat(val))) {
          return val;
        }
        return `'${val.replace(/'/g, "''")}'`;
      });
      await this.execute(`INSERT INTO ${tableName} VALUES (${values.join(', ')})`);
      if (i % 10 === 0) console.log(`Inserted ${i} rows...`);
    }
    console.log('Data insertion complete');
  }

  async loadCSVFromFile(tableName: string, csvPath: string): Promise<void> {
    const fs = await import('fs');
    console.log('Loading CSV from:', csvPath);
    const csvContent = fs.readFileSync(csvPath, 'utf-8');
    console.log('CSV content length:', csvContent.length);
    console.log('First 200 chars:', csvContent.substring(0, 200));
    await this.loadCSV(tableName, csvContent);
  }

  close(): void {
    if (this.db) {
      this.db.close();
    }
  }
}
