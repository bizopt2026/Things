import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, manifest, notesFor, versionsAgree } from './release-manifest.mjs';

const LOG = '# 바뀐 내용\n\n설명\n\n## 0.2.1\n\n- 달력을 고쳤습니다\n- 둘째\n\n## 0.2.0\n\n- 업데이트 버튼\n';
const CARGO = '[package]\nname = "todo-shell"\nversion = "0.2.1"\n\n[dependencies]\ntauri = { version = "2" }\n';

test('isNewer compares the three numbers, not text', () => {
  assert.equal(isNewer('0.2.1', '0.2.0'), true);
  assert.equal(isNewer('0.10.0', '0.9.0'), true);
  assert.equal(isNewer('1.0.0', '0.9.9'), true);
  assert.equal(isNewer('0.2.0', '0.2.0'), false);
  assert.equal(isNewer('0.1.9', '0.2.0'), false);
  assert.equal(isNewer('0.2.0', null), true);
  assert.equal(isNewer('0.2.0', 'garbage'), true);
  assert.throws(() => isNewer('0.2', '0.1.0'));
});

test('notesFor takes only that version\'s lines', () => {
  assert.equal(notesFor(LOG, '0.2.1'), '- 달력을 고쳤습니다\n- 둘째');
  assert.equal(notesFor(LOG, '0.2.0'), '- 업데이트 버튼');
  assert.equal(notesFor(LOG, '0.3.0'), '');
});

test('manifest points at the placeholder host and the fixed installer path', () => {
  const m = manifest({ version: '0.2.1', notes: '- 고침', signature: 'c2ln\n', date: '2026-12-11T00:00:00Z' });
  assert.deepEqual(m, {
    version: '0.2.1', notes: '- 고침', pub_date: '2026-12-11T00:00:00Z',
    platforms: { 'windows-x86_64': { signature: 'c2ln', url: 'https://download.invalid/download/ddingz-windows-setup.exe?v=0.2.1' } },
  });
  assert.throws(() => manifest({ version: '0.2.1', notes: '', signature: '  ', date: '2026-12-11T00:00:00Z' }));
});

test('versionsAgree names what is out of step', () => {
  assert.equal(versionsAgree('0.2.1', CARGO, LOG), null);
  assert.match(versionsAgree('0.2.2', CARGO, LOG), /Cargo\.toml/);
  assert.match(versionsAgree('0.2.1', CARGO, LOG.replace('## 0.2.1', '## 0.2.9')), /CHANGELOG/);
  assert.match(versionsAgree('0.2.0', CARGO.replace('0.2.1', '0.2.0'), LOG), /CHANGELOG/);
});
