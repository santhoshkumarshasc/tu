import type { EmailTemplateKey } from '../types';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeEmailImageSrc(raw: string | undefined): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val;
  }
  if (/^https?:\/\/[^\s"'<>]+$/i.test(val)) {
    return escapeHtml(val);
  }
  if (val.startsWith('/assets/') && !/[\s"'<>]/.test(val)) {
    return escapeHtml(val);
  }
  return '';
}

export interface RenderedEmailTemplate {
  templateKey: EmailTemplateKey;
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

export interface EmailTemplateInput {
  templateKey: EmailTemplateKey;
  channelName: string;
  applicantName: string;
  applicationId: string;
  youtubeHandle: string;
  programTitle?: string;
  customSubject?: string;
  publicApplicantNotes?: string;
  trackingUrl?: string;
  headerLogoUrl?: string;
  heroBannerUrl?: string;
}

export function buildMailtoHref(params: {
  recipientEmail: string;
  subject: string;
  textBody: string;
}): string {
  const to = encodeURIComponent(params.recipientEmail.trim());
  const su = encodeURIComponent(params.subject.trim());
  const body = encodeURIComponent(params.textBody.trim());
  return `mailto:${to}?subject=${su}&body=${body}`;
}

export function buildGmailComposeHref(params: {
  recipientEmail: string;
  subject: string;
  textBody: string;
}): string {
  const search = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: params.recipientEmail.trim(),
    su: params.subject.trim(),
    body: params.textBody.trim(),
  });
  return `https://mail.google.com/mail/?${search.toString()}`;
}

const TEMPLATE_COPY: Record<
  EmailTemplateKey,
  {
    statusLabel: string;
    badgeBg: string;
    badgeText: string;
    headline: string;
    subjectPrefix: string;
    bodyParagraphs: string[];
    footerNote: string;
  }
> = {
  submitted: {
    statusLabel: 'SUBMITTED',
    badgeBg: '#FFFFFF',
    badgeText: '#065F46',
    headline: 'WE RECEIVED YOUR SMP APPLICATION',
    subjectPrefix: 'Application Received',
    bodyParagraphs: [
      'Thank you for applying to join the Tamil Ulagam SMP community and help keep our survival world welcoming, fair, and grief-free.',
      'Your application is safely recorded in our review queue. Save your unique Application ID below so you can track live progress at any time.',
    ],
    footerNote:
      'Need to review progress? Enter your Application ID and email address on the Track Status page.',
  },
  under_review: {
    statusLabel: 'UNDER REVIEW',
    badgeBg: '#D1FAE5',
    badgeText: '#065F46',
    headline: 'YOUR APPLICATION IS NOW UNDER REVIEW',
    subjectPrefix: 'Application Under Review',
    bodyParagraphs: [
      'Good news: our Tamil Ulagam SMP staff team has opened your application and is reviewing your responses and playstyle details.',
      'We evaluate every applicant individually to keep our survival realms friendly, balanced, and active across timezones.',
    ],
    footerNote: 'Check the live status tracker at any time for updates from the SMP staff team.',
  },
  shortlisted: {
    statusLabel: 'SHORTLISTED',
    badgeBg: '#FFFFFF',
    badgeText: '#047857',
    headline: 'YOU HAVE BEEN SHORTLISTED FOR FINAL SELECTION',
    subjectPrefix: 'You Are Shortlisted',
    bodyParagraphs: [
      'Congratulations! Your application stood out during our initial review and has advanced to the shortlisted cohort.',
      'Our admins are finishing final verification checks before granting whitelist access or staff roles for this season.',
    ],
    footerNote: 'Keep an eye on your status tracker for the final decision.',
  },
  accepted: {
    statusLabel: 'ACCEPTED',
    badgeBg: '#FFFFFF',
    badgeText: '#18181B',
    headline: 'WELCOME TO TAMIL ULAGAM SMP',
    subjectPrefix: 'Application Accepted',
    bodyParagraphs: [
      'Congratulations! Your Tamil Ulagam SMP application has been accepted by the server admins.',
      'Important Account Safety Notice: Acceptance on this portal does not require your Minecraft or Microsoft password. Whitelist access and staff permissions are granted separately by server admins using your username.',
    ],
    footerNote:
      'Never share your Microsoft, Google, or Discord password with anyone. Official server invites are issued strictly by Tamil Ulagam admins.',
  },
  rejected: {
    statusLabel: 'NOT SELECTED',
    badgeBg: '#18181B',
    badgeText: '#FFFFFF',
    headline: 'UPDATE ON YOUR TAMIL ULAGAM SMP APPLICATION',
    subjectPrefix: 'Application Decision',
    bodyParagraphs: [
      'Thank you sincerely for taking the time to apply to Tamil Ulagam SMP and for supporting the community.',
      'After careful consideration, we are unable to move forward with your application in this wave. Slots are limited per season, and you are welcome to reapply when future openings launch.',
    ],
    footerNote: 'We appreciate your interest and positive energy in the Tamil Ulagam community.',
  },
};

