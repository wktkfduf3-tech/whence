"""Build Whence's index (data/index.json) straight from X Layer.

Walks every processor the TapeOut factory knows, every circuit whose container has been opened,
every DeWEB file that container stores (SiteRegistry.fileInfo: declared SHA-256), and the bytes of
small text files to collect the 64-hex fingerprints they quote. All reads are eth_call at one pinned
block. Standard library only.   usage: python tools/build_index.py data/index.json
"""
import hashlib, html, json, re, sys, time, urllib.request

RPC = 'https://rpc.xlayer.tech'
FACTORY = '0x1f09DAeFA827f02CBb40967cc91b259763760761'
OPENER = '0x536adD8F30f03b69f6fbF29d425A816A0dC50106'
REGISTRY = '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6'
BINDING = '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9'
TEXT = re.compile(r'(html|javascript|json|css|text/|svg|xml|csv|markdown)', re.I)
DIGEST = re.compile(r'(?<![0-9a-fA-F])(?:0x)?([0-9a-fA-F]{64})(?![0-9a-fA-F])')


class Chain:
    def __init__(self, url=RPC):
        self.url, self.block = url, None

    def _post(self, payload):
        for attempt in range(6):
            try:
                req = urllib.request.Request(self.url, json.dumps(payload).encode(), {'content-type': 'application/json'})
                return json.load(urllib.request.urlopen(req, timeout=60))
            except Exception:
                time.sleep(1 + attempt)
        raise RuntimeError('node did not answer')

    def pin(self):
        self.block = hex(int(self._post({'jsonrpc': '2.0', 'id': 1, 'method': 'eth_blockNumber', 'params': []})['result'], 16))
        return int(self.block, 16)

    def calls(self, items):
        """items: [(to, data)] -> hex results ('' on revert), batched ten per request."""
        out = [''] * len(items)
        for start in range(0, len(items), 10):
            part = items[start:start + 10]
            res = self._post([{'jsonrpc': '2.0', 'id': start + k, 'method': 'eth_call', 'params': [{'to': t, 'data': d}, self.block]} for k, (t, d) in enumerate(part)])
            for r in res if isinstance(res, list) else []:
                out[r['id']] = r.get('result') or ''
            time.sleep(0.1)
        return out


