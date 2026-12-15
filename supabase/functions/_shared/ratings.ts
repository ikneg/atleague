import type {History} from './atcoder.ts'

// Keep all Rated changes, including series outside the league, for historical ratings.
export function ratingTimeline(rows:History[]) {
  return rows.filter(row=>row.is_rated)
    .sort((a,b)=>Date.parse(a.end_at)-Date.parse(b.end_at))
    .map(row=>({at:row.end_at,rating:row.new_rating}))
}
