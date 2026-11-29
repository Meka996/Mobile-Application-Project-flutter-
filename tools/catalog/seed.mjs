import { readFile, stat } from 'node:fs/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const liveProject = 'velora-fashion-store-a181a';
const demoProject = 'demo-velora';
const categories = ['Dresses', 'Jackets', 'Shoes', 'Bags', 'Tops', 'Pants'];
const productKeys = [
  'name', 'description', 'price', 'category', 'imageUrls',
  'sizes', 'colors', 'stock', 'isActive',
].sort();

async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function isLabel(value) {
  return typeof value === 'string' && value.length > 0 && value === value.trim();
}

function isOptionList(values) {
  return Array.isArray(values) && values.length > 0 &&
    values.every(isLabel) && new Set(values).size === values.length;
}

async function validateCatalog() {
  const records = await readJson('./products.json');
  requireCondition(Array.isArray(records) && records.length === 30,
    'The catalog must contain 30 products.');
  const catalog = new Map();
  const totals = Object.fromEntries(categories.map((category) => [category, 0]));
  for (const { id, ...product } of records) {
    requireCondition(typeof id === 'string' && /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(id),
      'Invalid product document ID.');
    requireCondition(!catalog.has(id), `Duplicate product ID ${id}.`);
    requireCondition(isDeepStrictEqual(Object.keys(product).sort(), productKeys),
      `${id} has unexpected or missing product fields.`);
    const { name, description, price, category, imageUrls, sizes, colors, stock, isActive } = product;
    requireCondition(isLabel(name) && isLabel(description), `${id} needs a name and description.`);
    requireCondition(Number.isFinite(price) && price >= 0.01 &&
      Math.abs(price * 100 - Math.round(price * 100)) < 0.000001,
    `${id} must have a positive USD price with at most two decimals.`);
    requireCondition(categories.includes(category), `${id} has an unknown category.`);
    requireCondition(isOptionList(sizes) && isOptionList(colors),
      `${id} needs nonempty, distinct sizes and colors.`);
    requireCondition(Number.isSafeInteger(stock) && stock > 0 && isActive === true,
      `${id} must be active with positive integer stock.`);
    const image = `assets/images/products/${id}.jpg`;
    requireCondition(isDeepStrictEqual(imageUrls, [image]), `${id} has an invalid image reference.`);
    const asset = await stat(new URL(`../../${image}`, import.meta.url));
    requireCondition(asset.isFile() && asset.size > 0, `${id} is missing its bundled image.`);
    catalog.set(id, product);
    totals[category]++;
  }
  requireCondition(categories.every((category) => totals[category] === 5),
    'Every category must have five products.');
  return { catalog, totals };
}

function matchesRevision(document, timestamp) {
  // Compare all nine fractional digits, including trailing zeros.
  const [, second, fraction] = /^(.*)\.(\d{1,9})Z$/.exec(timestamp) ?? [];
  return second && document.updateTime.seconds === Date.parse(`${second}Z`) / 1000 &&
    document.updateTime.nanoseconds === Number(fraction.padEnd(9, '0'));
}

function planWrites(snapshot, catalog, migration, { applyMigration, isDemo }) {
  const plan = { create: [], migrate: [], unchanged: [] };
  const existing = new Map(snapshot.docs.map((document) => [document.id, document]));
  const unexpected = [...existing.keys()].filter((id) => !catalog.has(id));
  requireCondition(unexpected.length === 0,
    `Unlisted product IDs would exceed the intended catalog total. Preserved: ${unexpected.join(', ')}.`);
  for (const [id, product] of catalog) {
    const document = existing.get(id);
    if (!document) {
      requireCondition(id !== migration.id || isDemo,
        `${id} is missing from the live project. Recheck the migration before applying.`);
      plan.create.push(id);
    } else if (isDeepStrictEqual(document.data(), product)) {
      plan.unchanged.push(id);
    } else if (id === migration.id && applyMigration &&
      isDeepStrictEqual(document.data(), migration.before) &&
      (isDemo || matchesRevision(document, migration.updateTime))) {
      plan.migrate.push(id);
    } else {
      throw new Error(`Existing product ${id} differs from the proposed plan. No changes made.`);
    }
  }
  return plan;
}

async function main() {
  const { values } = parseArgs({
    options: {
      project: { type: 'string' },
      'validate-only': { type: 'boolean' },
      apply: { type: 'boolean' },
      'migrate-demo-dress': { type: 'boolean' },
      'confirm-project': { type: 'string' },
    },
  });
  const { catalog, totals } = await validateCatalog();
  if (values['validate-only']) {
    requireCondition(Object.keys(values).length === 1, '--validate-only runs on its own.');
    console.log(JSON.stringify({ mode: 'validate-only', count: catalog.size, categories: totals }, null, 2));
    return;
  }

  const projectId = values.project;
  const isDemo = projectId === demoProject;
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  requireCondition(projectId === liveProject || isDemo, 'Specify an approved project with --project.');
  if (isDemo) {
    requireCondition(/^127\.0\.0\.1:\d+$/.test(emulator ?? ''),
      'The demo project requires an explicit loopback FIRESTORE_EMULATOR_HOST.');
  } else {
    requireCondition(emulator === undefined, 'Unset FIRESTORE_EMULATOR_HOST for the live project.');
  }
  if (values.apply) {
    requireCondition(values['confirm-project'] === projectId, '--apply requires matching --confirm-project.');
  }

  const migration = await readJson('./demo-dress-migration.json');
  requireCondition(migration.id === 'demo_dress_001' && catalog.has(migration.id),
    'The migration must reference the reviewed dress document.');
  const { applicationDefault, deleteApp, initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp(isDemo
    ? { projectId }
    : { projectId, credential: applicationDefault() });
  const db = getFirestore(app);
  try {
    const products = db.collection('products');
    const options = { applyMigration: values['migrate-demo-dress'], isDemo };
    const plan = values.apply
      ? await db.runTransaction(async (transaction) => {
        const approved = planWrites(await transaction.get(products), catalog, migration, options);
        for (const id of approved.create) transaction.create(products.doc(id), catalog.get(id));
        for (const id of approved.migrate) transaction.set(products.doc(id), catalog.get(id));
        return approved;
      })
      : planWrites(await products.get(), catalog, migration, options);
    console.log(JSON.stringify({
      mode: values.apply ? 'applied' : 'dry-run',
      project: projectId,
      database: '(default)',
      categories: totals,
      ...plan,
    }, null, 2));
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
