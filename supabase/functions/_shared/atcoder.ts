export function validUsername(username: string) {
  return username.length > 0 && username !== '.' && username !== '..' &&
    !/[\/\\\p{Cc}\p{Cs}]/u.test(username)
}

export function userPath(username: string) {
  if (!validUsername(username)) throw Error('AtCoder IDを確認してください')
  return '/users/' + encodeURIComponent(username)
}

const base = 'https://atcoder.jp'
const slugPattern = /^[a-z0-9][a-z0-9_-]{0,79}$/
export const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

export async function atcoder(path: string, retries = 0): Promise<string> {
  const url = new URL(path, base)
  if (url.origin !== base) throw Error('invalid AtCoder origin')
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(6000) })
    if (response.ok) return response.text()
    const retryable = response.status === 429 || response.status >= 500
    await response.body?.cancel()
    if (!retryable || attempt >= retries) throw Error('AtCoder HTTP ' + response.status)
    const header = response.headers.get('Retry-After')
    const wait = header ? (/^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()) : 1000 * 2 ** attempt
    if (!Number.isFinite(wait) || wait > 8000) throw Error('AtCoder retry deferred')
    await pause(Math.max(1000, wait))
  }
}

export type Contest = { contest_slug: string; contest_name: string; contest_type: string; start_at: string; end_at: string }
export type History = { contest_slug: string; contest_name: string; performance: number; contest_rank: number; old_rating: number; new_rating: number; is_rated: boolean; end_at: string }

export function history(raw: unknown): History[] {
  if (!Array.isArray(raw)) throw Error('invalid history')
  const seen = new Set<string>()
  return raw.map(item => {
    const slug = typeof item?.ContestScreenName === 'string' ? item.ContestScreenName.replace(/\.contest\.atcoder\.jp$/, '') : ''
    if (!slugPattern.test(slug) || seen.has(slug) || typeof item.IsRated !== 'boolean' ||
      typeof item.ContestName !== 'string' || typeof item.EndTime !== 'string' || !Number.isFinite(Date.parse(item.EndTime)) ||
      ![item.Place, item.OldRating, item.NewRating, item.Performance].every((v: unknown) => Number.isInteger(v) && Math.abs(Number(v)) <= 2147483647) ||
      (item.IsRated && (item.Place < 1 || item.OldRating < 0 || item.NewRating < 0))) throw Error('invalid history row')
    seen.add(slug)
    return { contest_slug: slug, contest_name:item.ContestName, performance: item.Performance, contest_rank: item.Place,
      old_rating: item.OldRating, new_rating: item.NewRating, is_rated: item.IsRated, end_at: new Date(item.EndTime).toISOString() }
  })
}

export function classify(name: string, slug: string): string | null {
  const match = name.match(/\bAtCoder (Beginner|Regular|Grand) Contest\b/i)
  const names: Record<string, string> = {beginner:'ABC',regular:'ARC',grand:'AGC'}
  return match ? names[match[1].toLowerCase()] : slug.match(/^(abc|arc|agc)\d+$/)?.[1].toUpperCase() ?? null
}
