// The ten kinds of document Yenoh issues, which details each one asks for, and the starting wording.
// This file has no server-only code, so forms in the browser can use it too.

// Every detail a document can hold. "lines" fields keep line breaks.
export const FIELDS = {
  recipient_name: { label: "Recipient name", max: 120, kind: "text" },
  role: { label: "Role / position", max: 120, kind: "text" },
  department: { label: "Department / team", max: 120, kind: "text" },
  start_date: { label: "Start date", kind: "date" },
  end_date: { label: "End date", kind: "date" },
  issue_date: { label: "Issue date", kind: "date" },
  programme: { label: "Programme / project name", max: 160, kind: "text" },
  responsibilities: { label: "Responsibilities", max: 1200, kind: "lines", hint: "One per line." },
  achievement: { label: "Achievement details", max: 600, kind: "lines" },
  description: { label: "Custom description", max: 1200, kind: "lines", hint: "Optional extra text. Use {{description}} in the wording to place it." },
};

// Values the system fills in. They can be used in templates, but are never typed in.
export const SYSTEM_TOKENS = {
  body: "The document's wording (below), with the details filled in",
  document_title: "Document title, e.g. Internship Certificate",
  document_number: "Unique number given on issue, e.g. YEN-INT-2026-0001",
  verify_url: "The verification link (also inside the QR code)",
  qr_code: "The QR code image",
};

// `fields`: shown on the form. `required`: must be filled before preview and issue.
// Wording: {{field}} is replaced with the detail. Text inside [[ ]] is left out when any {{field}} inside it is empty.
export const DOC_TYPES = {
  internship: {
    title: "Internship Certificate", code: "INT",
    fields: ["role", "department", "start_date", "end_date", "programme", "responsibilities", "description"],
    required: ["role", "start_date", "end_date"],
    wording:
      "This is to certify that {{recipient_name}} completed an internship with Yenoh as {{role}}[[ in the {{department}} team]] from {{start_date}} to {{end_date}}.[[ The internship included work on {{programme}}.]][[ {{description}}]] We wish them every success.",
  },
  employment: {
    title: "Employment Certificate", code: "EMP",
    fields: ["role", "department", "start_date", "end_date", "responsibilities", "description"],
    required: ["role", "start_date"],
    wording:
      "This is to certify that {{recipient_name}} is employed with Yenoh as {{role}}[[ in the {{department}} team]] since {{start_date}}.[[ {{description}}]] This certificate is issued on request.",
  },
  experience: {
    title: "Experience Certificate", code: "EXP",
    fields: ["role", "department", "start_date", "end_date", "responsibilities", "description"],
    required: ["role", "start_date", "end_date"],
    wording:
      "This is to certify that {{recipient_name}} worked with Yenoh as {{role}}[[ in the {{department}} team]] from {{start_date}} to {{end_date}}.[[ {{description}}]] We found their work and conduct to be good and wish them well.",
  },
  training: {
    title: "Training Certificate", code: "TRN",
    fields: ["programme", "start_date", "end_date", "description"],
    required: ["programme"],
    wording:
      "This is to certify that {{recipient_name}} completed the {{programme}} training with Yenoh[[ from {{start_date}} to {{end_date}}]].[[ {{description}}]]",
  },
  completion: {
    title: "Certificate of Completion", code: "COM",
    fields: ["programme", "start_date", "end_date", "description"],
    required: ["programme"],
    wording:
      "This is to certify that {{recipient_name}} has successfully completed {{programme}}[[ from {{start_date}} to {{end_date}}]].[[ {{description}}]]",
  },
  appreciation: {
    title: "Certificate of Appreciation", code: "APR",
    fields: ["role", "programme", "achievement", "description"],
    required: ["achievement"],
    wording:
      "This certificate is presented to {{recipient_name}}[[, {{role}},]] in appreciation of {{achievement}}.[[ {{description}}]]",
  },
  recommendation: {
    title: "Letter of Recommendation", code: "LOR",
    fields: ["role", "department", "start_date", "end_date", "responsibilities", "achievement", "description"],
    required: ["role"],
    wording:
      "I am pleased to recommend {{recipient_name}}, who worked with Yenoh as {{role}}[[ in the {{department}} team]][[ from {{start_date}} to {{end_date}}]].[[ {{achievement}}]][[ {{description}}]] I recommend them without hesitation.",
  },
  achievement: {
    title: "Certificate of Achievement", code: "ACH",
    fields: ["programme", "achievement", "description"],
    required: ["achievement"],
    wording:
      "This certificate is awarded to {{recipient_name}} for {{achievement}}[[ in {{programme}}]].[[ {{description}}]]",
  },
  participation: {
    title: "Participation Certificate", code: "PAR",
    fields: ["programme", "start_date", "end_date", "description"],
    required: ["programme"],
    wording:
      "This is to certify that {{recipient_name}} participated in {{programme}}[[ held from {{start_date}} to {{end_date}}]].[[ {{description}}]]",
  },
  relieving: {
    title: "Relieving Certificate", code: "REL",
    fields: ["role", "department", "start_date", "end_date", "description"],
    required: ["role", "start_date", "end_date"],
    wording:
      "This is to certify that {{recipient_name}} worked with Yenoh as {{role}}[[ in the {{department}} team]] from {{start_date}} and has been relieved of their duties with effect from {{end_date}}.[[ {{description}}]]",
  },
};

export const TYPE_KEYS = Object.keys(DOC_TYPES);
export const isDocType = (t) => Object.hasOwn(DOC_TYPES, t);

// Fields every document has, whatever its type.
export const ALWAYS = ["recipient_name", "issue_date"];
export const fieldsFor = (type) => [...ALWAYS, ...(DOC_TYPES[type]?.fields ?? [])];
export const requiredFor = (type) => [...ALWAYS, ...(DOC_TYPES[type]?.required ?? [])];

// Every placeholder a template may use.
export const ALL_TOKENS = [...Object.keys(FIELDS), ...Object.keys(SYSTEM_TOKENS)];

export const STATUS_LABEL = { draft: "Draft", issued: "Issued", revoked: "Revoked" };
