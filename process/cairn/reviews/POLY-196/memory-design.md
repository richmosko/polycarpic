# POLY-196 parser memory: where it goes, and the streaming design (architect, Addendum 3)

Measured 2026-12-18 on the lead's Mac (Node 26.14.0, 10 cores, no cgroup limit), with the shipped `server.ts` / `child.ts` / `@poly/parse` copied into a scratch tree at `baf512afe`, and two prototypes of the fix. **Mac RSS is a proxy:** it shows how memory grows with input; it does not give the box's figure. qa's container run on the built image gives the figure that counts. Peak RSS of server + child, sampled every 5 ms. Input: persona-shaped rows (about 370 B each), body sizes 1, 2, 4 and 8 MiB. A bare `node` idles at 37 MB; the server, loaded with type stripping, idles at 60 MB.

| Design | 1 MiB | 2 MiB | 4 MiB | 8 MiB | Server peak at 8 MiB | Child peak at 8 MiB |
|---|---|---|---|---|---|---|
| Shipped (`baf512afe`) | 181 | 235 | 646 | 1,192 | 766 | 506 |
| A: server relays, child whole-document (linear reads) | 121 | — | 154 | 183 | 75 | 112 |
| B: A plus a streaming child (NDJSON in, one frame per row out) | 114 | — | 125 | 137 | 69 | 68 |
| B with `--max-semi-space-size=1` on both | 116 | — | 125 | 136 | 70 | 68 |

Where the memory goes in the shipped code:
1. **Server:** `byteReader` copies its whole buffer into a new one on every socket chunk, so 8 MiB arriving in 64 KiB chunks allocates about 0.5 GB over the read. The server keeps the body, concatenates the header and body again for the child's stdin, and builds the answer with `Buffer.concat` on every stdout chunk (quadratic again). These are ArrayBuffers outside V8's heap, so no `--max-old-space-size` bounds them, and the server sets none anyway. This is why the server, not the child, was OOM-killed at 4.1 and 6.2 MB.
2. **Child:** the same `byteReader` on stdin (external memory, outside the 64 MB heap flag). Then a whole-document `TextDecoder` string, `JSON.parse` of every row at once, `JSON.stringify` of the whole answer, `TextEncoder` and `encodeFrame` copies. Peak grows with input.
3. The row array and the outgoing frame are the smaller part once the reads are linear (design A: the child still reaches 112 MB at 8 MiB).

Design B's server and child both stay within 9 MB of idle across 1 to 8 MiB. The answer from B carries the same rows as the whole-document answer (row counts equal; bytes differ by the per-row frame prefixes).
