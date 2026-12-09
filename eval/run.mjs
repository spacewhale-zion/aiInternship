import { readFile } from 'node:fs/promises';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const gold = JSON.parse(await readFile(new URL('gold.json', import.meta.url)));
const text = await readFile(new URL('../public/sample.txt', import.meta.url), 'utf8');

async function post(path, body) {
  const response = await fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(70000)
  });
  const data = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(`${path} returned ${response.status}. ${data.error}`), { status: response.status });
  }
  return data;
}

async function ask(corpus, question) {
  try {
    return await post('/api/ask', { corpus, question });
  } catch (error) {
    const delay = { 502: 1000, 503: 65000 }[error.status];
    if (!delay) throw error;
    console.error(`Retrying "${question}" in ${delay / 1000}s after HTTP ${error.status}.`);
    await new Promise((resolve) => setTimeout(resolve, delay));
    return post('/api/ask', { corpus, question });
  }
}

const { corpus } = await post('/api/index', { text, title: 'Orchard Library handbook' });
const rows = [];
try {
  for (const item of gold) {
    let result;
    try {
      result = await ask(corpus, item.question);
    } catch (error) {
      rows.push({ question: item.question, pass: false, error: error.message });
      continue;
    }
    const retrieved = new Set(result.retrieved.map((p) => p.section));
    const citations = new Set(result.sources.map((p) => p.section));
    const retrievalRecall = item.sections.length
      ? item.sections.filter((section) => retrieved.has(section)).length / item.sections.length : null;
    const citationPrecision = citations.size
      ? [...citations].filter((section) => item.sections.includes(section)).length / citations.size : null;
    const pass = item.sections.length
      ? new RegExp(item.match, 'i').test(result.answer) && citationPrecision === 1
        && item.sections.every((section) => citations.has(section))
      : result.sources.length === 0 && /couldn’t find enough information/.test(result.answer);
    rows.push({ question: item.question, pass, retrievalRecall, citationPrecision, response: result.answer });
  }
  console.log(JSON.stringify({ success: rows.filter((row) => row.pass).length, total: gold.length, cases: rows }, null, 2));
  if (rows.some((row) => !row.pass)) process.exitCode = 1;
} finally {
  await post('/api/delete', { corpus });
}
