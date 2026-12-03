import { NextRequest, NextResponse } from 'next/server';

const BACKEND_API_BASE = (
  process.env.BACKEND_API_URL ||
  (process.env.BACKEND_URL ? `${process.env.BACKEND_URL.replace(/\/+$/, '')}/api` : 'http://127.0.0.1:8000/api')
).replace(/\/+$/, '');

const IS_LOCAL_BACKEND = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(BACKEND_API_BASE);

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-length',
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
]);

// PHP's built-in dev server (`php artisan serve`) on Windows is single-threaded and
// resets concurrent keep-alive sockets (ECONNRESET). Serialize local dev calls only;
// production backends (e.g. Wasmer Edge) run at full concurrency.
let localDevQueue: Promise<unknown> = Promise.resolve();

function runWithLocalSerialization<T>(task: () => Promise<T>): Promise<T> {
  if (!IS_LOCAL_BACKEND) {
    return task();
  }
  const next = localDevQueue.then(task, task);
  localDevQueue = next.catch(() => {});
  return next;
}

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const targetPath = path.join('/');
  const search = request.nextUrl.search;
  const targetUrl = `${BACKEND_API_BASE}/${targetPath}${search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });

  if (IS_LOCAL_BACKEND) {
    headers.set('connection', 'close');
  }

  const body = ['GET', 'HEAD'].includes(request.method)
    ? undefined
    : await request.arrayBuffer();

  try {
    const { status, statusText, responseHeaders, responseBody } = await runWithLocalSerialization(
      async () => {
        const backendResponse = await fetch(targetUrl, {
          method: request.method,
          headers,
          body,
          cache: 'no-store',
        });

        const cleanHeaders = new Headers();
        backendResponse.headers.forEach((value, key) => {
          if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) {
            cleanHeaders.set(key, value);
          }
        });
        cleanHeaders.set('Access-Control-Allow-Origin', '*');

        // Buffer body inside the local serialization lock so php artisan serve finishes
        // writing the full response before the next queued request starts.
        const buf = await backendResponse.arrayBuffer();

        return {
          status: backendResponse.status,
          statusText: backendResponse.statusText,
          responseHeaders: cleanHeaders,
          responseBody: buf,
        };
      }
    );

    return new NextResponse(responseBody, {
      status,
      statusText,
      headers: responseHeaders,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown proxy error';
    console.error('Backend proxy error:', message);
    return NextResponse.json(
      {
        status: 'error',
        message: 'Tidak dapat terhubung ke server backend Laravel.',
        debug: message,
      },
      { status: 502 }
    );
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;

