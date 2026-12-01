// Whence — where did this file come from?
// Drop a file: its SHA-256 is computed in the browser (the file never leaves the device) and looked
// up among every file DeWEB stores on X Layer. A hit is re-read at one pinned block from two node
// operators before Whence says "found".
import { NODES, call, read, latestBlock, blockTime, ask, askBoth, sha256 } from './xlayer.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : '—');
const short = (h, n = 6) => (h ? h.slice(0, 2 + n) + '…' + h.slice(-4) : '');
const kb = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB');
const clean = (p) => String(p || '').replace(/^\/+/, '');
const gateway = (s, path = '') => `https://${s.id}-2-${s.procNo}.tapekit.org/${encodeURI(clean(path))}`;

const state = { idx: null, byHash: new Map(), byName: new Map(), last: [], from: '' };

// ---------- index ----------
async function loadIndex() {
  const r = await fetch('data/index.json');
  useIndex(await r.json());
}
function useIndex(idx) {
  state.idx = idx;
  state.byHash.clear(); state.byName.clear();
  idx.files.forEach((f, i) => {
    const h = f[2];
    if (!state.byHash.has(h)) state.byHash.set(h, []);
    state.byHash.get(h).push(i);
    const base = f[1].split('/').pop().toLowerCase();
    if (!state.byName.has(base)) state.byName.set(base, []);
    state.byName.get(base).push(i);
  });
  const quoted = Object.keys(idx.mentions || {}).length;
  $('#indexline').innerHTML = `Index of <b>${idx.sites.length}</b> DeWEB sites · <b>${idx.files.length.toLocaleString()}</b> on-chain files · <b>${quoted.toLocaleString()}</b> fingerprints quoted in on-chain lists · pinned at block <b>${idx.block.toLocaleString()}</b> (${day(idx.blockTime)})`;
}

// Re-read every known container's file list at a new pinned block, in this browser.
async function refreshIndex() {
  const btn = $('#refresh');
  btn.disabled = true;
  const old = state.idx;
  try {
    const block = await latestBlock();
    const okx = NODES[0];
    const say = (t) => (btn.textContent = t);
    say('Reading path counts…');
    const counts = await ask(okx, old.sites.map((s) => call.pathCount(s.container)), block);
    const live = await ask(okx, old.sites.flatMap((s) => [call.isLive(s.container), call.paidUntil(s.container)]), block);
    const lists = await ask(okx, old.sites.map((s, i) => call.paths(s.container, 0, Math.min(2000, read.uint(counts[i]) || 0))), block, (a, b) => say(`Listing files ${a}/${b}`));
    const want = [];
    lists.forEach((h, si) => { if (h && read.uint(counts[si])) for (const p of read.strings(h)) want.push([si, p]); });
    const infos = await ask(okx, want.map(([si, p]) => call.fileInfo(old.sites[si].container, p)), block, (a, b) => say(`Reading file records ${a}/${b}`));
    const files = [];
    want.forEach(([si, p], k) => { const fi = infos[k] && read.fileInfo(infos[k]); if (fi && fi.chunks) files.push([si, p, fi.sha256, fi.size, fi.type, fi.updatedAt]); });
    const sites = old.sites.map((s, i) => ({ ...s, live: read.bool(live[2 * i]) ? 1 : 0, paidUntil: read.uint(live[2 * i + 1]) }));
    // Quoted fingerprints come from file bodies, so they are carried over from the shipped index —
    // but only for lists whose bytes are unchanged at the new block.
    const fresh = new Map(files.map((f, i) => [f[0] + '|' + f[1] + '|' + f[2], i]));
    const mentions = {};
    for (const [h, list] of Object.entries(old.mentions || {})) {
      const keep = list.map((i) => old.files[i]).map((f) => fresh.get(f[0] + '|' + f[1] + '|' + f[2])).filter((i) => i !== undefined);
      if (keep.length) mentions[h] = keep;
    }
    useIndex({ ...old, block, blockTime: await blockTime(block), sites, files, mentions, refreshed: true });
    say('Index refreshed from chain');
  } catch (e) {
    btn.textContent = 'Refresh failed — try again';
    console.error(e);
  } finally {
    setTimeout(() => { btn.disabled = false; btn.textContent = 'Refresh index from chain'; }, 4000);
  }
}