def word(v): return format(v, '064x')
def addr_arg(a): return a.lower()[2:].rjust(64, '0')
def text_arg(s):
    b = s.encode()
    return word(len(b)) + b.hex().ljust((len(b) + 31) // 32 * 64, '0')
def as_int(h): return int(h, 16) if h and h != '0x' else 0
def as_addr(h): return '0x' + h[-40:]
def as_bytes(h):
    x = h[2:]; off = int(x[:64], 16) * 2; n = int(x[off:off + 64], 16)
    return bytes.fromhex(x[off + 64: off + 64 + 2 * n])
def as_strings(h):
    x = h[2:]; base = int(x[:64], 16) * 2; n = int(x[base:base + 64], 16); out = []
    for i in range(n):
        at = base + 64 + int(x[base + 64 + 64 * i: base + 128 + 64 * i], 16) * 2
        ln = int(x[at:at + 64], 16); out.append(bytes.fromhex(x[at + 64: at + 64 + 2 * ln]).decode('utf-8', 'replace'))
    return out
def as_fileinfo(h):
    x = h[2:]
    if len(x) < 320: return None
    return {'size': int(x[:64], 16), 'sha256': x[128:192], 'updated': int(x[192:256], 16), 'chunks': int(x[256:320], 16),
            'type': as_bytes('0x' + word(32) + x[int(x[64:128], 16) * 2:]).decode('utf-8', 'replace')}


def main(out_path):
    c = Chain(); block = c.pin()
    n = as_int(c.calls([(FACTORY, '0xa94da8a7')])[0])
    procs = [as_addr(h) for h in c.calls([(FACTORY, '0x4bc7cbbd' + word(i)) for i in range(n)])]
    meta = c.calls([(p, '0x61b8ce8c') for p in procs] + [(p, '0x06fdde03') for p in procs])
    nexts = [as_int(h) for h in meta[:n]]
    names = [(as_bytes(h).decode('utf-8', 'replace') if len(h) > 130 else '') for h in meta[n:]]
    circuits = [(i, cid) for i in range(n) for cid in range(1, nexts[i])]
    print('processors', n, 'circuits', len(circuits), 'block', block, flush=True)
    opened = [k for k, h in zip(circuits, c.calls([(OPENER, '0x8b508494' + addr_arg(procs[i]) + word(cid)) for i, cid in circuits])) if as_int(h) == 1]
    boxes = [as_addr(h) for h in c.calls([(OPENER, '0x0c1905e5' + addr_arg(procs[i]) + word(cid)) for i, cid in opened])]
    counts = [as_int(h) for h in c.calls([(REGISTRY, '0xb554782b' + addr_arg(b)) for b in boxes])]
    sites = [(k, b, m) for k, b, m in zip(opened, boxes, counts) if m]
    act = c.calls([x for _, b, _ in sites for x in ((BINDING, '0xdcca979e' + addr_arg(b)), (BINDING, '0x9ebfd859' + addr_arg(b)))])
    lists = c.calls([(REGISTRY, '0xb056072c' + addr_arg(b) + word(0) + word(min(m, 2000))) for _, b, m in sites])
    wanted = [(si, p) for si, h in enumerate(lists) if h for p in as_strings(h)]
    infos = c.calls([(REGISTRY, '0x6c609107' + addr_arg(sites[si][1]) + word(64) + text_arg(p)) for si, p in wanted])
    files = []
    for (si, p), h in zip(wanted, infos):
        fi = as_fileinfo(h) if h else None
        if fi and fi['chunks']: files.append([si, p, fi['sha256'], fi['size'], fi['type'], fi['updated']])
    small = [i for i, f in enumerate(files) if f[3] <= 98304 and (TEXT.search(f[4]) or re.search(r'\.(html?|js|json|css|txt|csv|md|svg|xml)$', f[1], re.I))]
    bodies = c.calls([(REGISTRY, '0xccaa7afb' + addr_arg(sites[files[i][0]][1]) + word(64) + text_arg(files[i][1])) for i in small])
    quoted, titles = {}, {}
    for i, h in zip(small, bodies):
        if not h: continue
        body = as_bytes(h); f = files[i]
        if len(body) != f[3] or hashlib.sha256(body).hexdigest() != f[2]: continue
        if f[1].lstrip('/') == 'index.html':
            m = re.search(r'<title[^>]*>(.*?)</title>', body.decode('utf-8', 'replace'), re.S | re.I)
            if m: titles[f[0]] = html.unescape(m.group(1).strip())[:120]
        for d in {m.group(1).lower() for m in DIGEST.finditer(body.decode('utf-8', 'replace'))}:
            if d != f[2] and len(set(d)) >= 6: quoted.setdefault(d, []).append(i)
    stamp = int(c._post({'jsonrpc': '2.0', 'id': 1, 'method': 'eth_getBlockByNumber', 'params': [c.block, False]})['result']['timestamp'], 16)
    out = {'chain': 196, 'block': block, 'blockTime': stamp, 'builtAt': int(time.time()),
           'sites': [{'name': f'{cid}.2.{i}.tape', 'proc': procs[i], 'procNo': i, 'procName': names[i], 'id': cid, 'container': b,
                      'live': as_int(act[2 * k]), 'paidUntil': as_int(act[2 * k + 1]), 'title': titles.get(k, '')} for k, ((i, cid), b, _) in enumerate(sites)],
           'files': files, 'mentions': quoted}
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('sites', len(sites), 'files', len(files), 'quoted fingerprints', len(quoted))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'data/index.json')
