export type EmailRow = readonly [string, string];
export type EmailSection = { title: string; rows: EmailRow[] };
export type EmailContent = {
  subject: string;
  kicker: string;
  title: string;
  greeting: string;
  body: string;
  footer: string;
  action?: { label: string; url: string };
  note?: string;
  amount?: { label: string; value: string; rows: EmailRow[] };
  sections?: EmailSection[];
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]!);
}

const e = escapeHtml;
const ink = '#26352e';
const muted = '#666b61';
const border = '#dedbd2';

function rows(items: EmailRow[]): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;table-layout:fixed;border-collapse:collapse;font:14px/1.55 Arial,sans-serif;color:${ink}">${items.map(([label, value]) => `<tr><td width="43%" style="padding:8px 8px 8px 0;vertical-align:top;border-bottom:1px solid ${border};color:${muted};overflow-wrap:anywhere;word-break:break-word">${e(label)}</td><td style="padding:8px 0;vertical-align:top;border-bottom:1px solid ${border};text-align:right;font-weight:bold;overflow-wrap:anywhere;word-break:break-word">${e(value)}</td></tr>`).join('')}</table>`;
}

export function renderEmail(content: EmailContent): { text: string; html: string } {
  const sectionHtml = (content.sections ?? []).map((section) => `<div style="margin:22px 0 0;border-top:1px solid ${border};padding-top:14px"><h2 style="font:normal 21px/1.3 Georgia,serif;margin:0 0 8px;color:${ink}">${e(section.title)}</h2>${rows(section.rows)}</div>`).join('');
  const amountHtml = content.amount ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;background:#f7f4ee;border-top:2px solid #bba57f"><tr><td style="padding:16px"><div style="font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">${e(content.amount.label)}</div><div style="font:normal 29px/1.3 Georgia,serif;margin:5px 0 9px;overflow-wrap:anywhere">${e(content.amount.value)}</div>${rows(content.amount.rows)}</td></tr></table>` : '';
  const actionHtml = content.action ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0"><tr><td align="center" bgcolor="#35483e" style="background:#35483e;border-radius:2px;mso-padding-alt:15px 12px"><a href="${e(content.action.url)}" style="display:block;padding:15px 12px;color:#fffefa;text-decoration:none;font:bold 13px/1.4 Arial,sans-serif;letter-spacing:1px;text-transform:uppercase">${e(content.action.label)}</a></td></tr></table>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><style>@media only screen and (max-width:480px){.email-outer{padding:8px!important}.email-pad{padding-left:18px!important;padding-right:18px!important}.email-title{font-size:30px!important}} </style></head><body style="margin:0;padding:0;background:#f7f4ee;color:${ink};font:15px/1.65 Arial,sans-serif;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f7f4ee"><tr><td class="email-outer" align="center" style="padding:24px 12px"><!--[if mso]><table role="presentation" width="600"><tr><td><![endif]--><table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fffefa" style="width:100%;max-width:600px;table-layout:fixed;background:#fffefa;border-top:3px solid #35483e"><tr><td class="email-pad" style="padding:28px 28px 12px"><img src="cid:dylan-logo" width="180" alt="Dylan Grand Hotel" style="display:block;width:180px;max-width:100%;height:auto;border:0;margin:0 0 24px"><div style="font-size:11px;letter-spacing:2px;font-weight:bold;color:#746342">${e(content.kicker)}</div><h1 class="email-title" style="font:normal 36px/1.15 Georgia,serif;color:${ink};margin:12px 0 18px;overflow-wrap:break-word">${e(content.title)}</h1><table role="presentation" width="42" cellspacing="0" cellpadding="0"><tr><td height="2" bgcolor="#bba57f" style="font-size:0;line-height:2px">&nbsp;</td></tr></table></td></tr><tr><td class="email-pad" style="padding:10px 28px 26px;overflow-wrap:anywhere;word-break:break-word"><p style="margin:0 0 16px;font-weight:bold">${e(content.greeting)}</p><p style="margin:0 0 16px">${e(content.body)}</p>${amountHtml}${sectionHtml}${actionHtml}${content.note ? `<p style="margin:20px 0 0;padding-top:15px;border-top:1px solid ${border};font-size:13px;color:${muted}">${e(content.note)}</p>` : ''}</td></tr><tr><td class="email-pad" style="border-top:1px solid ${border};padding:18px 28px;font-size:12px;color:${muted}"><strong style="color:#35483e;letter-spacing:1.5px">DYLAN GRAND HOTEL</strong><br>${e(content.footer)}<br>This is an automated email.</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  const text = [content.title, content.greeting, content.body, ...(content.amount ? [content.amount.label + ': ' + content.amount.value, ...content.amount.rows.map(([k, v]) => `${k}: ${v}`)] : []), ...(content.sections ?? []).flatMap((section) => [section.title, ...section.rows.map(([k, v]) => `${k}: ${v}`)]), ...(content.action ? [`${content.action.label}: ${content.action.url}`] : []), content.note, content.footer].filter(Boolean).join('\n\n');
  return { text, html };
}

export function authEmail(purpose: string, url: string): EmailContent {
  const activation = purpose === 'staff-activation';
  const staff = purpose !== 'customer-password-reset';
  return {
    subject: activation ? 'Activate your staff account' : staff ? 'Reset your staff password' : 'Reset your password',
    kicker: activation ? 'STAFF INVITATION' : staff ? 'STAFF ACCOUNT SECURITY' : 'ACCOUNT SECURITY',
    title: activation ? 'Welcome to the team.' : staff ? 'Reset your password.' : 'A fresh start.',
    greeting: activation || staff ? 'Dear team member,' : 'Dear guest,',
    body: activation ? 'You have been invited to join the Dylan Grand Hotel team. Activate your staff account and create your password to access the hotel management system.' : staff ? 'A password reset was requested for your staff account. Use the secure link below to set a new password and regain access to the hotel management system.' : 'We received a request to reset the password for your Dylan Grand Hotel account. Use the link below to choose a new password.',
    action: { label: activation ? 'Activate account' : staff ? 'Reset staff password' : 'Reset password', url },
    note: activation ? 'This link expires in 24 hours. If you were not expecting this invitation, you can ignore this email.' : 'This link expires in 20 minutes. If you did not request a password reset, you can ignore this email. Your password will remain unchanged.',
    footer: staff ? 'Hotel administration · Dylan Grand Hotel' : 'Guest services · Dylan Grand Hotel',
  };
}
