// Email keluar lewat Gmail. Perlu GMAIL_USER dan GMAIL_APP_PASSWORD di env.
import nodemailer from 'nodemailer'

export const mailReady = () => Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)
export const EMAIL_RE = /^[^\s@`<>,;"]+@[^\s@`<>,;"]+\.[^\s@`<>,;"]+$/

let transport
export async function sendMail(to, subject, text) {
  if (!mailReady()) throw new Error('Email belum diatur di server.')
  transport ??= nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 7000,
  })
  await transport.sendMail({ from: `"Roblox Checker (no-reply)" <${process.env.GMAIL_USER}>`, to, subject, text })
}
