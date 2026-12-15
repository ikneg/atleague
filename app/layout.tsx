import type { ReactNode } from 'react'
import Link from 'next/link'
import './style.css'
export const metadata={title:'AtLeague',description:'AtCoderのコンテスト成績で競うリーグ'}
export default function Layout({children}:{children:ReactNode}) {
  return <html lang="ja"><body><header><nav><Link className="brand" href="/">AtLeague</Link><Link href="/leagues">公開リーグ</Link><Link href="/account">マイページ</Link></nav></header><main>{children}</main><footer>AtLeagueはAtCoder株式会社とは関係のない非公式サービスです</footer></body></html>
}