// ---------- expected publisher ----------
// "This file comes from 20.2.272.tape" — check that very site, live, whether or not it is in the index.
async function scanPublisher(name, hash, block) {
  const m = /^(\d+)\.2\.(\d+)(?:\.tape)?$/i.exec(String(name).trim());
  if (!m) return { name, error: 'write the publisher as an on-chain name, for example 20.2.272.tape.' };
  const id = Number(m[1]), procNo = Number(m[2]);
  const label = `${id}.2.${procNo}.tape`;
  const known = state.idx.sites.find((x) => x.id === id && x.procNo === procNo);
  const okx = NODES[0];
  let container = known?.container;
  const title = known?.title || '';
  if (!container) {
    const [p] = await ask(okx, [call.cpuAt(procNo)], block);
    if (!p) return { name: label, error: 'there is no such processor on X Layer.' };
    const [c] = await ask(okx, [call.accountOf(read.address(p), id)], block);
    if (!c) return { name: label, error: 'that circuit has no container.' };
    container = read.address(c);
  }
  const [cnt] = await ask(okx, [call.pathCount(container)], block);
  const n = cnt ? read.uint(cnt) : 0;
  if (!n) return { name: label, title, files: 0, hits: [] };
  const [list] = await ask(okx, [call.paths(container, 0, Math.min(n, 2000))], block);
  const paths = list ? read.strings(list) : [];
  const infos = await ask(okx, paths.map((q) => call.fileInfo(container, q)), block);
  const hits = paths.filter((q, k) => { const fi = infos[k] && read.fileInfo(infos[k]); return fi && fi.chunks > 0 && fi.sha256 === hash; });
  return { name: label, title, files: paths.length, hits: [...new Set(hits.map(clean))] };
}

// ---------- lookup ----------
async function examine(name, hash, size) {
  const idx = state.idx;
  const seen = new Set();
  const exact = (state.byHash.get(hash) || []).map((i) => idx.files[i]).filter((f) => { const k = f[0] + '|' + clean(f[1]); if (seen.has(k)) return false; seen.add(k); return true; });
  const quoted = (idx.mentions?.[hash] || []).map((i) => idx.files[i]);
  const result = { name, size, sha256: hash, exact: [], quoted: [], namesake: [], checkedAt: new Date().toISOString() };
  if (state.from) {
    const b0 = await latestBlock();
    result.expected = { ...(await scanPublisher(state.from, hash, b0)), block: b0 };
  }
  if (!exact.length && !quoted.length) {
    const named = new Set();
    // Generic names (index.html, logo.png …) say nothing about where a file came from, and a much
    // smaller or larger file with the same name is not "another version" of it.
    const GENERIC = /^(index\.html?|404\.html|app\.js|main\.js|index\.js|sw\.js|styles?\.css|main\.css|logo\.(png|svg|jpg)|favicon\.(ico|png|svg)|readme\.md|license(\.md|\.txt)?|manifest\.json|robots\.txt|config\.json|data\.json)$/i;
    if (name && !GENERIC.test(name)) result.namesake = (state.byName.get(name.toLowerCase()) || []).map((i) => idx.files[i])
      .filter((f) => size == null || (f[3] >= size / 2 && f[3] <= size * 2))
      .filter((f) => { const k = f[0] + '|' + clean(f[1]); if (named.has(k)) return false; named.add(k); return true; }).slice(0, 5)
      .map((f) => ({ site: idx.sites[f[0]], path: f[1], sha256: f[2], size: f[3], updatedAt: f[5] }));
    return result;
  }
  const block = await latestBlock();
  result.block = block;
  result.blockTime = await blockTime(block);
  const places = exact.slice(0, 8);
  const calls = [];
  for (const f of places) {
    const s = idx.sites[f[0]];
    calls.push(call.fileInfo(s.container, f[1]), call.isLive(s.container), call.paidUntil(s.container), call.ownerOf(s.proc, s.id));
  }
  const lists = quoted.slice(0, 4);
  for (const f of lists) calls.push(call.fileInfo(idx.sites[f[0]].container, f[1]), call.read(idx.sites[f[0]].container, f[1]));
  const both = await askBoth(calls, block);
  result.operators = both.agree === null ? ['OKX'] : NODES.map((n) => n.label);
  result.agree = both.agree;
  result.note = both.note || '';
  const a = both.a;
  places.forEach((f, k) => {
    const s = idx.sites[f[0]];
    const fi = read.fileInfo(a[4 * k]);
    result.exact.push({
      site: s, path: f[1], size: f[3], type: f[4],
      stillThere: !!fi && fi.chunks > 0 && fi.sha256 === hash,
      nowHolds: fi && fi.chunks > 0 && fi.sha256 !== hash ? fi.sha256 : null,
      updatedAt: fi ? fi.updatedAt : f[5],
      live: read.bool(a[4 * k + 1]), paidUntil: read.uint(a[4 * k + 2]),
      holder: a[4 * k + 3] ? read.address(a[4 * k + 3]) : null,
    });
  });
  result.moreCopies = Math.max(0, exact.length - places.length);
  let o = 4 * places.length;
  for (const f of lists) {
    const s = idx.sites[f[0]];
    const fi = read.fileInfo(a[o]);
    const bytes = a[o + 1] ? read.bytes(a[o + 1]) : new Uint8Array();
    o += 2;
    const listOk = !!fi && bytes.length === fi.size && (await sha256(bytes)) === fi.sha256;
    const text = new TextDecoder().decode(bytes);
    const at = text.toLowerCase().indexOf(hash);
    const line = at < 0 ? '' : text.slice(text.lastIndexOf('\n', at) + 1, (text.indexOf('\n', at) + 1 || text.length + 1) - 1).trim().slice(0, 240);
    result.quoted.push({ site: s, path: f[1], listOk, stillQuoted: at >= 0, line, updatedAt: fi ? fi.updatedAt : f[5] });
  }
  return result;
}

