import '../build.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const { default: worker, chunkDocument } = await import('../dist/server/index.js');

const env = {
  QDRANT_URL: 'https://qdrant.invalid', QDRANT_API_KEY: 'fixture-qdrant',
  GEMINI_API_KEY: 'fixture-gemini', SCOPE_SECRET: 'a'.repeat(32)
};

function request(path, body, config = env) {
  return worker.fetch(new Request('https://app.test' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : {}), config);
}

test('chunking respects Markdown headings and 50-word overlap', () => {
  const words = Array.from({ length: 401 }, (_, index) => 'word' + index);
  const chunks = chunkDocument('# Alpha\n' + words.join(' ') + '\n# Beta\nNext section', 'Title');
  assert.deepEqual(chunks.map((c) => c.section), ['Alpha', 'Alpha', 'Beta']);
  assert.equal(chunks[0].text.split(' ').length, 400);
  assert.equal(chunks[1].text.split(' ')[0], 'word350');
  assert.deepEqual(chunks.map((c) => c.position), [1, 2, 3]);
});

test('first screen and assets respond, and missing configuration is explicit', async () => {
  for (const path of ['/', '/app.js', '/style.css', '/favicon.svg', '/sample.txt']) {
    assert.equal((await request(path, null, {})).status, 200);
  }
  assert.equal((await (await request('/api/status', null, {})).json()).configured, false);
  assert.equal((await request('/api/index', { text: 'hello' }, {})).status, 503);
});

test('request contract from ingestion through filtered retrieval, rerank, claims, no-answer and cleanup', async (t) => {
  const vector = Array(768).fill(0.5);
  let points = [];
  let collectionExists = false;
  let scopeIndexExists = false;
  let responseMode = 'answer';
  let modelCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = init.body && JSON.parse(init.body);
    if (url.endsWith('/collections/sourcebench_v1')) {
      if (init.method === 'GET') {
        return collectionExists ? Response.json({ result: {
          config: { params: { vectors: { size: 768, distance: 'Cosine' } } },
          payload_schema: scopeIndexExists ? { corpus: { data_type: 'keyword' } } : {}
        } }) : new Response(null, { status: 404 });
      }
      assert.equal(init.method, 'PUT');
      assert.deepEqual(body, { vectors: { size: 768, distance: 'Cosine' } });
      collectionExists = true;
      return Response.json({ result: true });
    }
    if (url.endsWith('/index?wait=true')) {
      assert.deepEqual(body, { field_name: 'corpus', field_schema: 'keyword' });
      scopeIndexExists = true;
      return Response.json({ result: true });
    }
    if (url.endsWith(':batchEmbedContents')) {
      assert.equal(init.headers['x-goog-api-key'], env.GEMINI_API_KEY);
      assert.equal(body.requests[0].taskType, 'RETRIEVAL_DOCUMENT');
      return Response.json({ embeddings: body.requests.map(() => ({ values: vector })) });
    }
    if (url.endsWith('/points?wait=true')) {
      assert.equal(scopeIndexExists, true);
      assert.equal(init.headers['api-key'], env.QDRANT_API_KEY);
      points.push(...body.points);
      return Response.json({ status: 'ok' });
    }
    if (url.endsWith(':embedContent')) {
      assert.equal(body.taskType, 'RETRIEVAL_QUERY');
      return Response.json({ embedding: { values: vector } });
    }
    if (url.endsWith('/points/query')) {
      const corpus = body.filter.must[0].match.value;
      return Response.json({ result: { points: points.filter((item) => item.payload.corpus === corpus)
        .map(({ payload }, index) => ({ payload, score: 1 - index * 0.1 })) } });
    }
    if (url.endsWith('/points/delete?wait=true')) {
      points = points.filter((item) => item.payload.corpus !== body.filter.must[0].match.value);
      return Response.json({ status: 'ok' });
    }
    assert.match(url, /:generateContent$/);
    modelCalls++;
    const prompt = JSON.parse(body.contents[0].parts[0].text);
    const rerank = body.systemInstruction.parts[0].text.startsWith('Rank');
    if (!rerank) assert.equal(prompt.passages[0].section, 'Borrowing');
    const value = rerank ? (responseMode === 'answer' ? [2, 1, 99, 2] : [])
      : [{ text: 'Up to six books.', citations: [1, 999] }, { text: 'Invented claim.', citations: [500] }];
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 } });
  });

  const indexed = await request('/api/index', { title: 'Library', text: '# Hours\nOpen Mondays.\n# Borrowing\nSix books.' });
  assert.equal(indexed.status, 200);
  const { corpus, count } = await indexed.json();
  assert.equal(count, 2);
  const other = await (await request('/api/index', { title: 'Private', text: 'Never show this.' })).json();
  const question = 'How many books?';
  const answer = await (await request('/api/ask', { corpus, question })).json();
  assert.equal(answer.answer, 'Up to six books. [1]');
  assert.deepEqual(answer.retrieved.map((item) => item.section), ['Hours', 'Borrowing']);
  assert.deepEqual(answer.reranked.map((item) => item.section), ['Borrowing', 'Hours']);
  assert.deepEqual(answer.sources.map((item) => [item.citation, item.position]), [[1, 2]]);
  assert.equal(answer.usage.input, 200);
  assert.equal(modelCalls, 2);
  responseMode = 'empty';
  const absent = await (await request('/api/ask', { corpus, question: 'How much does printing cost?' })).json();
  assert.equal(absent.sources.length, 0);
  assert.match(absent.answer, /couldn’t find enough information/);
  assert.equal(modelCalls, 3);
  const invalid = corpus.slice(0, -1) + (corpus.endsWith('0') ? '1' : '0');
  assert.equal((await request('/api/ask', { corpus: invalid, question })).status, 403);
  assert.equal((await request('/api/delete', { corpus })).status, 200);
  assert.equal(points.length, 1);
  assert.match(other.corpus, new RegExp('^' + points[0].payload.corpus));
});
