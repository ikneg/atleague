import type {Member} from './model'

export function canCompare(profile:{atcoder_username:string;atcoder_verified_at:string|null}|null) {
  return !!profile?.atcoder_verified_at && profile.atcoder_username.toLowerCase()==='genki_js'
}

export function withRatings(member:Member,timeline:{at:string;rating:number}[],start:string,end:string):Member {
  const from=Date.parse(start),to=Date.parse(end)
  return {...member,start_rating:timeline.filter(r=>Date.parse(r.at)<=from).at(-1)?.rating??null,
    changes:timeline.filter(r=>Date.parse(r.at)>from&&Date.parse(r.at)<=to)}
}