// ---------- rendering ----------
function verdictOf(r) {
  const e = r.expected;
  if (e && !e.error && e.hits?.length) return ['found', 'From the publisher you expected', `${esc(e.name)} stores this exact file on X Layer — its ${e.files} files were read live.`];
  if (e && !e.error && r.exact.some((x) => x.stillThere)) return ['moved', 'On X Layer — but not from that publisher', `${esc(e.name)} ${e.files ? `does not store this file (its ${e.files} files were read live).` : "has no files stored on X Layer."} The sites below do — treat it as a copy until the publisher you were told confirms it.`];
  if (r.exact.some((x) => x.stillThere)) return ['found', 'Found on X Layer', 'This exact file is stored on chain by the site below, byte for byte. Whether that site is the official source is the next question: see who holds it and since when, or name the publisher you were told in the box above.'];
  if (r.quoted.some((x) => x.stillQuoted && x.listOk)) return ['vouched', 'Vouched for on X Layer', 'The file itself is not stored, but its fingerprint is listed inside an on-chain file published by the site below.'];
  if (r.exact.length) return ['moved', 'Was on X Layer, has since changed', 'The index saw this file, but the path now holds different bytes.'];
  if (r.namesake.length) return ['differs', 'Not this version', `A file named “${esc(r.name)}” is on X Layer, but its content is different from yours. One changed byte changes the fingerprint.`];
  return ['none', 'Not found on X Layer', 'No DeWEB file on X Layer has this exact content, and no on-chain list quotes its fingerprint.'];
}

function siteLabel(s) {
  return `<b>${esc(s.title || s.name)}</b> <code>${esc(s.name)}</code>`;
}

