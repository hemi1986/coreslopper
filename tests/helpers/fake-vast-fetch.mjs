// Preloaded into a CLI child process (`tsx --import`): replaces fetch with a fake vast.ai API that lists one
// rental labelled for the workspace (FAKE_VAST_LABEL) and destroys it. Every other request fails.
const label = process.env.FAKE_VAST_LABEL;
let destroyed = false;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = (init.method ?? 'GET').toUpperCase();
  if (url.origin !== 'https://console.vast.ai') throw new Error(`unexpected request ${method} ${url}`);
  if (method === 'GET' && url.pathname === '/api/v0/instances/') {
    return json({ instances: destroyed ? [] : [{ id: 77, label, actual_status: 'running', dph_total: 1.2, start_date: Date.now() / 1000 - 3600 }] });
  }
  if (method === 'DELETE' && url.pathname === '/api/v0/instances/77/') {
    destroyed = true;
    return json({ success: true });
  }
  return json({ error: 'not found' }, 404);
};
