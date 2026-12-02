import { put } from '@vercel/blob';
import { randomUUID, createHash } from 'node:crypto';
import { ensureCallbackRequestTable, ensurePartialCompletionTable, ensureSubmissionTable, sql } from './_db.js';
import { createClickUpTask } from './_clickup.js';
import { notifyCompletedNow } from './slack-digest.js';
import { postLeadToSlack } from './_slack-leads.js';
import { emailConfigured, sendEmail } from './_email.js';

const MEMBER_PROGRAMS = {
  'solar-sales-accelerator': { name: 'Solar Sales Accelerator', discount: '15%', path: '/solar-sales-accelerator' },
};

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function sha256(val) {
  return createHash('sha256').update(String(val || '').trim().toLowerCase()).digest('hex');
}

async function fireCapiEvent({ pixelId, accessToken, email, phone, sourceUrl, eventId }) {
  if (!accessToken || !pixelId) return;
  const userData = {};
  if (email) userData.em = sha256(email);
  if (phone) userData.ph = sha256(phone.replace(/\D/g, ''));
  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${pixelId}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [{
          event_name: 'Lead',
          event_time: Math.floor(Date.now() / 1000),
          action_source: 'website',
          event_source_url: sourceUrl,
          event_id: eventId,
          user_data: userData,
        }],
        access_token: accessToken,
      }),
    });
    if (!res.ok) {
      const err = await res.text();
      console.error('Facebook CAPI error:', err);
    }
  } catch (err) {
    console.error('Facebook CAPI request failed:', err);
  }
}

function sanitizeFilename(name) {
  return String(name || 'upload')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 120);
}

