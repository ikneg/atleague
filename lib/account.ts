// Only resume league pages, including links for invite-only leagues.
const leaguePath=/^\/league\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?:\?invite=[A-Za-z0-9_-]{43})?$/i

export function leagueDestination(value:unknown) {
  if (typeof value!=='string') return ''
  return value==='/leagues/new'||leaguePath.test(value)?value:''
}

export function accountPath(next:string) {
  return next?'/account?'+new URLSearchParams({next}):'/account'
}