function card(r) {
  const [cls, title, sub] = verdictOf(r);
  let h = `<article class="card ${cls}"><header><div class="stamp">${title}</div><p>${sub}</p></header>`;
  if (r.expected) {
    const e = r.expected;
    h += e.error ? `<p class="expect bad">Expected publisher: ${esc(e.error)}</p>`
      : e.hits.length ? `<p class="expect ok">Expected publisher <b>${esc(e.title || e.name)}</b> <code>${esc(e.name)}</code> stores it at /${e.hits.map(esc).join(', /')} — read live at block ${e.block.toLocaleString()}.</p>`
      : `<p class="expect bad">Expected publisher <b>${esc(e.title || e.name)}</b> <code>${esc(e.name)}</code> ${e.files ? `does not store this file — all ${e.files} of its files read live` : "has no files stored on X Layer — checked live"} at block ${e.block.toLocaleString()}.</p>`;
  }
  h += `<dl class="meta"><dt>File</dt><dd>${esc(r.name || '(fingerprint only)')}${r.size != null ? ' · ' + kb(r.size) : ''}</dd><dt>SHA-256</dt><dd><code>${r.sha256}</code></dd>`;
  if (r.block) h += `<dt>Checked</dt><dd>block ${r.block.toLocaleString()} (${new Date(r.blockTime * 1000).toISOString().replace('T', ' ').slice(0, 16)} UTC), ${r.operators.join(' + ')}${r.agree ? ' — both operators returned identical answers' : r.agree === false ? ' — <b>operators disagreed; treat as unverified</b>' : ''}</dd>`;
  h += '</dl>';
  if (r.exact.length) {
    const first = [...r.exact].filter((x) => x.stillThere).sort((a, b) => a.updatedAt - b.updatedAt)[0];
    h += `<h3>Stored on chain${r.exact.length > 1 ? ` — ${r.exact.length + r.moreCopies} places` : ''}</h3><ul class="places">`;
    for (const x of r.exact) {
      h += `<li class="${x.stillThere ? 'ok' : 'gone'}">${siteLabel(x.site)}<div class="path">/${esc(clean(x.path))}</div>`;
      h += `<div class="facts">${x.stillThere ? 'Bytes match the on-chain SHA-256' : 'This path now holds ' + short(x.nowHolds, 8)} · set ${day(x.updatedAt)}${first === x ? ' · <b>earliest of the copies</b>' : ''} · ${esc(x.type || 'unknown type')}</div>`;
      h += `<div class="facts">Circuit #${x.site.id} on processor ${x.site.procNo}${x.site.procName ? ' (' + esc(x.site.procName) + ')' : ''} · held by <code>${short(x.holder || '', 6)}</code> · ${x.live ? 'name paid until ' + day(x.paidUntil) : '<span class="warn">name not active' + (x.paidUntil ? ' since ' + day(x.paidUntil) : '') + ' — gateways may not show it</span>'}</div>`;
      h += `<a href="${gateway(x.site, x.path)}" target="_blank" rel="noopener">Open the on-chain copy ↗</a></li>`;
    }
    h += '</ul>';
    if (r.moreCopies) h += `<p class="more">…and ${r.moreCopies} more identical copies on other sites.</p>`;
  }
  if (r.quoted.length) {
    h += '<h3>Listed inside on-chain files</h3><ul class="places">';
    for (const q of r.quoted) {
      h += `<li class="${q.stillQuoted && q.listOk ? 'ok' : 'gone'}">${siteLabel(q.site)}<div class="path">/${esc(clean(q.path))}</div>`;
      h += `<div class="facts">${q.listOk ? 'The list itself matches its on-chain SHA-256' : 'The list could not be verified'} · set ${day(q.updatedAt)}</div>`;
      if (q.line) h += `<pre class="line">${esc(q.line)}</pre>`;
      h += `<a href="${gateway(q.site, q.path)}" target="_blank" rel="noopener">Open the list ↗</a></li>`;
    }
    h += '</ul>';
  }
  if (r.namesake.length) {
    h += '<h3>Same name, different content</h3><ul class="places">';
    for (const n of r.namesake) h += `<li class="gone">${siteLabel(n.site)}<div class="path">/${esc(clean(n.path))}</div><div class="facts">On-chain copy: ${kb(n.size)}, SHA-256 <code>${short(n.sha256, 10)}</code> — yours is ${r.size != null ? kb(r.size) : 'unknown size'}, <code>${short(r.sha256, 10)}</code></div><a href="${gateway(n.site, n.path)}" target="_blank" rel="noopener">Get the on-chain version ↗</a></li>`;
    h += '</ul>';
  }
  if (r.note) h += `<p class="more">${esc(r.note)}</p>`;
  h += `<footer><button data-act="receipt">Download receipt</button><button data-act="share">Copy re-check link</button><span class="private">Your file stayed on this device. Only its fingerprint was compared.</span></footer></article>`;
  return h;
}

function show(results) {
  state.last = results;
  const box = $('#results');
  if (results.length > 1) {
    const rows = results.map((r, i) => { const [cls, title] = verdictOf(r); return `<tr><td>${esc(r.name)}</td><td><span class="pill ${cls}">${title}</span></td><td><button data-open="${i}">Details</button></td></tr>`; }).join('');
    const n = (c) => results.filter((r) => verdictOf(r)[0] === c).length;
    box.innerHTML = `<section class="batch"><h2>${results.length} files checked</h2><p>${n('found')} found · ${n('vouched')} vouched for · ${n('differs')} different version · ${n('moved') + n('none')} not on chain</p><table>${rows}</table></section><div id="detail"></div>`;
    box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { $('#detail').innerHTML = card(results[+b.dataset.open]); wire($('#detail'), results[+b.dataset.open]); }));
  } else {
    box.innerHTML = card(results[0]);
    wire(box, results[0]);
  }
}

