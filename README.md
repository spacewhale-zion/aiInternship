# Sourcebench

A Mini RAG assessment app for indexing pasted text, querying it, and showing the evidence behind each answer.

- Live app: https://aiinternship-ez8n.onrender.com/
- Render deployment: https://aiinternship-ez8n.onrender.com
- Candidate: Aryan Raj
- Resume:https://drive.google.com/file/d/1z4z3okYuc9k3TEnuiGuAacLVjPhozGca/view?usp=drive_link

## Quick start

Requires Node.js 22+ and a Qdrant Cloud cluster. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey) and get the HTTPS cluster endpoint and a database read/write key from [Qdrant Cloud](https://cloud.qdrant.io/).

```sh
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `SCOPE_SECRET` to the generated value and fill in the provider settings in `.env`. Use the cluster endpoint for `QDRANT_URL` and include its port if the dashboard provides one.

```sh
npm run dev
```

Open [localhost:3000](http://127.0.0.1:3000). Select **Load sample**, **Index document**, and **Ask**. The sources panel links each generated citation to its passage. **Remove index** deletes the indexed text from Qdrant.

## Architecture

```mermaid
flowchart TD
  Input["Pasted document"] --> Chunk["Section-aware chunks"]
  Chunk --> Embed["Gemini document embeddings"]
  Embed --> Store["Qdrant cosine index"]
  Question["Question"] --> QueryEmbed["Gemini query embedding"]
  QueryEmbed --> Retrieve["Corpus-filtered top 10"]
  Store --> Retrieve
  Retrieve --> Rerank["Gemini reranks and selects up to four"]
  Rerank --> Answer["Gemini returns claims with evidence IDs"]
  Answer --> Display["Inline citations, sources, and ranking trace"]
```

The browser calls the Worker using same-origin JSON endpoints. API keys and the scope signing key live in server environment secrets. A signed, unguessable corpus token limits each query and deletion to the document indexed in that session. Logs record request stage, status, and duration without document text, queries, or credentials.

## Index configuration

| Setting | Value |
| --- | --- |
| Collection | `sourcebench_v1`, override with `QDRANT_COLLECTION` |
| Embeddings | Gemini `gemini-embedding-001`, 768-dimensional unnamed vectors |
| Distance | Cosine |
| Scope filter | Keyword payload index on `corpus` |
| Chunking | Markdown heading boundaries, 400 whitespace-delimited words per window, 50 words of overlap within a section |
| Payload | `corpus`, `source`, `title`, `section`, one-based `position`, `text` |
| Upsert strategy | Batch embeddings, then one synchronous upsert of all chunks. Point IDs derive from corpus UUID and chunk position. Reindexing creates a new corpus, then removes the previous one after the new write succeeds. |
| Retrieval | Up to 10 nearest neighbors filtered by the signed corpus ID |
| Reranking | Gemini listwise relevance ranking. Irrelevant passages are discarded and the first four valid IDs are retained. |
| Answer | Gemini returns structured claims and evidence IDs. The server renders citation markers and drops claims without valid IDs. Empty or insufficient evidence produces an explicit no-answer result. |
| Chat model | Hosted demo uses Gemini 3.1 Flash-Lite. Local development defaults to Gemini 3.5 Flash-Lite. Set `GEMINI_CHAT_MODEL` to override it. |

## Deploy

The first ingest creates the Qdrant collection and its corpus filter index if needed. To provision it ahead of time, run `node --env-file=.env scripts/setup-index.mjs`. Run `npm run build` to produce a Cloudflare Worker deployment. Deploy `dist/server/index.js` with its generated `assets.js` module, and set `GEMINI_API_KEY`, `QDRANT_URL`, `QDRANT_API_KEY`, and `SCOPE_SECRET` in the host's environment. Optional settings are in `.env.example`. A green service configuration message confirms the variables are present. A successful query is the runtime connectivity check.

The hosted demo uses the Qdrant Cloud and Gemini free tiers. Its cost settings use zero per-token rates and it still reports estimated token counts. Gemini can return quota errors because the demo shares one project quota across visitors.

## Evaluation

```sh
npm test
npm run eval -- http://127.0.0.1:3000
```

To evaluate the public demo, pass its live URL in place of the local URL.

The automated tests check the HTTP pipeline against provider fixtures. The live gold-set runner in `eval/run.mjs` indexes the bundled library handbook, asks the five questions in `eval/gold.json`, and deletes its index on completion. Four cases require a correct answer with the matching section cited. One requires abstention. It reports success rate, section recall for retrieval, and section precision for citations. The runner retries a temporary service failure once and waits 65 seconds before retrying a quota-limited case.

### Live results

On 9 December 2026, all five cases passed at least once across three live runs using Gemini 3.6 Flash and 3.1 Flash-Lite. The individual runs scored 3/5, 1/5, and 3/5. The incomplete cases encountered Gemini rate limits or timeouts. Each successful answerable case had 100% retrieval section recall and 100% citation section precision on its passing attempt.

| Question | Verified result | Model used for this result |
| --- | --- | --- |
| How many books can a member borrow? | Six standard books, with a citation | Gemini 3.1 Flash-Lite |
| What time does the library close on Saturdays? | 2:00 p.m., with a citation | Gemini 3.6 Flash |
| How long can a member reserve a study room each day? | Up to two hours, with a citation | Gemini 3.6 Flash |
| When does coding workshop registration open? | Seven days before the workshop, with a citation | Gemini 3.1 Flash-Lite |
| How much does it cost to print a color page? | Abstained because the handbook does not say | Gemini 3.1 Flash-Lite |

## Remarks

- One text document per browser session. The browser keeps the corpus token in memory. Use **Remove index** before closing if the data should be deleted. Abandoned corpora require operator cleanup.
- Whitespace chunking is suited to the English demo corpus. Token-aware windows would improve long unbroken strings and languages without whitespace word boundaries.
- Reranking and generation are independent model calls. This makes the evidence trace clear and adds latency. The numeric values in the trace are retrieval cosine scores.
- The server checks citation IDs. It cannot guarantee that the cited text entails every claim. The gold set checks answer text and citation sections for the sample corpus.
- Cost is an estimate based on configurable rates. Embedding usage is estimated from UTF-8 length. The generation stages use provider token counts when available.
- Add per-viewer quotas and automatic retention before broad public use. The current deployment uses bounded requests and is intended for a small assessment audience.
- Implementation is original. The app uses the public Gemini and Qdrant REST APIs and has no third-party template.

## API references

- [Gemini API documentation](https://ai.google.dev/gemini-api/docs)
- [Qdrant API reference](https://api.qdrant.tech/)
