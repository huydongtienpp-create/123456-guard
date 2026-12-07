// Compare the commit the deployment publishes on the live website with the expected one.
const BUILD_RECEIPT = '/.well-known/123456-build.json';
const RECEIPT_LIMIT = 4096;
const fullCommit = (value) => typeof value === 'string' && [40, 64].includes(value.length) && !/[^a-f0-9]/i.test(value);

function releaseOrigin(input) {
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  const name = typeof input === 'string' && input.match(new RegExp('^https://((?:' + label + '\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)/?$', 'i'));
  if (!name || name[1].length > 253 || /\.(?:localhost|local|internal|arpa)$/i.test(name[1])) return null;
  return 'https://' + name[1].toLowerCase();
}

export async function verifyDeployment(origin, expected, fetchReceipt = fetch) {
  const site = releaseOrigin(origin);
  if (!site || !fullCommit(expected)) return { status: 'invalid_arguments' };
  const deadline = AbortSignal.timeout(5000);
  let response;
  try {
    response = await fetchReceipt(site + BUILD_RECEIPT, {
      method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
      headers: { Accept: 'application/json' }, signal: deadline,
    });
    if (response.status !== 200) return { status: 'unavailable', http_status: response.status };
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '') ||
        Number(response.headers.get('content-length')) > RECEIPT_LIMIT || !response.body) {
      return { status: 'invalid_receipt' };
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > RECEIPT_LIMIT) return { status: 'invalid_receipt' };
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let receipt;
    try { receipt = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return { status: 'invalid_receipt' }; }
    if (!fullCommit(receipt?.revision)) return { status: 'invalid_receipt' };
    const revision = receipt.revision.toLowerCase();
    return { status: revision === expected.toLowerCase() ? 'matched' : 'mismatch', revision, expected: expected.toLowerCase() };
  } catch {
    return { status: 'unavailable' };
  } finally {
    if (response?.body) await response.body.cancel().catch(() => {});
  }
}

async function deploymentCommand(args) {
  const positional = args.filter((x) => x !== '--json');
  const result = positional.length === 2 ? await verifyDeployment(...positional) : { status: 'invalid_arguments' };
  const messages = {
    matched: L('Mã commit website công bố khớp với mã cần đối chiếu.', 'The commit published by the website matches the expected commit.'),
    mismatch: L('Website đang công bố một mã commit khác.', 'The website publishes a different commit.'),
    unavailable: L('Chưa đọc được tệp phiên bản trên website.', 'Could not read the version file on the website.'),
    invalid_receipt: L('Tệp phiên bản phải là JSON tối đa 4 KiB, có trường revision là mã commit đầy đủ.', 'The version file must be JSON of at most 4 KiB with a revision field holding the full commit hash.'),
    invalid_arguments: L('Cách dùng: deployment https://ten-mien-cua-ban <ma-commit-40-hoac-64-ky-tu-hex> [--json]', 'Usage: deployment https://your-domain <40-or-64-hex-commit> [--json]'),
  };
  if (args.includes('--json')) say(JSON.stringify(result));
  else say([messages[result.status], result.revision, result.http_status].filter(Boolean).join(' '));
  if (result.status !== 'matched') process.exitCode = 1;
}
