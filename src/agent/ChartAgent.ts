import { DuckDBService } from '../services/DuckDBService.js';
import axios from 'axios';

export interface ChartResult {
  vegaLiteSpec: any;
  data: any[];
  interpretation: string;
  sql: string;
}

export class ChartAgent {
  constructor(private duckDB: DuckDBService) {}

  async processQuery(query: string): Promise<ChartResult> {
    const tables = await this.duckDB.listTables();
    const tableName = tables.length > 0 ? tables[0] : 'sales';

    const tableSchema = await this.duckDB.getTableSchema(tableName);
    let interpretation = await this.interpretQueryWithLLM(query, tableSchema);

    const sql = this.generateSQL(interpretation);
    const data = await this.duckDB.query(sql);
    const vegaLiteSpec = this.generateVegaLite(interpretation, data, tableSchema);

    return {
      vegaLiteSpec,
      data,
      interpretation: interpretation.description,
      sql
    };
  }

  private async interpretQueryWithLLM(query: string, tableSchema: any): Promise<any> {
    const columns = tableSchema.map((col: any) => col.name);
    const columnsStr = columns.join(', ');

    const numericColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(amount|count|quantity|sales|price|value|total|sum)/i) ||
        col.type === 'DOUBLE' || col.type === 'INTEGER' || col.type === 'BIGINT'
      )
      .map((col: any) => col.name);

    const dateColumns = tableSchema
      .filter((col: any) => col.name.match(/(date|time|month|year|day)/i))
      .map((col: any) => col.name);

    const categoricalColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(region|category|type|name|product|status|state)/i) ||
        col.type === 'VARCHAR' || col.type === 'TEXT'
      )
      .map((col: any) => col.name);

    const systemPrompt = `You are an expert data visualization interpreter. Analyze the natural language query and determine appropriate chart parameters.

Available table schema:
${JSON.stringify(tableSchema, null, 2)}

Column types detected:
- Numeric columns: ${numericColumns.join(', ') || 'none'}
- Date columns: ${dateColumns.join(', ') || 'none'}
- Categorical columns: ${categoricalColumns.join(', ') || 'none'}

CRITICAL Aggregation Rules:
1. BAR/AREA/LINE charts with categorical X-axis + numeric Y-axis → MUST include aggregation: 'sum' (for totals/amounts) or 'avg' (for averages)
2. PIE charts → MUST include aggregation: 'sum' to show proportions correctly
3. SCATTER plots → NO aggregation needed (show raw data points)
4. HISTOGRAMS → Use 'count' aggregation automatically
5. LINE charts with date X-axis for trends → typically use 'sum' (for totals over time) or 'avg'

IMPORTANT: Multi-dimension Grouping Rules:
- If query says "for each year", "for each month", "by year and region", "across regions and years" → GROUP BY BOTH fields
- For LINE charts comparing across groups: first categorical field becomes X-axis, second becomes color encoding
- Extract year/month from date field when time-based grouping is needed (use DATE_PART(year, date) or EXTRACT(YEAR FROM date) for DuckDB)
- Example: "compare sales by region for each year" → GROUP BY year, region (X=year, color=region, Y=SUM(sales))
- Example: "sales by region across years" → GROUP BY year, region (X=year, color=region, Y=SUM(sales))
- When multiple GROUP BY fields are detected, use the first for X-axis in encoding, second for color field

Return your interpretation as JSON with these fields:
{
  "chartType": "bar|line|pie|scatter|area|histogram",
  "table": "table name",
  "xField": "column for x-axis",
  "yField": "column for y-axis",
  "colorField": "column for color encoding (optional)",
  "aggregation": "sum|avg|count|max|min (REQUIRED for bar/area/line/pie with numeric Y field)",
  "description": "brief description of what chart will show"
}

Examples with proper aggregation:
- "Create a bar chart showing sales by region" → {"chartType":"bar","table":null,"xField":"region","yField":"sales","aggregation":"sum","description":"Bar chart of total sales by region"}
- "Total sales by category" → {"chartType":"bar","table":null,"xField":"category","yField":"sales","aggregation":"sum","description":"Bar chart of total sales by category"}
- "Average quantity by region" → {"chartType":"bar","table":null,"xField":"region","yField":"quantity","aggregation":"avg","description":"Bar chart of average quantity by region"}
- "Show me a line chart of sales by date" → {"chartType":"line","table":null,"xField":"date","yField":"sales","aggregation":"sum","description":"Line chart of sales over time"}
- "Sales trends over time" → {"chartType":"line","table":null,"xField":"date","yField":"sales","aggregation":"sum","description":"Line chart showing sales trends"}
- "What is the distribution of sales by region?" → {"chartType":"bar","table":null,"xField":"region","yField":"sales","aggregation":"sum","description":"Bar chart of sales distribution by region"}
- "Create a pie chart of sales" → {"chartType":"pie","table":null,"xField":"category","yField":"sales","aggregation":"sum","description":"Pie chart of sales distribution"}
- "Plot quantity vs sales" → {"chartType":"scatter","table":null,"xField":"quantity","yField":"sales","aggregation":null,"description":"Scatter plot of quantity vs sales"}
- "Show me a histogram of quantities" → {"chartType":"histogram","table":null,"xField":"quantity","yField":null,"aggregation":"count","description":"Histogram of quantity distribution"}
- "use line chart to compare sales by region for each year" → {"chartType":"line","table":null,"xField":"year","yField":"sales","aggregation":"sum","colorField":"region","description":"Line chart comparing sales by region across years"}
- "sales by region for each year" → {"chartType":"line","table":null,"xField":"year","yField":"sales","aggregation":"sum","colorField":"region","description":"Line chart of sales by region over years"}
- "compare total sales across regions and years" → {"chartType":"line","table":null,"xField":"year","yField":"sales","aggregation":"sum","colorField":"region","description":"Line chart of total sales comparison by region across years"}

IMPORTANT:
- Return ONLY JSON, no markdown formatting, no additional text
- For bar/line/area/pie charts with numeric yField, ALWAYS include an aggregation field
- Only set aggregation to null for scatter or histograms`;

    const userPrompt = `User Query: "${query}"`;

    try {
      const response = await this.callZhipuDirectly(systemPrompt, userPrompt);
      const interpretation = this.parseLLMResponse(response);

      if (!interpretation.chartType) {
        interpretation.chartType = 'bar';
      }

      if (!interpretation.description) {
        interpretation.description = `Generating ${interpretation.chartType} chart`;
      }

      return interpretation;
      } catch (error) {
      console.error('LLM interpretation failed, using fallback:', error);

      console.log('Error details:', error);
      return this.getFallbackInterpretation(query, tableSchema);
    }
  }
  }

  private async callZhipuDirectly(systemPrompt: string, userPrompt: string): Promise<string> {
    const response = await axios.post(
      'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      {
        model: 'glm-4',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: 1000
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer 66e5e9188e8a44718308df1eed687020.vuPY9lqnpNCArmSm'
        }
      }
    );

    if (response.status === 429) {
      console.warn('Zhipu API rate limit reached (429), using enhanced fallback');
      throw new Error('API_RATE_LIMIT');
    }

    return response.data.choices[0]?.message?.content || '';
  }

  private parseLLMResponse(response: string): any {
    try {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        console.error('No JSON found in LLM response');
        return {};
      }

      const parsed = JSON.parse(jsonMatch[0]);

      console.log('LLM Response Parsed:', parsed);

      return {
        chartType: parsed.chartType || 'bar',
        table: parsed.table || null,
        xField: parsed.xField || null,
        yField: parsed.yField || null,
        colorField: parsed.colorField || null,
        aggregation: parsed.aggregation || null,
        description: parsed.description || ''
      };
    } catch (error) {
      console.error('Failed to parse LLM JSON response:', error);
      return {};
    }
  }

  private getFallbackInterpretation(query: string, tableSchema: any): any {
    const lowerQuery = query.toLowerCase();
    let chartType = 'bar';
    let aggregation = null;

    const hasByPhrase = /\bby\s+(\w+)/i.test(query);
    const hasOfPhrase = /\bof\s+\s+(?!by)(\w+)/i.test(query);

    let xField: string | null = null;
    let yField: string | null = null;

    const byMatch = query.match(/by\s+(\w+)/i);
    const ofMatch = query.match(/\bof\s+\s+(?!by)(\w+)/i);

    if (byMatch) {
      xField = byMatch[1].toLowerCase();
    }

    if (ofMatch) {
      yField = ofMatch[1].toLowerCase();
    }

    if (lowerQuery.includes('line') || lowerQuery.includes('trend')) {
      chartType = 'line';
    } else if (lowerQuery.includes('pie')) {
      chartType = 'pie';
    } else if (lowerQuery.includes('scatter')) {
      chartType = 'scatter';
    } else if (lowerQuery.includes('area')) {
      chartType = 'area';
    } else if (lowerQuery.includes('histogram')) {
      chartType = 'histogram';
    } else if (lowerQuery.includes('distribution') && !hasByPhrase) {
      chartType = 'histogram';
    }

    if (lowerQuery.includes('sum') || lowerQuery.includes('total')) {
      aggregation = 'sum';
    } else if (lowerQuery.includes('average') || lowerQuery.includes('avg') || lowerQuery.includes('mean')) {
      aggregation = 'avg';
    } else if (lowerQuery.includes('count')) {
      aggregation = 'count';
    } else if (lowerQuery.includes('max')) {
      aggregation = 'max';
    } else if (lowerQuery.includes('min')) {
      aggregation = 'min';
    }

    const numericColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(amount|count|quantity|sales|price|value|total|sum)/i) ||
        col.type === 'DOUBLE' || col.type === 'INTEGER' || col.type === 'BIGINT'
      )
      .map((col: any) => col.name);

    const dateColumns = tableSchema
      .filter((col: any) => col.name.match(/(date|time|month|year|day)/i))
      .map((col: any) => col.name);

    const categoricalColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(region|category|type|name|product|status|state)/i) ||
        col.type === 'VARCHAR' || col.type === 'TEXT'
      )
      .map((col: any) => col.name);

    const allColumns = tableSchema.map((col: any) => col.name);

    if (!xField || !yField) {
      if (chartType === 'line' || chartType === 'area') {
        if (!xField) xField = dateColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      } else if (chartType === 'pie') {
        if (!xField) xField = categoricalColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      } else if (chartType === 'scatter') {
        if (!xField) xField = numericColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[1] || numericColumns[0] || allColumns[1];
      } else if (chartType === 'histogram') {
        if (!xField) xField = numericColumns[0] || allColumns[0];
        yField = null;
      } else {
        if (!xField) xField = categoricalColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      }
    }

    const xFieldIsCategorical = xField && categoricalColumns.includes(xField);
    const yFieldIsNumeric = yField && numericColumns.includes(yField);

    if (!aggregation) {
      if (chartType === 'pie' && yFieldIsNumeric) {
        aggregation = 'sum';
      } else if ((chartType === 'bar' || chartType === 'area' || chartType === 'line') && xFieldIsCategorical && yFieldIsNumeric) {
        aggregation = 'sum';
      } else if (chartType === 'histogram') {
        aggregation = 'count';
      }
    }

    return {
      chartType,
      table: null,
      xField,
      yField,
      colorField: null,
      aggregation,
      description: `Generating ${chartType} chart from available data (using smart column detection)`
    };
  }

  private getEnhancedFallback(query: string, tableSchema: any): any {
    const lowerQuery = query.toLowerCase();
    let chartType = 'bar';
    let aggregation = null;
    let colorField: string | null = null;

    const hasByPhrase = /\bby\s+(\w+)/i.test(query);
    const hasOfPhrase = /\bof\s+\s+(?!by)(\w+)/i.test(query);

    let xField: string | null = null;
    let yField: string | null = null;

    const byMatch = query.match(/by\s+(\w+)/i);
    const ofMatch = query.match(/\bof\s+\s+(?!by)(\w+)/i);

    if (byMatch) {
      xField = byMatch[1].toLowerCase();
    }

    if (ofMatch) {
      yField = ofMatch[1].toLowerCase();
    }

    if (lowerQuery.includes('line') || lowerQuery.includes('trend')) {
      chartType = 'line';
    } else if (lowerQuery.includes('pie')) {
      chartType = 'pie';
    } else if (lowerQuery.includes('scatter')) {
      chartType = 'scatter';
    } else if (lowerQuery.includes('area')) {
      chartType = 'area';
    } else if (lowerQuery.includes('histogram')) {
      chartType = 'histogram';
    } else if (lowerQuery.includes('distribution') && !hasByPhrase) {
      chartType = 'histogram';
    }

    const hasForPhrase = /\bfor\s+(each|every)/i.test(query);
    const hasAcrossPhrase = /\bacross\s+(\w+)\s+and\s+(\w+)/i.test(query);
    const hasEachPhrase = /\bfor\s+(each|every)\s+(\w+)/i.test(query);
    const hasComparePhrase = /\bcompare\s+(\w+)/s+by\s+(\w+)/i.test(query);

    if ((hasForPhrase && hasEachPhrase) || hasAcrossPhrase || hasComparePhrase) && lowerQuery.includes('year')) {
      const yearMatch = query.match(/\b(?:for|across)\s*(?:each|every)\s+(\w+)/i);
      if (yearMatch) {
        const yearField = yearMatch[1].toLowerCase();
        if (['year', 'month', 'date', 'time'].includes(yearField) || yearField === 'year') {
          xField = yearField;
          if (yearField === 'year') {
            const dateColumn = tableSchema.find((col: any) => col.name === 'date');
            if (dateColumn) {
              colorField = byMatch ? byMatch[1].toLowerCase() : null;
            }
          }
        }
      }
    }

    if (lowerQuery.includes('sum') || lowerQuery.includes('total')) {
      aggregation = 'sum';
    } else if (lowerQuery.includes('average') || lowerQuery.includes('avg') || lowerQuery.includes('mean')) {
      aggregation = 'avg';
    } else if (lowerQuery.includes('count')) {
      aggregation = 'count';
    } else if (lowerQuery.includes('max')) {
      aggregation = 'max';
    } else if (lowerQuery.includes('min')) {
      aggregation = 'min';
    }

    const numericColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(amount|count|quantity|sales|price|value|total|sum)/i) ||
        col.type === 'DOUBLE' || col.type === 'INTEGER' || col.type === 'BIGINT'
      )
      .map((col: any) => col.name);

    const dateColumns = tableSchema
      .filter((col: any) => col.name.match(/(date|time|month|year|day)/i))
      .map((col: any) => col.name);

    const categoricalColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(region|category|type|name|product|status|state)/i) ||
        col.type === 'VARCHAR' || col.type === 'TEXT'
      )
      .map((col: any) => col.name);

    const allColumns = tableSchema.map((col: any) => col.name);

    if (!xField || !yField) {
      if (chartType === 'line' || chartType === 'area') {
        if (!xField) xField = dateColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      } else if (chartType === 'pie') {
        if (!xField) xField = categoricalColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      } else if (chartType === 'scatter') {
        if (!xField) xField = numericColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[1] || numericColumns[0] || allColumns[1];
      } else if (chartType === 'histogram') {
        if (!xField) xField = numericColumns[0] || allColumns[0];
        yField = null;
      } else {
        if (!xField) xField = categoricalColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      }
    }

    const xFieldIsCategorical = xField && categoricalColumns.includes(xField);
    const yFieldIsNumeric = yField && numericColumns.includes(yField);

    if (!aggregation) {
      if (chartType === 'pie' && yFieldIsNumeric) {
        aggregation = 'sum';
      } else if ((chartType === 'bar' || chartType === 'area' || chartType === 'line') && xFieldIsCategorical && yFieldIsNumeric) {
        aggregation = 'sum';
      } else if (chartType === 'histogram') {
        aggregation = 'count';
      }
    }

    return {
      chartType,
      table: null,
      xField,
      yField,
      colorField,
      aggregation,
      description: `Generating ${chartType} chart from available data (using enhanced multi-dimensional detection)`
    };
  }

  private getEnhancedFallback(query: string, tableSchema: any): any {
    const lowerQuery = query.toLowerCase();
    let chartType = 'bar'
    let aggregation = null;
    let colorField: string | null = null;

    const hasByPhrase = /\bby\s+(\w+)/i.test(query);
    const hasOfPhrase = /\bof\s+\s+(?!by)(\w+)/i.test(query);

    let xField: string | null = null;
    let yField: string | null = null;

    const byMatch = query.match(/by\s+(\w+)/i);
    const ofMatch = query.match(/\bof\s+\s+(?!by)(\w+)/i);

    if (byMatch) {
      xField = byMatch[1].toLowerCase();
    }

    if (ofMatch) {
      yField = ofMatch[1].toLowerCase();
    }

    if (lowerQuery.includes('line') || lowerQuery.includes('trend')) {
      chartType = 'line',
    } else if (lowerQuery.includes('pie')) {
      chartType = 'pie',
    } else if (lowerQuery.includes('scatter')) {
      chartType = 'scatter',
    } else if (lowerQuery.includes('area')) {
      chartType = 'area',
    } else if (lowerQuery.includes('histogram')) {
      chartType = 'histogram',
    } else if (lowerQuery.includes('distribution') && !hasByPhrase) {
      chartType = 'histogram',
    }

    const hasForPhrase = /\bfor\s+(each|every)/i.test(query);
    const hasAcrossPhrase = /\bacross\s+(\w+)\s+and\s+(\w+)/i.test(query);
    const hasEachPhrase = /\bfor\s+(each|every)\s+(\w+)/i.test(query);
    const hasComparePhrase = /\bcompare\s+(\w+)\s+by\s+(\w+)/i.test(query);

    if ((hasForPhrase && hasEachPhrase) || hasAcrossPhrase || hasComparePhrase) && lowerQuery.includes('year')) {
      const yearMatch = query.match(/\b(?:for|across)\s*(?:each|every)\s+(\w+)/i);
      if (yearMatch) {
        const yearField = yearMatch[1].toLowerCase();
        if (['year', 'month', 'date', 'time'].includes(yearField) || yearField === 'year') {
          xField = yearField;
          if (yearField === 'year') {
            const dateColumn = tableSchema.find((col: any) => col.name === 'date');
            if (dateColumn) {
              colorField = byMatch ? byMatch[1].toLowerCase() : null;
            }
          }
        }
      }
    }
    if (lowerQuery.includes('sum') || lowerQuery.includes('total')) {
      aggregation = 'sum',
    } else if (lowerQuery.includes('average') || lowerQuery.includes('avg') || lowerQuery.includes('mean')) {
      aggregation = 'avg',
    } else if (lowerQuery.includes('count')) {
      aggregation = 'count',
    } else if (lowerQuery.includes('max')) {
      aggregation = 'max',
    } else if (lowerQuery.includes('min')) {
      aggregation = 'min',
    }
    const numericColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(amount|count|quantity|sales|price|value|total|sum)/i) ||
        col.type === 'DOUBLE' || col.type === 'INTEGER' || col.type === 'BIGINT')
      )
      .map((col: any) => col.name);


    const dateColumns = tableSchema
      .filter((col: any) => col.name.match(/(date|time|month|year|day)/i))
      .map((col: any) => col.name);


    const categoricalColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(region|category|type|name|product|status|state)/i) ||
        col.type === 'VARCHAR') || col.type === 'TEXT')
      )
      .map((col: any) => col.name);


    const allColumns = tableSchema.map((col: any) => col.name);

    if (!xField || !yField) {
      if (chartType === 'line') || chartType === 'area') {
        if (!xField) xField = dateColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      } else if (chartType === 'pie') {
        if (!xField) xField = categoricalColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      } else if (chartType === 'scatter') {
        if (!xField) xField = numericColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[1] || numericColumns[0] || allColumns[1];
      } else if (chartType === 'histogram') {
        if (!xField) xField = numericColumns[0] || allColumns[0];
        yField = null;
      } else {
        if (!xField) xField = categoricalColumns[0] || allColumns[0];
        if (!yField) yField = numericColumns[0] || allColumns[1];
      }
    }
    const xFieldIsCategorical = xField && categoricalColumns.includes(xField);
    const yFieldIsNumeric = yField && numericColumns.includes(yField);

    if (!aggregation) {
      if (chartType === 'pie') && yFieldIsNumeric) {
        aggregation = 'sum',
      } else if ((chartType === 'bar') || chartType === 'area') || chartType === 'line') && xFieldIsCategorical && yFieldIsNumeric) {
        aggregation = 'sum',
      } else if (chartType === 'histogram') {
        aggregation = 'count',
      }
    }
    return {
      chartType,
      table: null,
      xField,
      yField,
      colorField,
      aggregation,
      description: `Generating ${chartType} chart from available data (using enhanced multi-dimensional detection)`
    };
  private generateSQL(interpretation: any): string {
    let sql = '';
    const { table, xField, yField, aggregation, colorField } = interpretation;
    const tableName = table || 'sales';

    const aggFunc = aggregation === 'avg' ? 'AVG' :
                    aggregation === 'count' ? 'COUNT' :
                    aggregation === 'max' ? 'MAX' :
                    aggregation === 'min' ? 'MIN' :
                    aggregation === 'sum' ? 'SUM' : null;

    const xFieldIsDate = xField && (xField.toLowerCase().includes('date') || xField.toLowerCase().includes('time') || xField.toLowerCase().includes('year') || xField.toLowerCase().includes('month') || xField.toLowerCase().includes('day'));
    const needsYearExtraction = xFieldIsDate && sql.includes('GROUP BY') && sql.includes('STRFTIME');

    let groupByClause = '';
    if (xField && yField && aggFunc) {
      if (needsYearExtraction) {
        groupByClause = `STRFTIME(${xField}, '%Y'), ${xField}`;
      } else {
        groupByClause = xField;
      }
    } else if (xField) {
      groupByClause = xField;
    }

    if (xField && yField && aggFunc) {
      sql = `SELECT ${groupByClause}, ${aggFunc}(${yField}) as ${yField}_${aggregation} FROM ${tableName} GROUP BY ${groupByClause}`;
    } else if (xField && yField) {
      sql = `SELECT ${groupByClause}, ${yField} FROM ${tableName}`;
    } else if (xField) {
      sql = `SELECT ${groupByClause}, COUNT(*) as count FROM ${tableName} GROUP BY ${groupByClause}`;
    } else if (yField) {
      sql = `SELECT ${yField} FROM ${tableName}`;
    } else {
      sql = `SELECT * FROM ${tableName}`;
    }

    if (colorField) {
      const existingGroupBy = groupByClause ? groupByClause : xField;
      sql = sql.replace('SELECT ', `SELECT ${colorField}, `);
      if (existingGroupBy) {
        sql = sql.replace(/GROUP BY.*/, `GROUP BY ${existingGroupBy}, ${colorField}`);
      } else {
        sql += ` GROUP BY ${colorField}`;
      }
    }

    return sql;
  }

  private generateVegaLite(interpretation: any, data: any[], tableSchema: any): any {
    const { chartType, xField, yField, colorField, aggregation } = interpretation;
    const columns = data.length > 0 ? Object.keys(data[0]) : [];

    const aggSuffix = aggregation ? `_${aggregation}` : '';
    const actualXField = xField || (columns.length > 0 ? columns[0] : 'x');
    const actualYField = yField ? yField + aggSuffix : (columns.length > 1 ? columns[1] : columns[0]);

    const dateColumns = tableSchema
      .filter((col: any) => col.name.match(/(date|time|month|year|day)/i))
      .map((col: any) => col.name);

    const categoricalColumns = tableSchema
      .filter((col: any) =>
        col.name.match(/(region|category|type|name|product|status|state)/i) ||
        col.type === 'VARCHAR' || col.type === 'TEXT'
      )
      .map((col: any) => col.name);

    let actualColorField = colorField;
    let encoding: any = {};
    let mark: string = 'bar';

    const multiDimensional = chartType === 'line' || chartType === 'area';
    if (multiDimensional && !actualColorField && actualXField !== actualYField) {
      const firstDimensional = dateColumns.includes(actualXField) || categoricalColumns.includes(actualXField);
      const secondDimensional = dateColumns.includes(actualYField) || categoricalColumns.includes(actualYField);
      if (firstDimensional && secondDimensional) {
        actualColorField = actualYField;
      }
    }

    switch (chartType) {
      case 'line':
        mark = 'line';
        encoding = {
          x: { field: actualXField, type: this.inferType(data, actualXField) },
          y: { field: actualYField, type: this.inferType(data, actualYField) }
        };
        break;
      case 'scatter':
        mark = 'circle';
        encoding = {
          x: { field: actualXField, type: this.inferType(data, actualXField) },
          y: { field: actualYField, type: this.inferType(data, actualYField) }
        };
        break;
      case 'pie':
        mark = 'arc';
        encoding = {
          theta: { field: actualYField, type: 'quantitative' },
          color: { field: actualXField, type: 'nominal' }
        };
        break;
      case 'area':
        mark = 'area';
        encoding = {
          x: { field: actualXField, type: this.inferType(data, actualXField) },
          y: { field: actualYField, type: this.inferType(data, actualYField) }
        };
        break;
      case 'histogram':
        mark = 'bar';
        encoding = {
          x: { field: actualXField, bin: true, type: 'quantitative' },
          y: { aggregate: 'count', type: 'quantitative' }
        };
        break;
      default:
        mark = 'bar';
        encoding = {
          x: { field: actualXField, type: this.inferType(data, actualXField) },
          y: { field: actualYField, type: this.inferType(data, actualYField) }
        };
    }

    if (actualColorField && chartType !== 'pie') {
      encoding.color = { field: actualColorField, type: this.inferType(data, actualColorField) };
    }

    return {
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      data: { values: data },
      mark,
      encoding,
      title: `${chartType.charAt(0).toUpperCase() + chartType.slice(1)} Chart`
    };
  }

  private inferType(data: any[], field: string): string {
    if (data.length === 0) return 'nominal';

    const value = data[0][field];
    if (typeof value === 'number') return 'quantitative';
    if (this.isDate(value)) return 'temporal';
    return 'nominal';
  }

  private isDate(value: any): boolean {
    if (value instanceof Date) return true;
    if (typeof value === 'string') {
      return !isNaN(Date.parse(value));
    }
    return false;
  }
}
