import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyDeployment } from '../src/3-release.mjs';

const site = 'https://shop.example.com';
const commit = 'a'.repeat(40);
const receipt = (revision) => Response.json({ revision });

test('đối chiếu commit SHA-1 và SHA-256 qua đúng một URL phiên bản', async () => {
  for (const revision of [commit, 'b'.repeat(64)]) {
    let calls = 0;
    const load = async (url, options) => {
      calls++;
      assert.equal(url, site + '/.well-known/123456-build.json');
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'omit');
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      return receipt(revision);
    };
    assert.deepEqual(await verifyDeployment(site + '/', revision.toUpperCase(), load), { status: 'matched', revision, expected: revision });
    assert.equal(calls, 1);
  }
});

test('địa chỉ, đường dẫn hoặc mã commit sai dừng trước khi gửi yêu cầu', async () => {
  let calls = 0;
  const load = async () => { calls++; return receipt(commit); };
  for (const origin of ['http://shop.example.com', site + '/path', site + '?q=1', site + '#id', site + ':443', 'https://name@shop.example.com',
    'https://127.0.0.1', 'https://[::1]', 'https://localhost', 'https://shop.internal', 'https://a.example.com .other.test']) {
    assert.equal((await verifyDeployment(origin, commit, load)).status, 'invalid_arguments', origin);
  }
  for (const bad of [null, 'main', 'a'.repeat(39), 'z'.repeat(40)]) {
    assert.equal((await verifyDeployment(site, bad, load)).status, 'invalid_arguments');
  }
  assert.equal(calls, 0);
});

test('commit lệch, lỗi HTTP, chuyển hướng hoặc mất mạng đều không đạt', async () => {
  const revision = 'b'.repeat(40);
  assert.deepEqual(await verifyDeployment(site, commit, () => receipt(revision)), { status: 'mismatch', revision, expected: commit });
  for (const status of [302, 404, 503]) {
    assert.deepEqual(await verifyDeployment(site, commit, () => new Response('private', { status })), { status: 'unavailable', http_status: status });
  }
  assert.deepEqual(await verifyDeployment(site, commit, () => { throw new Error('private'); }), { status: 'unavailable' });
});

test('không in nội dung sai định dạng, giới hạn cả dữ liệu trả theo từng phần', async () => {
  const body = JSON.stringify({ revision: commit });
  const responses = [
    new Response(body), Response.json({ other: 'private' }), receipt('private'),
    new Response('invalid', { headers: { 'content-type': 'application/json' } }),
    new Response(body, { headers: { 'content-type': 'application/json', 'content-length': '60000' } }),
    new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from(body + ' '.repeat(2000)));
        controller.enqueue(Buffer.from(' '.repeat(3000)));
        controller.close();
      },
    }), { headers: { 'content-type': 'application/json' } }),
  ];
  for (const response of responses) {
    assert.deepEqual(await verifyDeployment(site, commit, () => response), { status: 'invalid_receipt' });
  }
});
