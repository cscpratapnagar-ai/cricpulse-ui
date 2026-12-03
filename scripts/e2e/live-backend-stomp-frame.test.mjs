import test from 'node:test';
import assert from 'node:assert/strict';

function parseStompFrame(raw) {
  const frame = String(raw).replace(/\r\n/g, '\n').replace(/^\n+/, '');
  const separator = frame.indexOf('\n\n');
  if (separator < 0) return null;
  const lines = frame.slice(0, separator).split('\n');
  const command = lines.shift()?.trim();
  if (!command) return null;
  const headers = {};
  for (const line of lines) {
    if (!line) continue;
    const index = line.indexOf(':');
    if (index <= 0) continue;
    const key = line.slice(0, index);
    if (!(key in headers)) headers[key] = line.slice(index + 1);
  }
  const body = frame
    .slice(separator + 2)
    .split('\0', 1)[0]
    .trim();
  return { command, headers, body };
}

test('parses CRLF CONNECTED frames', () => {
  const parsed = parseStompFrame('CONNECTED\r\nversion:1.2\r\nheart-beat:0,0\r\n\r\n\0');
  assert.equal(parsed.command, 'CONNECTED');
  assert.equal(parsed.headers.version, '1.2');
});

test('parses MESSAGE destination and JSON body', () => {
  const payload = JSON.stringify({ inningsId: 'innings-1', eventVersion: 12 });
  const parsed = parseStompFrame(
    'MESSAGE\ndestination:/topic/public/innings/innings-1\ncontent-type:application/json\n\n' +
      payload +
      '\0',
  );
  assert.equal(parsed.command, 'MESSAGE');
  assert.equal(parsed.headers.destination, '/topic/public/innings/innings-1');
  assert.deepEqual(JSON.parse(parsed.body), { inningsId: 'innings-1', eventVersion: 12 });
});

test('keeps the first duplicate header and rejects incomplete frames', () => {
  const parsed = parseStompFrame('MESSAGE\ndestination:/topic/a\ndestination:/topic/b\n\n{}\0');
  assert.equal(parsed.headers.destination, '/topic/a');
  assert.equal(parseStompFrame('MESSAGE\ndestination:/topic/a'), null);
  assert.equal(parseStompFrame('\n\n'), null);
});
