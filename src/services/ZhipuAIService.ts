import axios from 'axios';

interface ZhipuMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ZhipuResponse {
  choices: Array<{
    message: {
      role: string;
      content: string;
    };
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export class ZhipuAIService {
  private apiKey: string;
  private baseUrl = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
  private model = 'glm-4';

  constructor(apiKey?: string) {
    this.apiKey = apiKey || process.env.ZHIPU_API_KEY || '';
    if (!this.apiKey) {
      console.warn('ZHIPU_API_KEY not set. Using opencode/glm-4.7-free model instead.');
    }
  }

  async thinkReact(
    userQuery: string,
    tableSchema: any,
    maxIterations: number = 3
  ): Promise<{ vegaLiteSpec: any; thoughts: string[] }> {
    const thoughts: string[] = [];
    
    const systemPrompt = `You are an expert data visualization assistant. Your task is to parse natural language queries into Vega-Lite chart specifications.

Available data schema:
${JSON.stringify(tableSchema, null, 2)}

Instructions:
1. Think step by step about what the user wants
2. Analyze the available columns and data types
3. Determine the best chart type (bar, line, pie, scatter, area, histogram)
4. Generate valid Vega-Lite JSON specification
5. Return ONLY the JSON specification, no additional text

Example output format:
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "data": {...},
  "mark": "bar",
  "encoding": {...}
}`;

    let messages: ZhipuMessage[] = [
      { role: 'system', content: systemPrompt }
    ];

    for (let i = 0; i < maxIterations; i++) {
      messages.push({
        role: 'user',
        content: userQuery + (i > 0 ? `\n\nThoughts so far:\n${thoughts.join('\n')}` : '')
      });

      try {
        let response;
        
        if (this.apiKey) {
          response = await this.callZhipuAPI(messages);
        } else {
          response = await this.callOpenCodeModel(messages);
        }

        const content = response.choices[0]?.message?.content || '';
        thoughts.push(`Iteration ${i + 1}: ${content.substring(0, 200)}...`);

        const vegaLiteSpec = this.extractVegaLite(content);
        
        if (vegaLiteSpec) {
          return { vegaLiteSpec, thoughts };
        }

        messages.push({
          role: 'assistant',
          content: content
        });

        if (i === maxIterations - 1) {
          console.warn('Max iterations reached without valid Vega-Lite spec');
          throw new Error('Failed to generate valid Vega-Lite specification');
        }
      } catch (error) {
        console.error(`Iteration ${i + 1} failed:`, error);
        thoughts.push(`Iteration ${i + 1} failed: ${error}`);
        if (i === maxIterations - 1) {
          throw error;
        }
      }
    }

    throw new Error('Failed to generate Vega-Lite specification');
  }

  private async callZhipuAPI(messages: ZhipuMessage[]): Promise<ZhipuResponse> {
    const response = await axios.post(
      this.baseUrl,
      {
        model: this.model,
        messages,
        temperature: 0.3,
        max_tokens: 2000
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`
        }
      }
    );

    return response.data;
  }

  private async callOpenCodeModel(messages: ZhipuMessage[]): Promise<ZhipuResponse> {
    const userMessage = messages[messages.length - 1].content;
    const systemMessage = messages[0].content;

    const prompt = `${systemMessage}\n\nUser Query: ${userMessage}`;
    
    const response = await axios.post('http://localhost:3000/api/opencode/parse', {
      prompt,
      model: 'opencode/glm-4.7-free'
    });

    return response.data;
  }

  private extractVegaLite(content: string): any {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    try {
      const spec = JSON.parse(jsonMatch[0]);
      
      if (spec.$schema && spec.$schema.includes('vega-lite')) {
        return spec;
      }
      
      if (spec.mark && spec.encoding) {
        return {
          $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
          ...spec
        };
      }
      
      return null;
    } catch (error) {
      console.error('Failed to parse Vega-Lite JSON:', error);
      return null;
    }
  }
}
