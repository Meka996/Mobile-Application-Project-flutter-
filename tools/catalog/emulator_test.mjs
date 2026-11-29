import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const project = 'demo-velora';
const firestore = '127.0.0.1:8080';
const auth = '127.0.0.1:9099';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, firestore,
  'Start the disposable demo-velora emulators first.');

const [{ id, before }, catalog] = await Promise.all([
  readFile(new URL('./demo-dress-migration.json', import.meta.url), 'utf8').then(JSON.parse),
  readFile(new URL('./products.json', import.meta.url), 'utf8').then(JSON.parse),
]);
const dress = catalog.find((product) => product.id === id);
const app = initializeApp({ projectId: project });
const db = getFirestore(app);
const products = db.collection('products');
const documentPrefix = `projects/${project}/databases/(default)/documents`;
const firestoreUrl = `http://${firestore}/v1/${documentPrefix}`;

function seed(args, expectedStatus = 0) {
  const processResult = spawnSync(process.execPath, [
    new URL('./seed.mjs', import.meta.url).pathname, '--project', project, ...args,
  ], { encoding: 'utf8' });
  assert.equal(processResult.status, expectedStatus, processResult.stderr);
  return expectedStatus === 0 ? JSON.parse(processResult.stdout) : processResult.stderr;
}

