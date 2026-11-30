// Creates a task in the ClickUp "DNO Applications" list for each completed
// DNO project submission, filling the list's custom fields the same way the
// team fills them by hand. Needs CLICKUP_API_TOKEN (a personal API token).
//
// Field and option IDs come from the list's custom field definitions; if a
// field is renamed in ClickUp the ID still works, but if one is deleted and
// recreated its ID changes and must be updated here.

const LIST_ID = process.env.CLICKUP_LIST_ID || '901522362345';
const API = 'https://api.clickup.com/api/v2';

const FIELDS = {
  companyName: '0468f299-33f9-4b68-9b70-bfe1f2d45384',
  companyEmail: '397473e0-ee10-480a-9697-f07c4f29d971',
  customerName: '9c488abc-6637-4481-aea1-3b8008b85f18',
  customerEmail: '11c0e605-2148-4a37-bf78-2d52c18b8c92',
  dno: '4d4c1ea9-f545-47fc-8e83-e26d422f7e75',
  dnoEmail: '0e32ce00-ac2f-4900-b75f-62c76fec1fe1',
  projectAddress: 'fbd64b99-210a-4502-a646-6090fa8ea1e7',
  postcode: '5f78fb82-69c7-4dfc-be7a-7657597c0d66',
  mpan: '7ae80335-a9e8-4f43-b857-95a46f709496',
  systemPhase: '284f79b6-3b66-4bad-8e66-d8e71e2e2332',
  inverterRef: '46742a4d-c61c-46db-94ee-74150bd5386f',
  inverterSizeKw: '8b3c3fc1-0835-47e9-8a9f-67c3f1228549',
  batterySizeKwh: '7d3a7341-dfb1-479b-8f82-0332be462b7b',
  installationDate: 'c7703d84-dbda-40e0-8275-9f9694883385',
  responsible: 'd6d6df55-126a-481b-a5bb-db1cebd49ae6',
};

const RESPONSIBLE_GRIDSUBMIT = '87472fe2-81e3-4e03-9f1d-1852d3027229';

const PHASE_OPTIONS = {
  single: 'ff7e24b0-2267-4b2b-8a47-99d0e9c79fae',
  three: '40e6a4f9-d2af-4c68-8ca6-a0e6a46c28f3',
};

// MPAN distributor ID (first two digits) -> "DNO" dropdown option and the
// DNO Email the team uses for that operator (taken from existing tasks).
const UKPN = { option: '4e8c3782-364e-4153-8e71-d82ed17b7e44', email: 'connections.gateway@ukpowernetworks.co.uk' };
const NATIONAL_GRID_PV = { option: '7abf785f-f86b-4c20-9b4a-c543501bfc65', email: 'nged.newsupplies@nationalgrid.co.uk' };
const SSEN = { option: 'b51f7a5d-5366-4604-ad28-49671b17c1ef', email: 'microgen@sse.com' };
const ENWL = { option: '88218581-4b42-48d9-a3b4-401528df193f', email: 'connectionapplications@enwl.co.uk' };
const SPEN = { option: '8d2e31ae-10ad-4440-9203-0dbdfa14246f', email: 'gettingconnected@spenergynetworkscrm.co.uk' };
const NPG = { option: '11fb5d97-c873-427f-9c3e-1938137fb18b', email: 'getconnected@northernpowergrid.com' };
const GTC = { option: '511fa212-4751-485b-a29d-70bfd1675d87', email: 'embedded.generation@gtc-uk.co.uk' };
const ESP = { option: '39df26ef-45fa-43e2-9f50-05cf3f4d72fc', email: 'generation@espug.com' };
const LAST_MILE = { option: '1ab3f2f6-8683-438c-82c2-5e7c4c8c2995', email: 'network@lastmile-uk.com' };
const DNO_BY_DISTRIBUTOR_ID = {
  10: UKPN, 12: UKPN, 19: UKPN,
  11: NATIONAL_GRID_PV, 14: NATIONAL_GRID_PV, 21: NATIONAL_GRID_PV, 22: NATIONAL_GRID_PV,
  13: SPEN, 18: SPEN,
  15: NPG, 23: NPG,
  16: ENWL,
  17: SSEN, 20: SSEN,
  // Independent network operators (IDNOs) seen on our jobs.
  24: GTC, 27: GTC,
  25: ESP,
  26: LAST_MILE,
};

