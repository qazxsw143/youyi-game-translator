import http from 'node:http';

export interface UnityBridgeServerOptions {
  /** 返回译文；返回 undefined 表示翻译失败 */
  translate: (text: string) => Promise<string | undefined>;
  log?: (message: string) => void;
}

const MAX_TEXT_LENGTH = 6000;

/**
 * 本机翻译桥：实现 XUnity.AutoTranslator 的 CustomTranslate 协议
 *   GET /translate?from=<src>&to=<dst>&text=<urlencoded>
 * 仅监听 127.0.0.1，响应体为纯文本译文。
 */
export class UnityBridgeServer {
  private server?: http.Server;
  private _port = 0;
  private starting?: Promise<number>;
  private inflight = new Map<string, Promise<string | undefined>>();

  constructor(private opts: UnityBridgeServerOptions) {}

  get port(): number {
    return this._port;
  }

  get baseUrl(): string {
    return this._port ? `http://127.0.0.1:${this._port}` : '';
  }

  start(preferredPort = 26588): Promise<number> {
    if (this.server) return Promise.resolve(this._port);
    if (this.starting) return this.starting;
    const candidates = [preferredPort, preferredPort + 1, preferredPort + 2, 0];
    const attempt = new Promise<number>((resolve, reject) => {
      const tryPort = (idx: number) => {
        const port = candidates[Math.min(idx, candidates.length - 1)];
        const server = http.createServer((req, res) => {
          void this.handle(req, res);
        });
        server.once('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && idx < candidates.length - 1) {
            tryPort(idx + 1);
            return;
          }
          reject(err);
        });
        server.listen(port, '127.0.0.1', () => {
          this.server = server;
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      };
      tryPort(0);
    });
    this.starting = attempt
      .then((port) => {
        this._port = port;
        this.starting = undefined;
        return port;
      })
      .catch((err) => {
        this.starting = undefined;
        throw err;
      });
    return this.starting;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    this._port = 0;
    this.inflight.clear();
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      // 确保长连接不会阻止退出
      setTimeout(() => resolve(), 800).unref?.();
    });
  }

  private translateCached(text: string): Promise<string | undefined> {
    const existing = this.inflight.get(text);
    if (existing) return existing;
    const task = this.opts.translate(text).finally(() => {
      this.inflight.delete(text);
    });
    this.inflight.set(text, task);
    return task;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const send = (status: number, body: string, contentType = 'text/plain; charset=utf-8') => {
      if (res.writableEnded) return;
      res.writeHead(status, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(body);
    };
    try {
      if (req.method !== 'GET') {
        send(405, 'method not allowed');
        return;
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/health') {
        send(200, 'ok');
        return;
      }
      if (url.pathname !== '/translate') {
        send(404, 'not found');
        return;
      }
      const text = url.searchParams.get('text') ?? '';
      if (!text.trim()) {
        send(200, '');
        return;
      }
      if (text.length > MAX_TEXT_LENGTH) {
        send(413, 'text too long');
        return;
      }
      const translation = await this.translateCached(text);
      if (!translation || !translation.trim()) {
        send(502, '');
        return;
      }
      // XUnity 会把响应体整体当作译文，去掉首尾换行避免显示多余空行
      send(200, translation.replace(/^\s+|\s+$/g, ''));
    } catch (err: any) {
      this.opts.log?.(`翻译桥请求失败：${err?.message ?? err}`);
      send(500, '');
    }
  }
}
