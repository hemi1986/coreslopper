// The Tela adapter's fetch without Node's 300-second headers deadline: it must still behave like fetch.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patientFetch } from '@coreslopper/providers';

const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    if (request.url === '/empty') return response.writeHead(204).end();
    if (request.url === '/slow') return void setTimeout(() => response.end('late'), 500);
    response.writeHead(201, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ method: request.method, type: request.headers['content-type'], body }));
  });
});
let base = '';
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('patientFetch', () => {
  it('sends method, headers and body, and returns status, headers and body', async () => {
    const response = await patientFetch(`${base}/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}' });
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({ method: 'POST', type: 'application/json', body: '{"a":1}' });
  });

  it('answers a 204 without a body', async () => {
    const response = await patientFetch(`${base}/empty`, { method: 'DELETE' });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('keeps the request signal as its deadline', async () => {
    await expect(patientFetch(`${base}/slow`, { signal: AbortSignal.timeout(50) })).rejects.toThrow();
    expect(await (await patientFetch(`${base}/slow`, { signal: AbortSignal.timeout(5_000) })).text()).toBe('late');
  });
});