// Tags the team already uses in the GridSubmit space.
function buildTags(p) {
  const type = String(p.installationType || '').toLowerCase();
  const tags = [];
  if (type.includes('solar')) tags.push('solar');
  if (type === 'battery only') tags.push('battery only');
  if (/create/i.test(String(p.sldOption || ''))) tags.push('create sld');
  return tags;
}

// Company Name dropdown options are looked up by name at request time, so new
// options added in ClickUp are picked up without a code change.
async function findCompanyOption(token, companyName) {
  const wanted = normalise(companyName);
  if (!wanted) return null;
  const res = await fetch(`${API}/list/${LIST_ID}/field`, {
    headers: { Authorization: token },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const { fields = [] } = await res.json();
  const field = fields.find((f) => f.id === FIELDS.companyName);
  const option = field?.type_config?.options?.find((o) => normalise(o.name) === wanted);
  return option ? option.id : null;
}

function normalise(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\b(ltd|limited)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function number(value) {
  const n = Number(String(value ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function dateMs(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
}

function cell(value) {
  const text = String(value ?? '').trim();
  return text ? text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>') : 'Not provided';
}

function buildDescription(p, { submissionId, member, files, companyMatched }) {
  const inverters = (p.inverters || [])
    .filter((inv) => inv && (inv.brand || inv.model || inv.capacityKw))
    .map((inv, i) => `#${i + 1}: ${[inv.quantity && `${inv.quantity}×`, inv.brand, inv.model, inv.capacityKw && `${inv.capacityKw} kW`, inv.enaReference && `ENA ${inv.enaReference}`].filter(Boolean).join(' ')}`)
    .join('<br>');
  const battery = [p.batteryBrand, p.batteryModel, p.batteryTotalCapacityKwh && `${p.batteryTotalCapacityKwh} kWh`].filter(Boolean).join(', ');
  const rows = [
    ['Form type', member ? `${member.name} Submission` : 'DNO Project Submission'],
    member && ['Member programme', `${member.name}: ${member.discount} discount`],
    ['Estimated price', p.estimatedPrice],
    member && ['Members price', p.memberPrice],
    ['Installation type', p.installationType],
    ['Total generation capacity (kW)', p.totalGenerationCapacity],
    ['Planned installation date', p.plannedInstallationDate],
    ['Installer company name', p.installerCompanyName],
    ['Installer company address', p.installerCompanyAddress],
    ['Installer name', `${p.installerFirstName || ''} ${p.installerLastName || ''}`.trim()],
    ['Installer phone', p.installerPhone],
    ['Installer email', p.installerEmail],
    ['Project address', [p.projectStreetAddress, p.projectTown, p.projectPostcode].filter(Boolean).join(', ')],
    ['System phase', p.systemPhase],
    ['Cut-out rating', p.cutoutRating],
    ['MPAN', p.mpanNumber],
    ['Customer name', `${p.customerFirstName || ''} ${p.customerLastName || ''}`.trim()],
    ['Customer phone', p.customerPhone],
    ['Customer email', p.customerEmail],
    ['Inverters', inverters],
    ['Battery', battery],
    ['Existing installation', p.existingInstallation],
    ['Existing installation details', p.existingInstallationDetails],
    ['SLD option', p.sldOption],
    ['SLD details', p.sldCreateDetails],
    ['Commissioning documents', p.commissioningDocuments],
    ['Consent confirmation', p.consentConfirmation ? 'Yes' : 'No'],
    ['Uploaded files', files.map((f) => `${f.category ? `${f.category}: ` : ''}[${f.name}](${f.url})`).join('<br>')],
  ].filter(Boolean);
  const notes = [];
  if (!companyMatched && String(p.installerCompanyName || '').trim()) {
    notes.push(`**New client:** "${String(p.installerCompanyName).trim()}" isn't in the Company Name dropdown yet. Add it there and set the field.`, '');
  }
  return [
    ...notes,
    '| Field | Value |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${label} | ${cell(value)} |`),
    '',
    `Created automatically from the website form. Submission ID: \`${submissionId}\``,
  ].join('\n');
}

async function buildCustomFields(token, p, companyOption) {
  const fields = [];
  const set = (id, value) => {
    if (value !== null && value !== undefined && value !== '') fields.push({ id, value });
  };

  set(FIELDS.companyName, companyOption);
  set(FIELDS.companyEmail, String(p.installerEmail || '').trim());
  set(FIELDS.customerName, `${p.customerFirstName || ''} ${p.customerLastName || ''}`.trim());
  set(FIELDS.customerEmail, String(p.customerEmail || '').trim());

  const mpan = String(p.mpanNumber || '').replace(/\D/g, '');
  set(FIELDS.mpan, mpan);
  const dno = DNO_BY_DISTRIBUTOR_ID[mpan.slice(0, 2)];
  set(FIELDS.dno, dno?.option);
  set(FIELDS.dnoEmail, dno?.email);

  const postcode = String(p.projectPostcode || '').trim().toUpperCase();
  set(FIELDS.postcode, postcode);
  set(FIELDS.projectAddress, [p.projectStreetAddress, p.projectTown, postcode].map((s) => String(s || '').trim()).filter(Boolean).join(', '));

  const phase = String(p.systemPhase || '').toLowerCase();
  set(FIELDS.systemPhase, phase.startsWith('three') ? PHASE_OPTIONS.three : phase.startsWith('single') ? PHASE_OPTIONS.single : null);

  const inverters = (p.inverters || []).filter(Boolean);
  const inverterKw = inverters.reduce((sum, inv) => sum + (number(inv.capacityKw) || 0) * (number(inv.quantity) || 1), 0);
  set(FIELDS.inverterSizeKw, inverterKw > 0 ? Math.round(inverterKw * 100) / 100 : null);
  set(FIELDS.inverterRef, inverters.map((inv) => String(inv.enaReference || '').trim()).filter(Boolean).join(', '));
  set(FIELDS.batterySizeKwh, number(p.batteryTotalCapacityKwh));
  set(FIELDS.installationDate, dateMs(p.plannedInstallationDate));
  set(FIELDS.responsible, RESPONSIBLE_GRIDSUBMIT);
  return fields;
}

async function uploadAttachment(token, taskId, file) {
  const form = new FormData();
  form.append('attachment', new Blob([Buffer.from(file.content, 'base64')]), file.name);
  const res = await fetch(`${API}/task/${taskId}/attachment`, {
    method: 'POST',
    headers: { Authorization: token },
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`ClickUp attachment ${res.status}: ${await res.text()}`);
}

/**
 * Returns { id, url } for the new task, or null when ClickUp isn't configured.
 * Throws on API errors; callers must not let that fail the submission.
 */
export async function createClickUpTask(payload, { submissionId, member = null, files = [], attachments = [] } = {}) {
  const token = process.env.CLICKUP_API_TOKEN;
  if (!token) return null;

  const street = String(payload.projectStreetAddress || '').trim() || 'Unknown address';
  const postcode = String(payload.projectPostcode || '').trim().toUpperCase();
  const companyOption = await findCompanyOption(token, payload.installerCompanyName).catch(() => null);
  const body = {
    name: postcode ? `${street} - ${postcode}` : street,
    markdown_content: buildDescription(payload, { submissionId, member, files, companyMatched: Boolean(companyOption) }),
    status: 'new',
    tags: buildTags(payload),
    custom_fields: await buildCustomFields(token, payload, companyOption),
  };

  const res = await fetch(`${API}/list/${LIST_ID}/task`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`ClickUp ${res.status}: ${await res.text()}`);
  const task = await res.json();

  for (const file of attachments) {
    try {
      await uploadAttachment(token, task.id, file);
    } catch (error) {
      console.error(`ClickUp attachment upload failed for ${task.id}:`, error);
    }
  }
  return { id: task.id, url: task.url };
}