function wire(root, r) {
  root.querySelector('[data-act="receipt"]').onclick = () => {
    const strip = (s) => ({ name: s.name, container: s.container, processor: s.proc, processorNumber: s.procNo, circuitId: s.id });
    const out = { tool: 'Whence', chain: 'X Layer (196)', sha256: r.sha256, fileName: r.name, size: r.size, block: r.block, blockTime: r.blockTime, operators: r.operators, operatorsAgree: r.agree, checkedAt: r.checkedAt,
      stored: r.exact.map((x) => ({ ...strip(x.site), path: x.path, matches: x.stillThere, setAt: x.updatedAt, live: x.live, paidUntil: x.paidUntil, holder: x.holder })),
      listedIn: r.quoted.map((q) => ({ ...strip(q.site), path: q.path, listVerified: q.listOk, quoted: q.stillQuoted, line: q.line })),
      expectedPublisher: r.expected || null, verdict: verdictOf(r)[1] };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    a.download = `whence-receipt-${r.sha256.slice(0, 12)}.json`;
    a.click();
  };
  root.querySelector('[data-act="share"]').onclick = async (e) => {
    const url = `${location.origin}${location.pathname}?sha256=${r.sha256}${r.name ? '&name=' + encodeURIComponent(r.name) : ''}${r.expected && !r.expected.error ? '&from=' + encodeURIComponent(r.expected.name) : ''}`;
    try { await navigator.clipboard.writeText(url); e.target.textContent = 'Link copied'; } catch { prompt('Copy this link', url); }
  };
}

async function checkFiles(list) {
  const files = [...list].slice(0, 200);
  if (!files.length) return;
  $('#results').innerHTML = `<p class="busy">Fingerprinting ${files.length} file${files.length > 1 ? 's' : ''} on this device…</p>`;
  const out = [];
  for (const f of files) {
    const hash = await sha256(await f.arrayBuffer());
    $('#results').innerHTML = `<p class="busy">Looking up ${esc(f.name)} on X Layer… (${out.length + 1}/${files.length})</p>`;
    out.push(await examine(f.name, hash, f.size));
  }
  show(out);
}

async function checkHash(hash, name) {
  $('#results').innerHTML = '<p class="busy">Looking up the fingerprint on X Layer…</p>';
  show([await examine(name || '', hash.toLowerCase(), null)]);
}

// ---------- publisher kit ----------
async function makeSums(list) {
  const lines = [];
  for (const f of [...list]) lines.push(`${await sha256(await f.arrayBuffer())}  ${f.name}`);
  const text = lines.join('\n') + '\n';
  $('#sums').value = text;
  $('#sumsdl').href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  $('#sumsdl').hidden = false;
}

// ---------- wiring ----------
function setup() {
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => checkFiles(e.dataTransfer.files));
  $('#pick').onchange = (e) => checkFiles(e.target.files);
  $('#pickdir').onchange = (e) => checkFiles(e.target.files);
  $('#hashform').onsubmit = (e) => {
    e.preventDefault();
    const v = $('#hash').value.trim().replace(/^0x/i, '');
    if (/^[0-9a-f]{64}$/i.test(v)) checkHash(v);
    else $('#results').innerHTML = '<p class="busy">Paste a SHA-256 fingerprint: 64 hexadecimal characters (sha256sum, shasum -a 256 or certutil print one).</p>';
  };
  $('#refresh').onclick = refreshIndex;
  $('#from').addEventListener('input', (e) => { state.from = e.target.value.trim(); });
  $('#kit').onchange = (e) => makeSums(e.target.files);
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.pane').forEach((p) => (p.hidden = p.id !== b.dataset.pane));
  }));
}

setup();
await loadIndex();
const q = new URLSearchParams(location.search);
if (q.get('from')) { state.from = q.get('from'); $('#from').value = state.from; }
if (/^[0-9a-f]{64}$/i.test(q.get('sha256') || '')) checkHash(q.get('sha256'), q.get('name'));
