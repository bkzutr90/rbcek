import { guard, issueToken } from './_guard.js'

export default async function handler(req, res) {
  if (!(await guard(req, res, { name: 'token', limit: 30, token: false }))) return
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json(issueToken())
}
