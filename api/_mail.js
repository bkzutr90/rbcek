// Email keluar lewat Gmail. Perlu GMAIL_USER dan GMAIL_APP_PASSWORD di env.
import nodemailer from 'nodemailer'

export const mailReady = () => Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)
export const EMAIL_RE = /^[^\s@`<>,;"]+@[^\s@`<>,;"]+\.[^\s@`<>,;"]+$/

let transport
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const FONT = 'font-family:Segoe UI,Roboto,Arial,sans-serif'

// Tampilan email: tabel + style inline, karena banyak aplikasi email mengabaikan CSS lain
export function layout({ title, intro, code, button, note }) {
  const site = process.env.SITE_URL || ''
  const p = (v, style) => `<p style="margin:0 0 16px;${style}">${esc(v)}</p>`
  return `<!doctype html><html lang="id"><body style="margin:0;padding:0;background:#eef1fa">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1fa"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;${FONT}">
<tr><td align="center" bgcolor="#0f1b4d" style="background:#0f1b4d;padding:24px">
${site ? `<img src="${esc(site)}/icon-192.png" width="56" height="56" alt="" style="display:block;margin:0 auto 8px;border-radius:12px">` : ''}
<div style="color:#ffffff;font-size:20px;font-weight:800">Roblox <span style="color:#5aa2ff">Checker</span></div>
<div style="color:#9fb0e0;font-size:12px">by Ferrsyz</div></td></tr>
<tr><td align="center" style="padding:28px 24px 12px">
<h1 style="margin:0 0 12px;font-size:21px;color:#101a3d">${esc(title)}</h1>
${p(intro, 'font-size:15px;line-height:1.6;color:#46527a')}
${code ? `<div style="display:inline-block;margin:0 0 20px;padding:14px 22px 14px 30px;background:#eef4ff;border:1px dashed #5a8cff;border-radius:12px;font-size:32px;font-weight:800;letter-spacing:8px;color:#1d4ed8">${esc(code)}</div>` : ''}
${button ? `<div style="margin:4px 0 20px"><a href="${esc(button.url)}" style="display:inline-block;padding:14px 30px;background:#2563eb;color:#ffffff;border-radius:10px;font-size:15px;font-weight:700;text-decoration:none">${esc(button.label)}</a></div>
<p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#8a93b2;word-break:break-all">Tombol tidak bisa diklik? Salin link ini:<br><a href="${esc(button.url)}" style="color:#2563eb">${esc(button.url)}</a></p>` : ''}
${note ? p(note, 'font-size:13px;line-height:1.5;color:#8a93b2') : ''}
</td></tr>
<tr><td align="center" style="padding:14px 24px;border-top:1px solid #e6e9f5;font-size:12px;color:#8a93b2">Email otomatis, tidak perlu dibalas.</td></tr>
</table></td></tr></table></body></html>`
}

// Versi teks biasa untuk aplikasi email yang tidak menampilkan HTML
export const plain = ({ title, intro, code, button, note }) => [title, intro, code, button && `${button.label}: ${button.url}`, note].filter(Boolean).join('\n\n')

export async function sendMail(to, subject, view) {
  if (!mailReady()) throw new Error('Email belum diatur di server.')
  transport ??= nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 7000,
  })
  await transport.sendMail({ from: `"Roblox Checker (no-reply)" <${process.env.GMAIL_USER}>`, to, subject, text: plain(view), html: layout(view) })
}
