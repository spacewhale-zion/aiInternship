const { QDRANT_URL, QDRANT_API_KEY, QDRANT_COLLECTION = 'sourcebench_v1' } = process.env;
if (!QDRANT_URL || !QDRANT_API_KEY) throw new Error('Set QDRANT_URL and QDRANT_API_KEY first.');
const url = `${QDRANT_URL.replace(/\/+$/, '')}/collections/${encodeURIComponent(QDRANT_COLLECTION)}`;
const headers = { 'api-key': QDRANT_API_KEY, 'Content-Type': 'application/json' };
async function check(response, action) {
  if (!response.ok) throw new Error(`${action} failed with HTTP ${response.status}.`);
  return response.json();
}
let collection = await fetch(url, { headers });
if (collection.status === 404) {
  const created = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({
    vectors: { size: 768, distance: 'Cosine' }
  }) });
  if (created.status !== 409) await check(created, 'Create collection');
  collection = await fetch(url, { headers });
}
const { result } = await check(collection, 'Read collection');
const vector = result.config.params.vectors;
if (vector.size !== 768 || vector.distance !== 'Cosine') {
  throw new Error('The collection must use 768-dimensional unnamed vectors with Cosine distance.');
}
if (result.payload_schema?.corpus?.data_type !== 'keyword') {
  await check(await fetch(url + '/index?wait=true', {
    method: 'PUT', headers, body: JSON.stringify({ field_name: 'corpus', field_schema: 'keyword' })
  }), 'Create corpus payload index');
}
console.log(`Collection ${QDRANT_COLLECTION} is ready.`);
