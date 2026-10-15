/**
 * Shared DNO data and lookup logic for /dno/ (Find My DNO) and /dno-letter/.
 * Plain script (no import/export) so it runs in the browser as a classic
 * <script> and in Node (build/dno-links.mjs, build/dno-lookup.test.mjs).
 *
 * Privacy: lookups run entirely in the browser. Nothing here sends an MPAN or
 * postcode anywhere, and nothing stores them.
 */
(function (g) {
  // Flip to true once the per-DNO pages exist at /dno/{slug}/. While false,
  // links go to the matching anchor on /dno/. After flipping, run
  // `npm run build:site` so the static hrefs in the HTML are rewritten too.
  const DNO_PAGES_LIVE = false;

  // Slugs with an official logo file at /assets/dno/{slug}.png. Add a slug
  // here only once its file is committed; until then a text badge is shown.
  const DNO_LOGOS = ['ukpn', 'nged', 'spen', 'npg', 'enwl', 'ssen'];

  // CONFIRM: official website URLs and logo usage terms (brief item 9).
  const DNOS = {
    ukpn: { name: 'UK Power Networks', short: 'UKPN', url: 'https://www.ukpowernetworks.co.uk/' },
    nged: { name: 'National Grid Electricity Distribution', short: 'NGED', url: 'https://www.nationalgrid.co.uk/' },
    spen: { name: 'SP Energy Networks', short: 'SPEN', url: 'https://www.spenergynetworks.co.uk/' },
    npg: { name: 'Northern Powergrid', short: 'NPg', url: 'https://www.northernpowergrid.com/' },
    enwl: { name: 'Electricity North West', short: 'ENWL', url: 'https://www.enwl.co.uk/' },
    ssen: { name: 'SSEN', short: 'SSEN', url: 'https://www.ssen.co.uk/' },
  };

  // CONFIRM: check this table against ENA's published distributor ID list
  // before launch (brief item 6).
  const LICENCE_AREAS = {
    10: { area: 'Eastern England', dno: 'ukpn' },
    11: { area: 'East Midlands', dno: 'nged' },
    12: { area: 'London', dno: 'ukpn' },
    13: { area: 'Merseyside & North Wales', dno: 'spen' },
    14: { area: 'West Midlands', dno: 'nged' },
    15: { area: 'North East England', dno: 'npg' },
    16: { area: 'North West England', dno: 'enwl' },
    17: { area: 'North of Scotland', dno: 'ssen' },
    18: { area: 'South of Scotland', dno: 'spen' },
    19: { area: 'South East England', dno: 'ukpn' },
    20: { area: 'Southern England', dno: 'ssen' },
    21: { area: 'South Wales', dno: 'nged' },
    22: { area: 'South West England', dno: 'nged' },
    23: { area: 'Yorkshire', dno: 'npg' },
  };

  // Postcode estimates, Phase 1. Keyed on postcode area (letters) with a few
  // district overrides. Each entry: [primary licence ID, [alternate IDs], confidence].
  // CONFIRM: first-pass estimate. Validate against completed ClickUp jobs
  // (postcode -> actual DNO) before relying on it; unsure areas are deliberately
  // marked medium/low so the tool shows every candidate.
  const H = 'high', M = 'medium', L = 'low';
  const POSTCODE_AREAS = {
    AB: [17, [], H], AL: [10, [], H], B: [14, [], H], BA: [22, [20], M], BB: [16, [], H],
    BD: [23, [], H], BH: [20, [22], M], BL: [16, [], H], BN: [19, [], H], BR: [19, [12], M],
    BS: [22, [], H], CA: [16, [18, 15], M], CB: [10, [], H], CF: [21, [], H], CH: [13, [16], M],
    CM: [10, [], H], CO: [10, [], H], CR: [19, [12], M], CT: [19, [], H], CV: [14, [11], M],
    CW: [13, [16, 14], M], DA: [19, [], H], DD: [17, [], H], DE: [11, [14], M], DG: [18, [], H],
    DH: [15, [], H], DL: [15, [23], M], DN: [23, [11], M], DT: [22, [20], L], DY: [14, [], H],
    E: [12, [], H], EC: [12, [], H], EH: [18, [], H], EN: [10, [12], M], EX: [22, [], H],
    FK: [18, [17], M], FY: [16, [], H], G: [18, [17], M], GL: [14, [22, 20], M], GU: [20, [19], L],
    HA: [12, [20, 10], M], HD: [23, [], H], HG: [23, [15], M], HP: [10, [20], L], HR: [14, [21], M],
    HS: [17, [], H], HU: [23, [], H], HX: [23, [], H], IG: [12, [10], M], IP: [10, [], H],
    IV: [17, [], H], KA: [18, [17], M], KT: [19, [12, 20], M], KW: [17, [], H], KY: [18, [17], M],
    L: [13, [], H], LA: [16, [], H], LD: [21, [14, 13], L], LE: [11, [], H], LL: [13, [21], M],
    LN: [11, [23], M], LS: [23, [], H], LU: [10, [], H], M: [16, [13], M], ME: [19, [], H],
    MK: [10, [11, 20], L], ML: [18, [], H], N: [12, [10], M], NE: [15, [], H], NG: [11, [], H],
    NN: [11, [], H], NP: [21, [14], M], NR: [10, [], H], NW: [12, [], H], OL: [16, [], H],
    OX: [20, [11, 14], M], PA: [18, [17], L], PE: [10, [11], M], PH: [17, [], H], PL: [22, [], H],
    PO: [20, [19], M], PR: [16, [], H], RG: [20, [], H], RH: [19, [20], M], RM: [10, [12], M],
    S: [23, [11], M], SA: [21, [], H], SE: [12, [19], M], SG: [10, [], H], SK: [16, [13, 11], M],
    SL: [20, [], H], SM: [19, [12], M], SN: [20, [22, 14], M], SO: [20, [], H], SP: [20, [22], M],
    SR: [15, [], H], SS: [10, [], H], ST: [14, [13, 11], M], SW: [12, [19], M], SY: [14, [13, 21], L],
    TA: [22, [], H], TD: [18, [15], M], TF: [14, [], H], TN: [19, [], H], TQ: [22, [], H],
    TR: [22, [], H], TS: [15, [], H], TW: [12, [20, 19], M], UB: [12, [20], L], W: [12, [], H],
    WA: [13, [16], L], WC: [12, [], H], WD: [10, [], H], WF: [23, [], H], WN: [16, [], H],
    WR: [14, [], H], WS: [14, [], H], WV: [14, [], H], YO: [23, [15], M], ZE: [17, [], H],
  };
  // From our own files: WA3 (Culcheth) went to ENWL, WA13 and WA16 (Lymm,
  // Knutsford) to SP Energy Networks. CONFIRM before treating as final.
  const POSTCODE_DISTRICTS = {
    WA3: [16, [13], M],
    WA13: [13, [16], M],
    WA16: [13, [16], M],
  };
  // Outside the 14 GB licence areas.
  const NOT_GB = {
    BT: 'Northern Ireland is served by NIE Networks, not one of the 14 GB licence areas.',
    IM: 'The Isle of Man has its own network operator (Manx Utilities).',
    JE: 'Jersey has its own network operator (Jersey Electricity).',
    GY: 'Guernsey has its own network operator (Guernsey Electricity).',
  };

  function dnoHref(slug) {
    return DNO_PAGES_LIVE ? '/dno/' + slug + '/' : '/dno/#' + slug;
  }

  function areaResult(id) {
    const la = LICENCE_AREAS[id];
    if (!la) return null;
    const d = DNOS[la.dno];
    return { id: id, area: la.area, slug: la.dno, name: d.name, short: d.short, url: d.url, href: dnoHref(la.dno) };
  }

  /**
   * MPAN -> licence area. Accepts the 13-digit core or the full 21-digit MPAN
   * (last 13 used), ignoring spaces, hyphens and a leading "S".
   * Returns { ok: true, result } or { ok: false, reason, message }.
   */
  function lookupMpan(input) {
    const raw = String(input == null ? '' : input).trim();
    const cleaned = raw.replace(/^s/i, '').replace(/[\s-]+/g, '');
    if (!cleaned) {
      return { ok: false, reason: 'empty', message: 'Enter the MPAN from your electricity bill.' };
    }
    if (!/^\d+$/.test(cleaned)) {
      return { ok: false, reason: 'non-numeric', message: 'An MPAN is made of digits only. Check for letters or other characters (spaces and hyphens are fine).' };
    }
    let core;
    if (cleaned.length === 13) core = cleaned;
    else if (cleaned.length === 21) core = cleaned.slice(-13);
    else {
      return {
        ok: false,
        reason: 'length',
        message: 'That is ' + cleaned.length + ' digits. Enter the 13-digit MPAN (the bottom row of the MPAN box on your bill) or all 21 digits.',
      };
    }
    const id = Number(core.slice(0, 2));
    const result = areaResult(id);
    if (!result) {
      return {
        ok: false,
        reason: 'unknown-id',
        distributorId: core.slice(0, 2),
        message: "This doesn't match one of the 14 main licence areas. It may belong to an independent network operator (IDNO) or have been typed wrongly. Check with your supplier or contact us.",
      };
    }
    return { ok: true, result: result };
  }

  /**
   * Postcode -> estimated licence area(s) with a confidence level.
   * Only the outward code (area + district) is used.
   */
  function lookupPostcode(input) {
    const raw = String(input == null ? '' : input).toUpperCase().replace(/\s+/g, ' ').trim();
    const m = raw.match(/^([A-Z]{1,2})(\d[A-Z\d]?)(?:\s?\d[A-Z]{2})?$/);
    if (!m) {
      return { ok: false, reason: 'format', message: 'Enter a UK postcode, for example "SO18 5SJ", or just the first half, "SO18".' };
    }
    const area = m[1];
    const district = m[1] + m[2];
    if (NOT_GB[area]) return { ok: false, reason: 'not-gb', message: NOT_GB[area] };
    const entry = POSTCODE_DISTRICTS[district] || POSTCODE_AREAS[area];
    if (!entry) {
      return { ok: false, reason: 'unknown-area', message: "We don't recognise that postcode area. Check it, or use your MPAN for an exact answer." };
    }
    const candidates = [entry[0]].concat(entry[1]).map(areaResult);
    return { ok: true, confidence: entry[2], candidates: candidates, outward: district };
  }

  g.GS_DNO = {
    DNO_PAGES_LIVE: DNO_PAGES_LIVE,
    DNO_LOGOS: DNO_LOGOS,
    DNOS: DNOS,
    LICENCE_AREAS: LICENCE_AREAS,
    POSTCODE_AREAS: POSTCODE_AREAS,
    POSTCODE_DISTRICTS: POSTCODE_DISTRICTS,
    dnoHref: dnoHref,
    lookupMpan: lookupMpan,
    lookupPostcode: lookupPostcode,
  };
})(typeof window !== 'undefined' ? window : globalThis);