async function createUser(label) {
  const email = `${label}-${Date.now()}@example.test`;
  const response = await fetch(`http://${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-demo-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'local-rules-test', returnSecureToken: true }),
  });
  assert.equal(response.status, 200, 'Auth emulator could not create the test account.');
  const { localId, idToken } = await response.json();
  return { path: `users/${localId}`, email, token: idToken };
}

async function request(url, expected, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    headers,
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  });
  const error = response.status !== expected ? await response.json() : null;
  assert.equal(response.status, expected, error?.error?.message ?? url);
}

function firestoreField(value) {
  if (typeof value === 'string') return { stringValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === 'number') return { doubleValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreField) } };
  return { mapValue: { fields: fields(value) } };
}

function fields(value) {
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, firestoreField(v)]));
}

function write(path, data, { timestamp, exists, mask } = {}) {
  const operation = { update: { name: `${documentPrefix}/${path}`, fields: fields(data) } };
  if (timestamp) operation.updateTransforms = [{ fieldPath: timestamp, setToServerValue: 'REQUEST_TIME' }];
  if (mask) operation.updateMask = { fieldPaths: mask };
  if (exists !== undefined) operation.currentDocument = { exists };
  return operation;
}

function remove(path) {
  return { delete: `${documentPrefix}/${path}` };
}

function commit(user, expected, ...writes) {
  return request(`${firestoreUrl}:commit`, expected, { token: user?.token, body: { writes } });
}

try {
  assert.equal((await products.count().get()).data().count, 0, 'Use a fresh demo database.');
  await products.doc(id).create(before);
  const migration = ['--migrate-demo-dress'];
  const apply = ['--apply', '--confirm-project', project];
  assert.match(seed([], 1), /differs from the proposed plan/);
  assert.match(seed([...migration, '--apply'], 1), /matching --confirm-project/);
  const plan = seed(migration);
  assert.equal(plan.mode, 'dry-run');
  assert.equal(plan.create.length, 29);
  assert.deepEqual(plan.migrate, [id]);
  assert.equal((await products.count().get()).data().count, 1);
  const applied = seed([...migration, ...apply]);
  assert.deepEqual(applied.create, plan.create);
  assert.deepEqual(applied.migrate, plan.migrate);
  assert.equal((await products.count().get()).data().count, 30);
  const secondRun = seed(apply);
  assert.equal(secondRun.unchanged.length, 30);
  assert.equal(secondRun.create.length + secondRun.migrate.length, 0);

  await products.doc('unlisted-product').create({ note: 'test fixture' });
  assert.match(seed(apply, 1), /Preserved: unlisted-product/);
  assert.equal((await products.doc('unlisted-product').get()).exists, true);
  await products.doc('unlisted-product').delete();
  await products.doc(id).update({ stock: 12 });
  assert.match(seed([...migration, ...apply], 1), /differs from the proposed plan/);
  assert.equal((await products.doc(id).get()).data().stock, 12);
  await products.doc(id).update({ stock: dress.stock });
  console.log('Seed checks passed. Dry-run 29 creates, 1 migration. Rerun preserved all 30.');

  const [owner, other] = await Promise.all([createUser('owner'), createUser('other')]);
  const product = `products/${id}`;
  await request(`${firestoreUrl}/${product}`, 200);
  await commit(owner, 403, write(product, { stock: 1 }, { mask: ['stock'] }));
  await commit(owner, 403, write('products/new', { name: 'demo' }));
  await commit(owner, 403, remove(product));

  const profile = { name: 'Local Test', email: owner.email, phone: '' };
  await commit(owner, 403, write(owner.path, profile, { exists: false }));
  await commit(owner, 403, write(owner.path, { ...profile, email: other.email },
    { exists: false, timestamp: 'createdAt' }));
  await commit(owner, 200, write(owner.path, profile, { exists: false, timestamp: 'createdAt' }));
  await commit(owner, 200, write(owner.path, { name: 'Updated' }, { mask: ['name'] }));
  await commit(owner, 403, write(owner.path, { email: other.email }, { mask: ['email'] }));
  await request(`${firestoreUrl}/${owner.path}`, 403, { token: other.token });

  const favorite = `${owner.path}/favorites/${id}`;
  await commit(owner, 200, write(favorite, { productId: id }, { timestamp: 'addedAt' }));
  await request(`${firestoreUrl}/${favorite}`, 403, { token: other.token });
  await commit(owner, 200, remove(favorite));

  const cart = `${owner.path}/cart/test-line`;
  const variant = { productId: id, size: 'S', color: 'Rose', quantity: 2 };
  const setCart = (data) => write(cart, data, { timestamp: 'updatedAt' });
  await commit(owner, 403, setCart({ ...variant, size: 'XL' }));
  await commit(owner, 403, setCart({ ...variant, color: 'Silver' }));
  await commit(owner, 403, setCart({ ...variant, productId: 'missing' }));
  await commit(owner, 403, setCart({ ...variant, quantity: 12 }));
  await commit(owner, 200, setCart(variant));
  await commit(owner, 403, setCart({ ...variant, size: 'M' }));
  await commit(other, 403, remove(cart));
  await request(`${firestoreUrl}/${cart}`, 403, { token: other.token });

  await products.doc(id).update({ isActive: false });
  await commit(owner, 403, setCart({ ...variant, quantity: 3 }));
  await commit(owner, 200, setCart({ ...variant, quantity: 1 }));
  await commit(owner, 200, remove(cart));
  await products.doc(id).update({ isActive: true });

  const orderPath = `${owner.path}/orders/demo-order`;
  const order = { items: [{ ...variant, unitPrice: dress.price }], total: dress.price * 2, status: 'placed' };
  await commit(owner, 403, write(orderPath, order));
  await commit(owner, 200, setCart(variant));
  await commit(owner, 200, write(orderPath, order, { timestamp: 'createdAt' }), remove(cart));
  await request(`${firestoreUrl}/${cart}`, 404, { token: owner.token });
  await request(`${firestoreUrl}/${orderPath}`, 200, { token: owner.token });
  await request(`${firestoreUrl}/${orderPath}`, 403, { token: other.token });
  await commit(owner, 403, write(orderPath, { total: 1 }, { mask: ['total'] }));
  await commit(owner, 403, remove(orderPath));
  console.log('Rules checks passed. Public product reads, ownership, valid variants, stale cart cleanup and immutable orders.');
} finally {
  await db.terminate();
  await deleteApp(app);
}