async function uploadAttachmentsToBlob(attachments, formType) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token || !Array.isArray(attachments) || attachments.length === 0) return [];

  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const basePath = `submissions/${formType || 'general'}/${yyyy}/${mm}`;

  const uploads = await Promise.all(
    attachments.map(async (file) => {
      const fileName = sanitizeFilename(file.name);
      const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${fileName}`;
      const pathname = `${basePath}/${uniqueName}`;
      const buffer = Buffer.from(file.content, 'base64');
      const blob = await put(pathname, buffer, {
        access: 'public',
        token,
      });
      return {
        name: file.name,
        category: file.category,
        url: blob.url,
        pathname: blob.pathname,
      };
    })
  );

  return uploads;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    // shared / legacy fields
    formType,
    name,
    email,
    contact,
    phone,
    postcode,
    systemSize,
    applicationType,
    dno,
    mpan,
    exportType,
    notes,
    attachments = [],

    // homeowner-dno-letter fields
    situation,
    sourcePage,

    // installer-lead fields
    mcsRegistered,
    installCompleted,
    installDate,
    plannedInstallDate,

    // dno-project-submission fields
    installationType,
    totalGenerationCapacity,
    plannedInstallationDate,
    installerCompanyName,
    installerCompanyAddress,
    installerFirstName,
    installerLastName,
    installerPhone,
    installerEmail,
    projectStreetAddress,
    projectTown,
    projectPostcode,
    systemPhase,
    cutoutRating,
    mpanNumber,
    customerFirstName,
    customerLastName,
    customerPhone,
    customerEmail,
    inverters = [],
    inverterBrand,
    inverterModel,
    inverterCapacityKw,
    enaReference,
    batteryBrand,
    batteryModel,
    batteryTotalCapacityKwh,
    existingInstallation,
    existingInstallationDetails,
    sldOption,
    sldCreateDetails,
    commissioningDocuments,
    consentConfirmation,
    memberProgram,
    estimatedPrice,
    memberPrice,
  } = req.body || {};

  const hasProjectSubmissionFields = [
    installerCompanyName,
    installerCompanyAddress,
    projectStreetAddress,
    projectTown,
    projectPostcode,
    mpanNumber,
    customerFirstName,
    customerLastName,
    customerPhone,
    customerEmail,
  ].some((value) => String(value || '').trim());
  const isProjectSubmission = formType === 'dno-project-submission'
    || (!formType && hasProjectSubmissionFields);
  const member = isProjectSubmission ? MEMBER_PROGRAMS[memberProgram] || null : null;
  const isCallbackRequest = formType === 'callback-request';
  const isContactEnquiry = formType === 'contact-enquiry';
  const isInstallerLead = formType === 'installer-lead';
  const isHomeownerLetter = formType === 'homeowner-dno-letter';
  const contactValue = (contact || '').trim();
  const contactLooksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactValue);
  const applicantName = (name || `${installerFirstName || ''} ${installerLastName || ''}`.trim() || installerCompanyName || '').trim();
  const applicantEmail = (email || installerEmail || customerEmail || (contactLooksLikeEmail ? contactValue : '') || '').trim();
  const applicantPhone = (phone || installerPhone || customerPhone || (!contactLooksLikeEmail ? contactValue : '') || '').trim();
  const sitePostcode = (postcode || projectPostcode || '').trim();
  const siteMpan = (mpan || mpanNumber || '').trim();
  const generationKw = (systemSize || totalGenerationCapacity || '').trim();
  const normalizedInverters = Array.isArray(inverters) && inverters.length > 0
    ? inverters
    : [{
        inverterId: 1,
        brand: inverterBrand,
        model: inverterModel,
        capacityKw: inverterCapacityKw,
        enaReference,
      }];
  const inverterSummary = normalizedInverters
    .map((inv) => {
      const id = inv?.inverterId || '?';
      const brand = inv?.brand || 'Not provided';
      const model = inv?.model || 'Not provided';
      const cap = inv?.capacityKw || 'Not provided';
      const qty = inv?.quantity || 'Not provided';
      const ena = inv?.enaReference || 'Not provided';
      return `Inverter #${id}: Brand ${brand}, Model ${model}, Capacity ${cap} kW, Quantity ${qty}, ENA Ref ${ena}`;
    })
    .join('<br>');
  const batterySummary = batteryBrand || batteryModel || batteryTotalCapacityKwh
    ? `Brand ${batteryBrand || 'Not provided'}, Model ${batteryModel || 'Not provided'}, Total Capacity ${batteryTotalCapacityKwh || 'Not provided'} kWh`
    : '';

  if (isCallbackRequest && (!applicantName || !applicantPhone)) {
    return res.status(400).json({ error: 'Name and phone are required.' });
  }

  if ((isContactEnquiry || isHomeownerLetter) && (!applicantName || !applicantEmail || !applicantPhone)) {
    return res.status(400).json({ error: 'Name, email and phone number are required.' });
  }

  if (isInstallerLead && (!applicantEmail || !applicantPhone)) {
    return res.status(400).json({ error: 'Email and phone are required.' });
  }

  if (!isCallbackRequest && !isContactEnquiry && !isHomeownerLetter && !isInstallerLead && (!applicantName || !applicantEmail)) {
    return res.status(400).json({ error: 'Name and email are required.' });
  }

  if (!emailConfigured()) {
    return res.status(500).json({ error: 'Email service not configured.' });
  }
  const FILE_CATEGORIES = ['Cut-out', 'SLD', 'Other'];
  const MAX_ATTACHMENTS = 20;
  const normalizedAttachments = Array.isArray(attachments)
    ? attachments
        .filter((a) => a && typeof a.name === 'string' && a.name && typeof a.content === 'string' && a.content)
        .slice(0, MAX_ATTACHMENTS)
        .map((a) => ({ name: a.name, content: a.content, category: FILE_CATEGORIES.includes(a.category) ? a.category : 'Other' }))
    : [];
  const countFiles = (category) => normalizedAttachments.filter((a) => a.category === category).length;

  const row = (label, value) =>
    `<tr>
      <td style="padding:10px 14px;border:1px solid #e5e7eb;font-weight:600;background:#f9fafb;width:42%;font-size:14px">${label}</td>
      <td style="padding:10px 14px;border:1px solid #e5e7eb;font-size:14px">${value || '<span style="color:#9ca3af">Not provided</span>'}</td>
    </tr>`;

  const priceRows = isProjectSubmission && estimatedPrice
    ? [
        row(member ? 'Standard price' : 'Estimated price', escapeHtml(estimatedPrice)),
        member && memberPrice ? row(`Members price (${member.discount} off)`, `<strong>${escapeHtml(memberPrice)}</strong>`) : '',
      ].join('')
    : '';

  const internalRows = isInstallerLead
    ? [
        row('Form type', 'Installer Lead'),
        row('Email', applicantEmail ? `<a href="mailto:${applicantEmail}">${applicantEmail}</a>` : ''),
        row('Phone', applicantPhone),
        row('MCS Registered', mcsRegistered),
        row('System size', generationKw),
        row('Install type', installationType),
        row('Install completed', installCompleted),
        row('Install date', installDate),
        row('Planned install date', plannedInstallDate),
      ].join('')
    : isProjectSubmission
    ? [
        row('Form type', member ? `${member.name} Submission` : 'DNO Project Submission'),
        member ? row('Member programme', `<strong>${member.name}: ${member.discount} discount</strong>`) : '',
        priceRows,
        row('Installation type', installationType),
        row('Total generation capacity (kW)', generationKw),
        row('Planned installation date', plannedInstallationDate),
        row('Installer company name', installerCompanyName),
        row('Installer company address', installerCompanyAddress),
        row('Installer first name', installerFirstName),
        row('Installer last name', installerLastName),
        row('Installer phone', installerPhone),
        row('Installer email', installerEmail ? `<a href="mailto:${installerEmail}">${installerEmail}</a>` : ''),
        row('Project street address', projectStreetAddress),
        row('Town', projectTown),
        row('Project postcode', projectPostcode),
        row('System phase', systemPhase),
        row('Cut-out rating', cutoutRating),
        row('MPAN (13 digits)', siteMpan),
        row('Files uploaded', normalizedAttachments.length
          ? `Cut-out: ${countFiles('Cut-out')}, SLD: ${countFiles('SLD')}, Other: ${countFiles('Other')}`
          : 'None'),
        row('Customer first name', customerFirstName),
        row('Customer last name', customerLastName),
        row('Customer phone', customerPhone),
        row('Customer email', customerEmail ? `<a href="mailto:${customerEmail}">${customerEmail}</a>` : ''),
        row('Inverters', inverterSummary),
        row('Battery details', batterySummary),
        row('Existing installation on premises', existingInstallation),
        row('Existing installation details', existingInstallationDetails ? existingInstallationDetails.replace(/\n/g, '<br>') : ''),
        row('SLD / schematic option', sldOption),
        row('SLD details (if create requested)', sldCreateDetails ? sldCreateDetails.replace(/\n/g, '<br>') : ''),
        row('Commissioning documents', commissioningDocuments),
        row('Consent confirmation', consentConfirmation ? 'Yes' : 'No'),
      ].join('')
    : isCallbackRequest
    ? [
        row('Name', applicantName),
        row('Phone', applicantPhone),
      ].join('')
    : isHomeownerLetter
    ? [
        row('Form type', 'Homeowner: needs a DNO letter'),
        row('Name', escapeHtml(applicantName)),
        row('Email', `<a href="mailto:${escapeHtml(applicantEmail)}">${escapeHtml(applicantEmail)}</a>`),
        row('Phone', escapeHtml(applicantPhone)),
        row('Situation', escapeHtml(situation)),
        row('Installation postcode', escapeHtml(sitePostcode)),
        row('DNO from Find My DNO', escapeHtml(dno)),
        row('Message', notes ? escapeHtml(notes).replace(/\n/g, '<br>') : ''),
        row('Page', escapeHtml(sourcePage)),
      ].join('')
    : isContactEnquiry
    ? [
        row('Name', applicantName),
        applicantEmail ? row('Email', `<a href="mailto:${applicantEmail}">${applicantEmail}</a>`) : '',
        applicantPhone ? row('Phone', applicantPhone) : '',
        sitePostcode ? row('Installation postcode', sitePostcode) : '',
        installationType ? row('Installation type', installationType) : '',
      ].join('')
    : [
        row('Name / Company', applicantName),
        row('Email', applicantEmail ? `<a href="mailto:${applicantEmail}">${applicantEmail}</a>` : ''),
        row('Phone', applicantPhone),
        row('Contact field (raw)', isContactEnquiry ? contactValue : ''),
        row('Installation postcode', sitePostcode),
        row('System size (kW)', generationKw),
        row('Application type', applicationType),
        row('DNO', dno),
        row('MPAN / meter reference', siteMpan),
        row('Export type', exportType),
        row('Additional notes', notes ? notes.replace(/\n/g, '<br>') : ''),
      ].join('');

  const summaryRows = isProjectSubmission
    ? [
        member ? priceRows : '',
        row('Installation type', installationType),
        row('Total generation capacity (kW)', generationKw),
        row('Project postcode', projectPostcode),
        row('System phase', systemPhase),
        row('Inverter count', String(normalizedInverters.length)),
        row('Battery included', batterySummary ? 'Yes' : 'No'),
        row('Existing installation on premises', existingInstallation),
        row('SLD option', sldOption),
      ].join('')
    : [
        row('Application type', applicationType),
        row('System size (kW)', generationKw),
        row('Installation postcode', sitePostcode),
        row('DNO', dno || 'To be determined'),
        row('Export type', exportType),
      ].join('');

  const sourcePath = member ? member.path : isProjectSubmission ? '/dno-project-submission' : isInstallerLead ? '/installer-lead'
    : isHomeownerLetter && /^\/[a-z0-9/-]*$/.test(String(sourcePage || '')) ? sourcePage : '/contact';
  const subjectPrefix = member
    ? `New ${member.name} Submission`
    : isProjectSubmission
    ? 'New DNO Project Submission'
    : isCallbackRequest
      ? 'New Callback Request'
      : isInstallerLead
        ? 'New Installer Lead'
        : isHomeownerLetter
          ? 'New Homeowner DNO Letter Enquiry'
        : isContactEnquiry
          ? 'New Contact Enquiry'
          : 'New Application';
  const internalRecipients = [
    { email: 'submit@gridsubmit.co.uk', name: 'GridSubmit Team' },
    { email: 'kyle@gridsubmit.co.uk', name: 'Kyle' },
  ];

  let blobUploads = [];
  try {
    blobUploads = await uploadAttachmentsToBlob(normalizedAttachments, formType);
  } catch (error) {
    console.error('Blob upload error:', error);
  }

  const submissionPayload = {
    formType: formType || (isProjectSubmission ? 'dno-project-submission' : 'general'),
    name: applicantName,
    email: applicantEmail,
    phone: applicantPhone,
    postcode: sitePostcode,
    systemSize: generationKw,
    applicationType: applicationType || '',
    dno: dno || '',
    mpan: siteMpan,
    exportType: exportType || '',
    notes: notes || '',
    situation: situation || '',
    sourcePage: sourcePage || '',
    installationType: installationType || '',
    totalGenerationCapacity: totalGenerationCapacity || '',
    plannedInstallationDate: plannedInstallationDate || '',
    installerCompanyName: installerCompanyName || '',
    installerCompanyAddress: installerCompanyAddress || '',
    installerFirstName: installerFirstName || '',
    installerLastName: installerLastName || '',
    installerPhone: installerPhone || '',
    installerEmail: installerEmail || '',
    projectStreetAddress: projectStreetAddress || '',
    projectTown: projectTown || '',
    projectPostcode: projectPostcode || '',
    systemPhase: systemPhase || '',
    cutoutRating: cutoutRating || '',
    mpanNumber: mpanNumber || '',
    customerFirstName: customerFirstName || '',
    customerLastName: customerLastName || '',
    customerPhone: customerPhone || '',
    customerEmail: customerEmail || '',
    inverters: normalizedInverters,
    inverterBrand: inverterBrand || '',
    inverterModel: inverterModel || '',
    inverterCapacityKw: inverterCapacityKw || '',
    enaReference: enaReference || '',
    batteryBrand: batteryBrand || '',
    batteryModel: batteryModel || '',
    batteryTotalCapacityKwh: batteryTotalCapacityKwh || '',
    existingInstallation: existingInstallation || '',
    existingInstallationDetails: existingInstallationDetails || '',
    sldOption: sldOption || '',
    sldCreateDetails: sldCreateDetails || '',
    commissioningDocuments: commissioningDocuments || '',
    consentConfirmation: Boolean(consentConfirmation),
    memberProgram: member ? memberProgram : '',
    estimatedPrice: String(estimatedPrice || ''),
    memberPrice: member ? String(memberPrice || '') : '',
  };

  const submissionId = randomUUID();

  try {
    if (isCallbackRequest) {
      await ensureCallbackRequestTable();
      await sql`
        INSERT INTO callback_request (
          id,
          name,
          phone
        )
        VALUES (
          ${submissionId},
          ${applicantName},
          ${applicantPhone}
        )
      `;
    } else {
      await ensureSubmissionTable();
      await sql`
        INSERT INTO dno_form_submissions (
          id,
          form_type,
          applicant_name,
          applicant_email,
          applicant_phone,
          project_postcode,
          mpan_number,
          payload,
          files
        )
        VALUES (
          ${submissionId},
          ${submissionPayload.formType},
          ${applicantName || null},
          ${applicantEmail || null},
          ${applicantPhone || null},
          ${sitePostcode || null},
          ${siteMpan || null},
          ${JSON.stringify(submissionPayload)}::jsonb,
          ${JSON.stringify(blobUploads)}::jsonb
        )
      `;
    }
  } catch (error) {
    console.error('Submission DB save error:', error);
    return res.status(500).json({ error: 'Failed to save your submission. Please try again.' });
  }

  const isProduction = String(process.env.VERCEL_ENV || process.env.NODE_ENV || '').toLowerCase() === 'production';
  if (isProjectSubmission && isProduction) {
    // The Slack digest reads this row; it must never block or fail the submission.
    const rawPartialId = String(req.body?.partialCompletionId || '').trim().slice(0, 100);
    try {
      await ensurePartialCompletionTable();
      await sql`
        INSERT INTO dno_form_partial_completions (
          id, current_step, event_type, contact_name, contact_email, contact_phone,
          payload, submitted_at, submission_id
        )
        VALUES (
          ${rawPartialId || submissionId}, 4, 'submitted', ${applicantName || null},
          ${applicantEmail ? applicantEmail.toLowerCase() : null}, ${applicantPhone || null},
          ${JSON.stringify(submissionPayload)}::jsonb, NOW(), ${submissionId}
        )
        ON CONFLICT (id) DO UPDATE
        SET current_step = 4,
            event_type = 'submitted',
            contact_name = COALESCE(EXCLUDED.contact_name, dno_form_partial_completions.contact_name),
            contact_email = COALESCE(EXCLUDED.contact_email, dno_form_partial_completions.contact_email),
            contact_phone = COALESCE(EXCLUDED.contact_phone, dno_form_partial_completions.contact_phone),
            payload = EXCLUDED.payload,
            submitted_at = NOW(),
            submission_id = EXCLUDED.submission_id,
            updated_at = NOW()
      `;
    } catch (error) {
      console.error('Partial completion mark-submitted error:', error);
    }
    // Post the Slack alert now instead of waiting for the scheduled digest.
    try {
      await notifyCompletedNow(rawPartialId || submissionId);
    } catch (error) {
      console.error('Immediate Slack alert error:', error);
    }
  }

  // Contact, callback and homeowner DNO letter enquiries go straight to
  // #website-leads. Must never fail the submission.
  if ((isContactEnquiry || isCallbackRequest || isHomeownerLetter) && isProduction) {
    try {
      await postLeadToSlack({
        headline: `${isHomeownerLetter ? '🏠' : isCallbackRequest ? '📞' : '✉️'} ${subjectPrefix}: ${applicantName || 'Unknown name'}`,
        fields: [
          ['Name', applicantName],
          ['Email', applicantEmail],
          ['Phone', applicantPhone],
          ['Postcode', sitePostcode],
          ['Installation type', installationType],
          ['Situation', situation],
          ['DNO', dno],
          ['Source page', sourcePage],
          ['Notes', notes],
        ],
        footer: `Submitted via gridsubmit.co.uk${sourcePath}  •  ID ${submissionId}`,
      });
    } catch (error) {
      console.error('Slack lead alert error:', error);
    }
  }

  // Runs before the emails so a mail failure can't stop the task being created,
  // and must never fail the submission itself.
  let clickUpTask = null;
  if (isProjectSubmission && isProduction) {
    try {
      clickUpTask = await createClickUpTask(submissionPayload, {
        submissionId,
        member,
        files: blobUploads,
        attachments: normalizedAttachments,
      });
    } catch (error) {
      console.error('ClickUp task creation error:', error);
    }
  }

  const internalEmail = {
    sender: { name: 'GridSubmit Website', email: 'submit@gridsubmit.co.uk' },
    to: internalRecipients,
    subject: isInstallerLead
      ? `${subjectPrefix}: ${applicantEmail} - ${installationType || '?'} - ${generationKw || '?'} kW`
      : isCallbackRequest
        ? `${subjectPrefix}: ${applicantName} - ${applicantPhone}`
        : isContactEnquiry || isHomeownerLetter
          ? `${subjectPrefix}: ${applicantName}${sitePostcode ? ` - ${sitePostcode}` : ''}`
      : `${subjectPrefix}: ${applicantName} - ${sitePostcode || 'No postcode'} - ${generationKw || '?'} kW`,
    htmlContent: `
      <div style="font-family:system-ui,sans-serif;max-width:680px;margin:0 auto">
        <div style="background:#84CC16;padding:20px 24px;border-radius:8px 8px 0 0;border:2px solid #000;border-bottom:none">
          <h1 style="margin:0;font-size:20px;color:#000;font-weight:700">${subjectPrefix}</h1>
        </div>
        <div style="background:#fff;padding:24px;border:2px solid #000;border-top:none;border-radius:0 0 8px 8px">
          <table style="width:100%;border-collapse:collapse;margin-bottom:24px">${internalRows}</table>
          <p style="font-size:13px;color:#6b7280;margin:0">Submitted via gridsubmit.co.uk${sourcePath}</p>
        </div>
      </div>
    `,
  };
  if (clickUpTask) {
    internalEmail.htmlContent = internalEmail.htmlContent.replace(
      '</table>',
      `${row('ClickUp task', `<a href="${escapeHtml(clickUpTask.url)}">${escapeHtml(clickUpTask.url)}</a>`)}</table>`
    );
  }
  if (blobUploads.length > 0) {
    const blobLinks = blobUploads
      .map((file) => `${escapeHtml(file.category || 'File')}: <a href="${file.url}" target="_blank" rel="noopener noreferrer">${escapeHtml(file.name)}</a>`)
      .join('<br>');
    internalEmail.htmlContent = internalEmail.htmlContent.replace(
      '</table>',
      `${row('Stored file links', blobLinks)}</table>`
    );
  }

  const displayName = applicantName || applicantEmail || 'there';
  if (applicantEmail) {
    internalEmail.replyTo = { email: applicantEmail, name: displayName };
  }

  const confirmationEmail = isContactEnquiry || isHomeownerLetter ? {
    sender: { name: 'GridSubmit', email: 'submit@gridsubmit.co.uk' },
    to: applicantEmail ? [{ email: applicantEmail, name: displayName }] : [],
    replyTo: { email: 'submit@gridsubmit.co.uk', name: 'GridSubmit Team' },
    subject: "We've received your message - GridSubmit",
    htmlContent: `
      <div style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto">
        <div style="background:#84CC16;padding:24px;border-radius:8px 8px 0 0;border:2px solid #000;border-bottom:none">
          <h1 style="margin:0;font-size:22px;color:#000;font-weight:700">Message Received</h1>
        </div>
        <div style="background:#fff;padding:30px;border:2px solid #000;border-top:none;border-radius:0 0 8px 8px">
          <p style="font-size:16px;margin-top:0">Hi ${displayName},</p>
          <p style="color:#374151;line-height:1.6">Thanks for contacting GridSubmit. We have received your enquiry and a member of our team will be in touch.</p>
          <p style="font-size:14px;color:#6b7280;margin:0">Questions? Reply to this email and our team will help.</p>
        </div>
      </div>
    `,
  } : {
    sender: { name: 'GridSubmit', email: 'submit@gridsubmit.co.uk' },
    to: applicantEmail ? [{ email: applicantEmail, name: displayName }] : [],
    replyTo: { email: 'submit@gridsubmit.co.uk', name: 'GridSubmit Team' },
    subject: "We've received your DNO application - GridSubmit",
    htmlContent: `
      <div style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto">
        <div style="background:#84CC16;padding:24px;border-radius:8px 8px 0 0;border:2px solid #000;border-bottom:none">
          <h1 style="margin:0;font-size:22px;color:#000;font-weight:700">Application Received</h1>
        </div>
        <div style="background:#fff;padding:30px;border:2px solid #000;border-top:none;border-radius:0 0 8px 8px">
          <p style="font-size:16px;margin-top:0">Hi ${displayName},</p>
          <p style="color:#374151;line-height:1.6">Thanks for submitting your ${member ? `${member.name} ` : ''}application details to GridSubmit. We have received your request and our team will start review shortly.</p>${member ? `
          <p style="color:#374151;line-height:1.6">As a ${member.name} member, your ${member.discount} discount will be applied to your final bill.</p>` : ''}
          <h3 style="font-size:15px;margin-bottom:12px">Your submission summary</h3>
          <table style="width:100%;border-collapse:collapse;margin-bottom:24px">${summaryRows}</table>
          <h3 style="font-size:15px;margin-bottom:12px">What happens next?</h3>
          <ol style="color:#374151;line-height:1.8;padding-left:20px;margin:0 0 24px">
            <li>We review your technical details</li>
            <li>We prepare the right DNO form set</li>
            <li>We submit and track progress on your behalf</li>
            <li>We update you when responses are received</li>
          </ol>
          <p style="font-size:14px;color:#6b7280;margin:0">Questions? Reply to this email and our team will help.</p>
        </div>
      </div>
    `,
  };

  try {
    await sendEmail(internalEmail);

    let confirmationEmailSent = false;
    if (applicantEmail) {
      try {
        await sendEmail(confirmationEmail);
        confirmationEmailSent = true;
      } catch (error) {
        console.error('Confirmation email send error:', error);
      }
    }

    // Fire Facebook Conversions API (non-blocking — a CAPI failure must not break the response)
    if (isInstallerLead) {
      fireCapiEvent({
        pixelId: process.env.FB_PIXEL_ID || '1566376114909873',
        accessToken: process.env.FB_ACCESS_TOKEN,
        email: applicantEmail,
        phone: applicantPhone,
        sourceUrl: 'https://www.gridsubmit.co.uk/installer-lead/',
        eventId: submissionId,
      });
    }

    return res.status(200).json({
      success: true,
      submissionId,
      files: blobUploads,
      confirmationEmailSent,
    });
  } catch (error) {
    console.error('Email send error:', error);
    // The submission is saved and the team has the ClickUp task, so don't tell
    // the applicant it failed and invite a duplicate.
    if (clickUpTask) {
      return res.status(200).json({ success: true, submissionId, files: blobUploads, confirmationEmailSent: false });
    }
    return res.status(500).json({ error: 'Failed to send. Please try again or email submit@gridsubmit.co.uk directly.' });
  }
}
