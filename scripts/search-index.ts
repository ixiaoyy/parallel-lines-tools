import fs from 'node:fs';
import path from 'node:path';
import { createServer, type Plugin, type ResolvedConfig, type ViteDevServer } from 'vite';
import type { DefinedTool } from '../src/tools/defineTool';

const fileName = 'search-index.json';

/** 从工具箱当前公开目录和同一套词条生成可移植索引；仅输出检索及跳转所需数据。 */
async function renderIndex(server: ViteDevServer): Promise<string> {
  const { catalogTools } = await server.ssrLoadModule('/src/tools/index.ts') as {
    catalogTools: DefinedTool[];
  };
  const { getToolHref, getToolFormats } = await server.ssrLoadModule('/src/tools/toolCatalog.ts') as {
    getToolHref: (tool: DefinedTool) => string;
    getToolFormats: (tool: DefinedTool) => string[];
  };
  const messages = new Map<string, Record<string, unknown>>();
  const translate = (locale: 'zh' | 'en', name: string): string => {
    const [namespace, key] = name.split(':', 2);
    const resource = `${locale}/${namespace}.json`;
    if (!messages.has(resource)) {
      messages.set(resource, JSON.parse(fs.readFileSync(
        path.join(server.config.root, 'public/locales', resource), 'utf8'
      )));
    }
    const data = messages.get(resource)!;
    const nested = key.split('.').reduce<unknown>((value, part) =>
      value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined, data);
    const text = typeof nested === 'string' ? nested : data[key];
    return typeof text === 'string' ? text.trim() : '';
  };

  const tools = catalogTools.map((tool) => {
    const chinese = translate('zh', tool.name);
    const english = translate('en', tool.name);
    if (!chinese && !english) throw new Error(`Missing tool title: ${tool.path} (${tool.name})`);
    const url = getToolHref(tool);
    return {
      title: chinese || english,
      url,
      keywords: [...new Set([english, tool.path, ...tool.keywords].filter(Boolean))],
      description: translate('zh', tool.description) || translate('en', tool.description),
      formats: getToolFormats(tool),
      platforms: tool.platforms,
      pricing: tool.pricing,
      action: tool.entryAction ?? 'online',
    };
  });
  return JSON.stringify({ version: 1, tools }) + '\n';
}

/** 构建时输出静态索引；开发时同路径从当前源码生成，不把临时文件写回 public。 */
export function toolboxSearchIndex(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'toolbox-search-index',
    configResolved(resolved) { config = resolved; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== `/${fileName}` || (req.method !== 'GET' && req.method !== 'HEAD')) {
          next();
          return;
        }
        void renderIndex(server).then((json) => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(req.method === 'HEAD' ? undefined : json);
        }).catch(next);
      });
    },
    async generateBundle() {
      // 使用 Vite 现有的 TS/路径解析读取同一份目录；中间件模式不启用 HTTP 或 WebSocket 监听。
      const server = await createServer({
        root: config.root,
        configFile: config.configFile,
        mode: config.mode,
        appType: 'custom',
        server: { middlewareMode: true, ws: false, watch: null },
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      try {
        this.emitFile({ type: 'asset', fileName, source: await renderIndex(server) });
      } finally {
        await server.close();
      }
    },
  };
}