export function renderModeratorEmailTemplate(input: EmailTemplateInput): RenderedEmailTemplate {
  const cfg = TEMPLATE_COPY[input.templateKey];
  const safeChannel = escapeHtml(input.channelName || 'Tamil Ulagam');
  const safeName = escapeHtml(input.applicantName || 'Applicant');
  const safeAppId = escapeHtml(input.applicationId || 'YTMOD-2026-000000');
  const safeHandle = escapeHtml(input.youtubeHandle || '@player');
  const cleanProgram = (input.programTitle || '').trim();
  const safeProgram = cleanProgram ? escapeHtml(cleanProgram) : '';
  const cleanNotes = (input.publicApplicantNotes || '').trim();
  const safeNotes = cleanNotes ? escapeHtml(cleanNotes).replace(/\n/g, '<br />') : '';
  const trackUrl = input.trackingUrl || 'https://youtube.com';

  const safeHeaderLogo = sanitizeEmailImageSrc(input.headerLogoUrl);
  const safeHeroBanner = sanitizeEmailImageSrc(input.heroBannerUrl);

  const defaultSubject = `[${input.channelName || 'Tamil Ulagam'}] ${cfg.subjectPrefix} — ${input.applicationId || 'YTMOD-2026-000000'}`;
  const subject = (input.customSubject || '').trim() || defaultSubject;
  const preheader = `${cfg.statusLabel}: Update for Tamil Ulagam SMP application ${input.applicationId}`;

  const paragraphsHtml = cfg.bodyParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-family:'DM Sans',Arial,sans-serif;font-size:15px;line-height:1.6;color:#18181B;">${escapeHtml(
          p
        )}</p>`
    )
    .join('');

  const notesBlockHtml = safeNotes
    ? `<div style="margin:18px 0 0 0;padding:16px 18px;background-color:#FFFFFF;border:2px solid #092329;border-radius:14px;">
        <div style="font-family:'DM Sans',Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#047857;margin-bottom:6px;">
          Note from the SMP Admins
        </div>
        <div style="font-family:'DM Sans',Arial,sans-serif;font-size:14px;line-height:1.55;color:#092329;">
          ${safeNotes}
        </div>
      </div>`
    : '';

  const headerLogoHtml = safeHeaderLogo
    ? `<td width="48" valign="middle" style="padding-right:12px;">
        <img src="${safeHeaderLogo}" alt="${safeChannel}" width="42" height="42" style="display:block;width:42px;height:42px;border-radius:10px;border:2px solid #18181B;object-fit:cover;background-color:#FFFFFF;" />
      </td>`
    : '';

  const heroBannerBlockHtml = safeHeroBanner
    ? `<div style="margin:0 0 18px 0;border-radius:14px;overflow:hidden;border:2px solid #18181B;background-color:#18181B;">
        <img src="${safeHeroBanner}" alt="${safeChannel} Banner" width="530" style="display:block;width:100%;max-height:220px;object-fit:cover;" />
      </div>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#ECFDF5;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:24px;overflow:hidden;border:3px solid #092329;">
          <!-- Emerald & Teal Header Strip -->
          <tr>
            <td style="padding:28px 32px 22px 32px;background-color:#0B5E6B;border-bottom:2px solid #092329;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        ${headerLogoHtml}
                        <td valign="middle" style="font-family:'Barlow Condensed',Arial,sans-serif;font-size:22px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#FFFFFF;">
                          ${safeChannel} · SMP PORTAL
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${cfg.badgeBg};color:${cfg.badgeText};font-family:'DM Sans',Arial,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.06em;">
                      ${cfg.statusLabel}
                    </span>
                  </td>
                </tr>
              </table>
              <h1 style="margin:18px 0 0 0;font-family:'Barlow Condensed',Arial,sans-serif;font-size:34px;line-height:1.05;font-weight:800;letter-spacing:0.02em;text-transform:uppercase;color:#FFFFFF;">
                ${escapeHtml(cfg.headline)}
              </h1>
            </td>
          </tr>
          <!-- White & Mint Body -->
          <tr>
            <td style="padding:28px 32px;background-color:#FFFFFF;">
              <div style="background-color:#ECFDF5;border-radius:18px;padding:24px;border:2px solid #092329;">
                ${heroBannerBlockHtml}
                <p style="margin:0 0 14px 0;font-family:'DM Sans',Arial,sans-serif;font-size:16px;font-weight:700;color:#092329;">
                  Hi ${safeName},
                </p>
                ${paragraphsHtml}
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0 0;background-color:#FFFFFF;border-radius:14px;border:2px solid #092329;">
                  <tr>
                    <td style="padding:14px 18px;">
                      <div style="font-family:'DM Sans',Arial,sans-serif;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#047857;">
                        Application Reference
                      </div>
                      <div style="margin-top:4px;font-family:'JetBrains Mono',Consolas,monospace;font-size:17px;font-weight:700;color:#092329;">
                        ${safeAppId}
                      </div>
                      <div style="margin-top:6px;font-family:'DM Sans',Arial,sans-serif;font-size:13px;color:#092329;">
                        ${safeProgram ? `Track: <strong>${safeProgram}</strong> · ` : ''}Handle / IGN: <strong>${safeHandle}</strong> · Status: <strong>${cfg.statusLabel}</strong>
                      </div>
                    </td>
                  </tr>
                </table>
                ${notesBlockHtml}
                <div style="margin-top:22px;text-align:center;">
                  <a href="${escapeHtml(trackUrl)}" style="display:inline-block;padding:12px 26px;background-color:#047857;color:#FFFFFF;font-family:'DM Sans',Arial,sans-serif;font-size:14px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;text-decoration:none;border-radius:12px;border:2px solid #092329;">
                    Check Application Status
                  </a>
                </div>
              </div>
            </td>
          </tr>
          <!-- Mint Footer -->
          <tr>
            <td style="padding:18px 32px;background-color:#ECFDF5;border-top:2px solid #092329;">
              <p style="margin:0;font-family:'DM Sans',Arial,sans-serif;font-size:12px;line-height:1.5;color:#092329;">
                ${escapeHtml(cfg.footerNote)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${input.channelName} — Tamil Ulagam SMP Portal`,
    `Status: ${cfg.statusLabel}`,
    `Hi ${input.applicantName},`,
    ...cfg.bodyParagraphs,
    `Application ID: ${input.applicationId}`,
    `Handle / IGN: ${input.youtubeHandle}`,
    cleanNotes ? `Note from SMP Admins: ${cleanNotes}` : '',
    `Check Status: ${trackUrl}`,
    cfg.footerNote,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    templateKey: input.templateKey,
    subject,
    preheader,
    html,
    text,
  };
}
