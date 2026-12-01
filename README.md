# Whence

**Where did this file come from? Drop it in — X Layer answers.**

Live: https://wktkfduf3-tech.github.io/whence/

Picture someone who has just been sent a file — a project's audit, an evidence bundle, a release, the layout files of a chip — with a message saying it is the official one. Today they can only trust the sender, and the sender is exactly the person they cannot verify.

On X Layer the proof already exists. Every file a project stores in a DeWEB container carries the SHA-256 its publisher declared on chain, and some publishers also store lists of fingerprints — `SHA256SUMS` files and release manifests. But the proof is spread across a hundred containers and no ordinary person can find it. Whence turns it into a drag and drop, and lets you name the publisher you were told the file comes from.

![Whence](docs/whence.png)

## 1. What happens when you drop a file

a. **The file stays on your device.** Whence computes its SHA-256 in the browser. Only that fingerprint is compared.

b. **It is looked up across all of DeWEB on X Layer.** The index covers 98 sites and 3,587 stored files (block 77,294,799), plus every 64-character fingerprint quoted inside small on-chain text files: 1,029 in total, of which 132 come from checksum lists and release manifests on 6 sites and 166 are the fingerprints of files that are themselves stored. "Refresh index from chain" rebuilds the file records in your browser.

c. **Name the publisher you were told.** Type its on-chain name (for example `20.2.272.tape`) — taken from the publisher's own website or account, not from whoever sent you the file. Whence reads that site's files live at a pinned block — whether or not it is in the index — and tells you plainly whether *that* publisher stores this file, or whether only other sites do.

d. **A hit is re-read live before Whence says "found".** At a fresh pinned block, Whence reads the file record (`fileInfo`), the name's activation, and the circuit holder (`ownerOf`) from two different node operators — OKX and dRPC — and reports agreement only when both return identical bytes.

e. **You get one plain answer:**

| Answer | Meaning |
|---|---|
| **From the publisher you expected** | The site you named stores this exact file. |
| **On X Layer — but not from that publisher** | Other sites store it; the one you named does not. Treat it as a copy. |
| **Found on X Layer** | This exact file is stored on chain by the site shown — its name, path, holder and the date it was set. Whether that site is the official source is the next question, which is what the publisher box is for. |
| **Vouched for on X Layer** | The file is not stored, but its fingerprint is listed inside an on-chain file (for example a `SHA256SUMS` or a release manifest). Whence downloads that list from the chain, verifies it against its own declared hash, and shows you the exact line. |
| **Not this version** | A file with the same distinctive name and a similar size is on X Layer, but its content differs from yours. Generic names such as `index.html` or `logo.png` are never used for this. |
| **Not found on X Layer** | No stored file and no on-chain list matches. |

f. **Keep the proof.** Download a JSON receipt (block, operators, every location, the publisher check), or copy a link that repeats the whole check from scratch for whoever opens it.

> A journalist is sent `methodology.md` from the Civicord evidence bundle on Holborn and St Pancras. With `20.2.272.tape` in the publisher box, Whence answers "From the publisher you expected" and shows the same fingerprint listed in the bundle's own on-chain `manifest.json`. Change one digit of a date inside the file and the answer becomes "Not this version", with a link to the real one.

## 2. For the people who publish

a. **Store the file itself**, and every copy becomes checkable with your site's name next to it.

b. **Or store one small list.** Whence reads every 64-character fingerprint quoted in small on-chain text files, so a standard `sha256sum` list is enough — TapeID already does this for its chip layout files (`bard/v8g/SHA256SUMS.txt`). The "For publishers" tab writes that list for you on your device. To withdraw a file, store the list again without its line.

## 3. What is new here

TapeKit and the SiteRegistry already expose each file's declared hash — if you already know which site and which path to ask. TapeRelay's archive checks the whitepapers it serves. Whence works the other way round: it starts from the file in your hand, searches every DeWEB file and every on-chain fingerprint list at once, checks the publisher you were told, spots a different version of the same document, and gives you a receipt.

## 4. Who it is for, and how they will find it

a. **People who receive files** — community members, journalists, buyers, HR teams checking certificates. They arrive through "check this file on Whence" links that publishers give out, and through receipts that get forwarded with a file.

b. **Publishers** — projects that ship audits, evidence bundles, releases and certificates. We reach them where they already announce releases in X Layer and TapeOut channels, and every check of their file shows their site's name to a new reader.

c. **Platforms** — wallets, exchanges, marketplaces and support desks that need to answer "is this the real file?" many times a day, through the batch mode today and an API next.

## 5. How Whence makes money (built: free tool; planned: paid tiers and prices)

a. **Free** for anyone checking a file — live today.

b. **Publisher pages** — a branded "verify our files" page and an embeddable check box for a project's own site, with an alert (email or the publisher's TapeSend key) whenever one of its stored files or lists changes: planned at **5 USDT per publisher per month**.

c. **Lookup API** — batch fingerprint lookups and signed receipts for platforms: planned at **1 USDT per 1,000 lookups**.

## 6. Why people pay, and why they come back

Forged files cost real money: a fake audit raises funds, a tampered release empties wallets, a doctored evidence file misleads a story. A publisher pays to make the honest version easy to recognise, and the alert tells them the moment something on their own site changes. People come back because every file they are sent raises the same question. Whence answers it in seconds, from reads anyone can repeat — the receipt lists the block and both operators, and the share link re-runs everything.

## 7. TapeOut and X Layer pieces used

X Layer mainnet, chain 196. Reads only.

| Contract | Address | Used for |
|---|---|---|
| SiteRegistry (DeWEB file store) | `0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6` | `pathCount`, `paths`, `fileInfo` (declared SHA-256), `read` (lists) |
| DomainBinding | `0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9` | `isContainerLive`, `containerPaidUntil` |
| Container opener (ERC-6551) | `0x536adD8F30f03b69f6fbF29d425A816A0dC50106` | `accountOf` — circuit → container, for the index and the publisher check |
| Processor factory | `0x1f09DAeFA827f02CBb40967cc91b259763760761` | `cpuAt` — processor number → address |
| Processor contracts | e.g. TapeKit (processor 6) `0x90b3ba18c32e9e9e6ea5e2cca3e68b86afbe7cdb`, FAB-Genisis (323) `0x87bfca3494aa228ff589ab9b642143a5e8c8f9a6` | `ownerOf` — who holds the circuit behind a site |

Node agreement follows TAP-10 §5: a read is adopted only when independent operators agree at the same pinned block. Whence is a static site with no off-chain assets, so it can be stored in a DeWEB container as it is.

## 8. Built for this event

Whence is a new project, written during X Layer TapeOut Accelerate (Oct–Dec 2026).

## 9. Run it locally

```
python -m http.server 8000                   # then open http://localhost:8000
python tools/build_index.py data/index.json  # rebuild the index from the chain
```

## License

MIT — see `LICENSE`.
