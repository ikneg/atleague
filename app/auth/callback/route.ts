import {NextRequest, NextResponse} from 'next/server'
import {accountPath,leagueDestination} from '../../../lib/account'
import {auth} from '../../../lib/db'

export async function GET(request:NextRequest) {
  const next=leagueDestination(request.cookies.get('atl-after-login')?.value)
  const url=new URL(accountPath(next),process.env.NEXT_PUBLIC_APP_URL!)
  const params=request.nextUrl.searchParams
  const code=params.get('code')
  if (params.get('error')==='access_denied') {
    url.searchParams.set('message','Googleログインをキャンセルしました。')
  } else if (!code || (await (await auth()).auth.exchangeCodeForSession(code)).error) {
    url.searchParams.set('message','Googleログインを完了できませんでした。もう一度お試しください。')
  }
  const response=NextResponse.redirect(url)
  response.cookies.set('atl-after-login','',{path:'/auth/callback',maxAge:0})
  return response
}
