import { load } from 'cheerio'
import { atcoder, userPath, validUsername } from '../supabase/functions/_shared/atcoder'

export function parseProfile(html: string, requested: string) {
  const $ = load(html)
  const username = $('title').text().trim().match(/^(.+?)\s*-\s*AtCoder$/)?.[1]
  if (!username || !validUsername(username) || username.toLowerCase() !== requested.toLowerCase()) throw Error('プロフィールを確認できません')
  const rows = $('tr').toArray()
  const field = (name: string) => rows.find(row => $(row).children('th,td').first().text().trim() === name)
  const affiliation = field('Affiliation')
  const ratingRow = field('Rating')
  const matches = field('Rated Matches')
  const cell = (row: (typeof rows)[number]) => $(row).children('td').last().text().trim()
  const value = ratingRow ? cell(ratingRow) : ''
  const rating = /^\d+$/.test(value) ? Number(value) : null
  const unrated = matches
    ? cell(matches) === '0'
    : !ratingRow && $('body').text().includes('This user has not competed in a rated contest yet.')
  if (rating === null && !unrated) throw Error('レートを確認できません')
  return { username, affiliation: affiliation ? cell(affiliation) : '', rating }
}

export async function profile(username: string) {
  return parseProfile(await atcoder(userPath(username) + '?lang=en&contestType=algo'), username)
}
