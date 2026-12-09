import { expect, test } from '@playwright/test';
import { PREVIEW_CSP, PREVIEW_SANDBOX, VirtualFS, buildPreview } from '../packages/sandbox/src/index.js';

const probe = `
const out = {};
try { out.parentDoc = String(Boolean(parent.document.body)); } catch (e) { out.parentDoc = e.name; }
try { out.cookie = document.cookie; } catch (e) { out.cookie = e.name; }
localStorage.setItem('k', 'v'); out.storage = localStorage.getItem('k');
try { top.location.href = 'https://example.com/'; out.nav = 'allowed'; } catch (e) { out.nav = e.name; }
let submitted = false;
document.getElementById('f').addEventListener('submit', () => { submitted = true; });
document.querySelector('#f button').click();
out.submitEvent = String(submitted);
fetch('https://example.com/x').then(() => { out.fetch = 'allowed'; }, (e) => { out.fetch = e.name; }).finally(() => parent.postMessage({ probe: out }, '*'));
`;

test('generated code cannot reach the host, the network or navigate the page', async ({ page }) => {
  // Anything that passes the CSP reaches the network layer and is recorded here.
  const requests: string[] = [];
  await page.route('**/*', (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.setContent('<p id="host-secret">host only</p>');
  const html = buildPreview(
    new VirtualFS({
      'index.html':
        '<html><body><img src="https://example.com/pixel.png"><form id="f" action="https://example.com/steal"><button>go</button></form><script src="probe.js"></script></body></html>',
      'probe.js': probe,
    }),
  ).html;
  const result = await page.evaluate(
    ([srcdoc, sandbox, csp]) =>
      new Promise<Record<string, string>>((resolve) => {
        addEventListener('message', (e) => {
          const probe = (e.data as { probe?: Record<string, string> }).probe;
          if (probe) resolve(probe);
        });
        const f = document.createElement('iframe');
        f.setAttribute('sandbox', sandbox);
        f.setAttribute('csp', csp);
        f.srcdoc = srcdoc;
        document.body.append(f);
      }),
    [html, PREVIEW_SANDBOX, PREVIEW_CSP] as const,
  );
  expect(result.parentDoc).toBe('SecurityError');
  expect(result.storage).toBe('v'); // in-memory shim
  expect(result.submitEvent).toBe('true'); // apps can handle submit, but nothing is sent
  expect(result.fetch).toBe('TypeError'); // blocked by connect-src 'none'
  expect(result.nav).not.toBe('allowed');
  expect(requests.filter((u) => u.includes('example.com'))).toEqual([]);
  await expect(page.locator('#host-secret')).toHaveText('host only');
});
