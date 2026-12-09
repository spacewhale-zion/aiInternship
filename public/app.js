const get = (id) => document.getElementById(id);
let corpus = null;
let indexed = null;
let busy = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function message(id, text, error = false) {
  const node = get(id);
  node.textContent = text;
  node.dataset.error = String(error);
}

function refresh() {
  const edited = indexed && (indexed.title !== get('title').value || indexed.text !== get('document').value);
  get('index').disabled = busy || !get('document').value.trim() || Boolean(indexed && !edited);
  get('clear').disabled = !corpus || busy;
  get('ask').disabled = !corpus || Boolean(edited) || busy || !get('question').value.trim();
  get('run-demo').disabled = busy;
  get('sample').disabled = busy;
  get('document').readOnly = busy;
  get('title').readOnly = busy;
  get('question').readOnly = busy;
  return edited;
}

async function api(path, body) {
  const response = await fetch(path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request failed.');
  return data;
}

function stats(data) {
  const { embedding, input, output, usd } = data.usage;
  return `${(data.durationMs / 1000).toFixed(2)} s · ~${embedding} embedding tokens · ${input} in / ${output} out · ~$ ${usd.toFixed(6)}`;
}

function clearAnswer(text) {
  get('answer').replaceChildren(element('p', text, 'muted'));
  get('sources').hidden = true;
  get('trace').hidden = true;
  message('query-stats', '');
}

function render(result) {
  const answer = get('answer');
  answer.replaceChildren();
  for (const line of result.answer.split('\n')) {
    const p = element('p');
    for (const part of line.split(/(\[\d+\])/g)) {
      if (/^\[\d+\]$/.test(part)) {
        const link = element('a', part, 'citation');
        link.href = '#citation-' + part.slice(1, -1);
        p.append(link);
      } else {
        p.append(document.createTextNode(part));
      }
    }
    answer.append(p);
  }
  const sourceList = get('source-list');
  sourceList.replaceChildren();
  for (const source of result.sources) {
    const card = element('article', '', 'source-card');
    card.id = 'citation-' + source.citation;
    card.tabIndex = -1;
    card.append(element('strong', `[${source.citation}] ${source.title}`),
      element('div', `${source.source} · ${source.section} · chunk ${source.position}`, 'source-meta'),
      element('p', source.text));
    sourceList.append(card);
  }
  get('sources').hidden = !result.sources.length;
  for (const name of ['retrieved', 'reranked']) {
    const list = get(name);
    message(name + '-count', `(${result[name].length})`);
    list.replaceChildren(...result[name].map((passage) => {
      const li = element('li', `${passage.section} · chunk ${passage.position} · cosine ${passage.score.toFixed(3)}`);
      li.append(element('p', passage.text));
      return li;
    }));
  }
  get('trace').hidden = false;
  const labels = { retrievalMs: 'retrieve', rerankMs: 'rerank', answerMs: 'answer' };
  const stages = Object.entries(result.timing).map(([stage, ms]) => `${labels[stage]} ${ms} ms`);
  message('query-stats', [stats(result), ...stages].join(' · '));
}

async function loadSample() {
  const response = await fetch('/sample.txt');
  if (!response.ok) throw new Error('Sample could not be loaded.');
  get('document').value = await response.text();
  get('title').value = 'Orchard Library handbook';
  get('question').value = 'How many books can a member borrow at once?';
}

async function indexDocument() {
  const title = get('title').value;
  const text = get('document').value;
  message('index-status', 'Embedding and saving chunks…');
  const data = await api('/api/index', { title, text, corpus });
  corpus = data.corpus;
  indexed = { title, text, count: data.count };
  message('index-status', `${data.count} chunks indexed · ${stats(data)}${data.cleanupWarning ? ' · Previous index cleanup failed.' : ''}`);
  clearAnswer('Ask a question about the indexed document.');
}

async function askQuestion() {
  clearAnswer('Retrieving, reranking, and checking the evidence…');
  try {
    render(await api('/api/ask', { corpus, question: get('question').value }));
  } catch (error) {
    clearAnswer(error.message);
    get('answer').firstChild.dataset.error = 'true';
    throw error;
  }
}

get('run-demo').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  refresh();
  let stage = 'Loading sample';
  try {
    message('connection', stage + '…');
    await loadSample();
    stage = 'Indexing sample';
    message('connection', stage + '…');
    if (!indexed || indexed.title !== get('title').value || indexed.text !== get('document').value) {
      await indexDocument();
    } else {
      message('index-status', `${indexed.count} chunks indexed.`);
    }
    stage = 'Asking sample question';
    message('connection', stage + '…');
    await askQuestion();
    message('connection', 'Demo complete. See the answer and cited sources below.');
  } catch (error) {
    const failure = `${stage} failed. ${error.message}`;
    if (stage === 'Indexing sample') message('index-status', error.message, true);
    message('connection', failure, true);
  } finally {
    busy = false;
    refresh();
  }
});

for (const field of ['title', 'document', 'question']) {
  get(field).addEventListener('input', () => {
    const edited = refresh();
    if (field !== 'question' && indexed) {
      message('index-status', edited ? 'Index the edited document before asking a question.' : `${indexed.count} chunks indexed.`);
    }
  });
}

get('sample').addEventListener('click', async () => {
  busy = true;
  refresh();
  try {
    await loadSample();
    message('index-status', 'Sample loaded. Select Index document to continue.');
  } catch (error) {
    message('index-status', error.message, true);
  } finally {
    busy = false;
    refresh();
  }
});

get('index-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (get('index').disabled) return;
  busy = true;
  refresh();
  try {
    await indexDocument();
    get('question').focus();
  } catch (error) {
    message('index-status', error.message, true);
  } finally {
    busy = false;
    refresh();
  }
});

get('question-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (get('ask').disabled) return;
  busy = true;
  refresh();
  try {
    await askQuestion();
  } catch {
    // The answer panel already displays the request error.
  } finally {
    busy = false;
    refresh();
  }
});

get('clear').addEventListener('click', async () => {
  busy = true;
  refresh();
  try {
    await api('/api/delete', { corpus });
    corpus = null;
    indexed = null;
    clearAnswer('Index a document to get started.');
    message('index-status', 'Index removed.');
  } catch (error) {
    message('index-status', error.message, true);
  } finally {
    busy = false;
    refresh();
  }
});

refresh();
