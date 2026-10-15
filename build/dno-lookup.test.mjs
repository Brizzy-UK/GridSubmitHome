// Run: npm run test:dno
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

await import(path.resolve(import.meta.dirname, '..', 'assets', 'dno.js'));
const { lookupMpan, lookupPostcode, LICENCE_AREAS, POSTCODE_AREAS, POSTCODE_DISTRICTS, DNOS, dnoHref } = globalThis.GS_DNO;

// Synthetic MPANs only: a distributor ID followed by filler digits.
const core = (id) => String(id) + '00000000001';

const EXPECTED = {
  10: 'ukpn', 11: 'nged', 12: 'ukpn', 13: 'spen', 14: 'nged', 15: 'npg', 16: 'enwl',
  17: 'ssen', 18: 'spen', 19: 'ukpn', 20: 'ssen', 21: 'nged', 22: 'nged', 23: 'npg',
};

test('every distributor ID 10-23 maps to the right DNO', () => {
  for (const [id, slug] of Object.entries(EXPECTED)) {
    const r = lookupMpan(core(id));
    assert.equal(r.ok, true, `ID ${id}`);
    assert.equal(r.result.slug, slug, `ID ${id}`);
    assert.equal(r.result.id, Number(id));
  }
});

test('13-digit core with spaces, hyphens and a leading S', () => {
  assert.equal(lookupMpan('16 0000 0000 001').result.slug, 'enwl');
  assert.equal(lookupMpan('16-0000-0000-001').result.slug, 'enwl');
  assert.equal(lookupMpan('S 1600000000001').result.slug, 'enwl');
  assert.equal(lookupMpan('s1600000000001').result.slug, 'enwl');
  assert.equal(lookupMpan('  1600000000001  ').result.slug, 'enwl');
});

test('21-digit full MPAN uses the last 13 digits', () => {
  // Top line (profile class, MTC, LLFC) deliberately starts with digits that
  // would map to a different DNO if read from the front.
  assert.equal(lookupMpan('01 801 123 1300000000001').result.slug, 'spen');
  assert.equal(lookupMpan('S 01 801 123 13 0000 0000 001').result.slug, 'spen');
  assert.equal(lookupMpan('208011231300000000001').result.slug, 'spen');
});

test('rejects bad input with a reason', () => {
  assert.equal(lookupMpan('').reason, 'empty');
  assert.equal(lookupMpan('   ').reason, 'empty');
  assert.equal(lookupMpan('16000').reason, 'length');
  assert.equal(lookupMpan('16000000000012').reason, 'length'); // 14 digits
  assert.equal(lookupMpan('1600000000001234567').reason, 'length'); // 19 digits
  assert.equal(lookupMpan('16000000O0001').reason, 'non-numeric');
  assert.equal(lookupMpan('abc').reason, 'non-numeric');
});

test('IDs outside 10-23 are not guessed', () => {
  for (const id of ['00', '09', '24', '25', '99']) {
    const r = lookupMpan(id + '00000000001');
    assert.equal(r.ok, false, id);
    assert.equal(r.reason, 'unknown-id', id);
    assert.match(r.message, /IDNO/);
  }
});

test('table integrity', () => {
  assert.equal(Object.keys(LICENCE_AREAS).length, 14);
  for (const { dno } of Object.values(LICENCE_AREAS)) assert.ok(DNOS[dno]);
  for (const [k, [primary, alts, conf]] of Object.entries({ ...POSTCODE_AREAS, ...POSTCODE_DISTRICTS })) {
    assert.ok(LICENCE_AREAS[primary], k);
    for (const a of alts) assert.ok(LICENCE_AREAS[a], k);
    assert.ok(['high', 'medium', 'low'].includes(conf), k);
    assert.equal(conf === 'high', alts.length === 0, `${k}: high iff no alternates`);
  }
});

test('postcode lookup', () => {
  const so = lookupPostcode('so18 5sj');
  assert.equal(so.ok, true);
  assert.equal(so.confidence, 'high');
  assert.equal(so.candidates[0].slug, 'ssen');

  assert.equal(lookupPostcode('SO18').candidates[0].slug, 'ssen');
  assert.equal(lookupPostcode('EC1A 1BB').candidates[0].slug, 'ukpn');
  assert.equal(lookupPostcode('W1A 1AA').candidates[0].slug, 'ukpn');

  const wa = lookupPostcode('WA1 1AA');
  assert.notEqual(wa.confidence, 'high');
  assert.ok(wa.candidates.length >= 2);

  assert.equal(lookupPostcode('WA3 4AA').candidates[0].slug, 'enwl');
  assert.equal(lookupPostcode('WA13 0AA').candidates[0].slug, 'spen');
  assert.equal(lookupPostcode('WA16 6AA').candidates[0].slug, 'spen');

  assert.equal(lookupPostcode('BT1 1AA').reason, 'not-gb');
  assert.equal(lookupPostcode('QQ1 1AA').reason, 'unknown-area');
  assert.equal(lookupPostcode('hello').reason, 'format');
});

test('links follow DNO_PAGES_LIVE', () => {
  assert.equal(dnoHref('ukpn'), globalThis.GS_DNO.DNO_PAGES_LIVE ? '/dno/ukpn/' : '/dno/#ukpn');
});
