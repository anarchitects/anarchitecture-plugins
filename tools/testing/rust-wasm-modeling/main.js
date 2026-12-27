import * as core from '@anarchitects/modeling-core';
import * as meta from '@anarchitects/modeling-metamodel';

function check(value, label) {
  if (!value) throw new Error(label);
}

function before(call) {
  try {
    call();
  } catch (error) {
    check(error.message.includes('await init()'), error.message);
    return;
  }
  throw new Error('Synchronous call succeeded before initialization');
}

async function rejects(promise, match) {
  try {
    await promise;
  } catch (error) {
    check(match(error), String(error));
    return;
  }
  throw new Error('Expected initialization failure');
}

async function exercise() {
  const identity = () => core.createModelId('001');
  const reference = () =>
    meta.packReference({ id: 'catalog', version: '1', contractVersion: '1' });
  before(identity);
  before(reference);
  const first = meta.init();
  check(first === meta.init(), 'Concurrent initialization was not shared');
  await rejects(first, (error) => error.message.includes('HTTP 503'));
  before(reference);
  await rejects(
    meta.init(),
    (error) => error instanceof WebAssembly.CompileError
  );
  before(reference);
  await meta.init();
  await meta.init();
  check(
    meta.openDocumentSession({}).checkpoint !== undefined,
    'Missing internal core'
  );
  before(identity);
  await core.init();
  return identity() + ' ' + reference().id;
}

const result = await exercise().catch((error) => 'failed: ' + String(error));
document.body.textContent = result;
await fetch('./result/' + encodeURIComponent(result), { method: 'POST' });
