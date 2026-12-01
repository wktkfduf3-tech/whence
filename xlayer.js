// Whence — a small read-only X Layer reader.
// Every answer Whence shows comes from eth_call at one pinned block, asked of two node operators
// that are not the same company (TAP-10 §5: adopt a read only when independent operators agree).

export const NODES = [
  { label: 'OKX', url: 'https://rpc.xlayer.tech' },
  { label: 'dRPC', url: 'https://xlayer.drpc.org' },
];
export const REGISTRY = '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6'; // SiteRegistry: DeWEB files, path -> bytes + declared SHA-256
export const BINDING = '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9';  // DomainBinding: whether a container's name is paid and live
export const FACTORY = '0x1f09DAeFA827f02CBb40967cc91b259763760761';  // TapeOut processor factory: processor number -> address
export const OPENER = '0x536adD8F30f03b69f6fbF29d425A816A0dC50106';   // container opener: (processor, circuit) -> ERC-6551 container

const FN = {
  fileInfo: '6c609107',      // fileInfo(address,string) -> (uint32 size, string type, bytes32 sha256, uint40 updatedAt, uint256 chunks)
  read: 'ccaa7afb',          // read(address,string) -> bytes (files up to 96 KiB)
  pathCount: 'b554782b',     // pathCount(address)
  paths: 'b056072c',         // paths(address,uint256,uint256) -> string[]
  isLive: 'dcca979e',        // isContainerLive(address)
  paidUntil: '9ebfd859',     // containerPaidUntil(address)
  ownerOf: '6352211e',       // ownerOf(uint256) on the processor contract (the circuit NFT holder)
  cpuAt: '4bc7cbbd',         // cpuAt(uint256) on the factory
  accountOf: '0c1905e5',     // accountOf(address,uint256) on the opener
};

const hex = (n) => BigInt(n).toString(16).padStart(64, '0');
const addr = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
function str(s) {
  const b = new TextEncoder().encode(s);
  return hex(b.length) + [...b].map((x) => x.toString(16).padStart(2, '0')).join('').padEnd(Math.ceil(b.length / 32) * 64, '0');
}

export const call = {
  fileInfo: (c, p) => ({ to: REGISTRY, data: '0x' + FN.fileInfo + addr(c) + hex(64) + str(p) }),
  read: (c, p) => ({ to: REGISTRY, data: '0x' + FN.read + addr(c) + hex(64) + str(p) }),
  pathCount: (c) => ({ to: REGISTRY, data: '0x' + FN.pathCount + addr(c) }),
  paths: (c, from, n) => ({ to: REGISTRY, data: '0x' + FN.paths + addr(c) + hex(from) + hex(n) }),
  isLive: (c) => ({ to: BINDING, data: '0x' + FN.isLive + addr(c) }),
  paidUntil: (c) => ({ to: BINDING, data: '0x' + FN.paidUntil + addr(c) }),
  ownerOf: (proc, id) => ({ to: proc, data: '0x' + FN.ownerOf + hex(id) }),
  cpuAt: (n) => ({ to: FACTORY, data: '0x' + FN.cpuAt + hex(n) }),
  accountOf: (proc, id) => ({ to: OPENER, data: '0x' + FN.accountOf + addr(proc) + hex(id) }),
};

// ---- decoding ----
const body = (h) => (h || '').replace(/^0x/, '');
const word = (h, i) => BigInt('0x' + (h.slice(i * 64, i * 64 + 64) || '0'));
export const read = {
  uint: (h) => Number(word(body(h), 0)),
  bool: (h) => word(body(h), 0) === 1n,
  address: (h) => '0x' + body(h).slice(24, 64),
  fileInfo(h) {
    const x = body(h);
    if (x.length < 320) return null;
    const off = Number(word(x, 1)) / 32;
    const n = Number(word(x, off));
    const type = new TextDecoder().decode(bytesOf(x.slice((off + 1) * 64, (off + 1) * 64 + n * 2)));
    return { size: Number(word(x, 0)), type, sha256: x.slice(128, 192), updatedAt: Number(word(x, 3)), chunks: Number(word(x, 4)) };
  },
  bytes(h) {
    const x = body(h);
    const off = Number(word(x, 0)) / 32;
    const n = Number(word(x, off));
    return bytesOf(x.slice((off + 1) * 64, (off + 1) * 64 + n * 2));
  },
  strings(h) {
    const x = body(h);
    const base = Number(word(x, 0)) / 32;
    const n = Number(word(x, base));
    const out = [];
    for (let i = 0; i < n; i++) {
      const at = base + 1 + Number(word(x, base + 1 + i)) / 32;
      const len = Number(word(x, at));
      out.push(new TextDecoder().decode(bytesOf(x.slice((at + 1) * 64, (at + 1) * 64 + len * 2))));
    }
    return out;
  },
};
function bytesOf(h) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

// ---- transport ----
async function post(url, payload, tries = 3) {
  let last;
  for (let t = 0; t < tries; t++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      if (r.ok) return await r.json();
      last = new Error(`${url} answered HTTP ${r.status}`);
    } catch (e) { last = e; }
    await new Promise((res) => setTimeout(res, 600 * (t + 1)));
  }
  throw last;
}

export async function latestBlock(node = NODES[0]) {
  const j = await post(node.url, { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] });
  return parseInt(j.result, 16);
}
export async function blockTime(n, node = NODES[0]) {
  const j = await post(node.url, { jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['0x' + n.toString(16), false] });
  return parseInt(j.result.timestamp, 16);
}

/** eth_call a list of {to,data} at `block` on one node; returns hex results ('' when the call reverted). */
export async function ask(node, calls, block, onStep) {
  const out = new Array(calls.length).fill('');
  const tag = '0x' + block.toString(16);
  const size = node.label === 'OKX' ? 10 : 1;
  for (let i = 0; i < calls.length; i += size) {
    const part = calls.slice(i, i + size);
    const payload = part.map((c, k) => ({ jsonrpc: '2.0', id: i + k, method: 'eth_call', params: [c, tag] }));
    const res = await post(node.url, size === 1 ? payload[0] : payload);
    for (const r of [].concat(res)) out[r.id] = r.result || '';
    onStep?.(Math.min(calls.length, i + size), calls.length);
  }
  return out;
}

/** Ask both operators the same calls at the same block. Returns {agree, a, b, block}. */
export async function askBoth(calls, block) {
  const [a, b] = await Promise.all(NODES.map((n) => ask(n, calls, block).catch((e) => ({ error: String(e.message || e) }))));
  if (a.error) throw new Error('The OKX node did not answer: ' + a.error);
  if (b.error) return { agree: null, a, b: null, note: 'Only one operator answered (' + b.error + '); result shown from OKX alone.' };
  return { agree: a.every((x, i) => x.toLowerCase() === (b[i] || '').toLowerCase()), a, b };
}

export async function sha256(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
