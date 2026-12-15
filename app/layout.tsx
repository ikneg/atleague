import type {ReactNode} from 'react'
import Link from 'next/link'
import {user} from '../lib/db'
import './style.css'

export const metadata={title:'AtLeague',description:'AtCoderのコンテスト成績で競うリーグ'}

export default async function Layout({children}:{children:ReactNode}) {
  const me=await user()
  return <html lang="ja"><body>
    <header>
      <nav aria-label="メインメニュー">
        <Link className="brand" href="/">AtLeague</Link>
        <Link href="/leagues">公開リーグ</Link>
        <div className="account-links">
          {me?<Link href="/account">マイページ</Link>:<>
            <Link href="/account">ログイン</Link>
            <Link className="register-link" href="/account?mode=signup">新規登録</Link>
          </>}
        </div>
      </nav>
    </header>
    <main>{children}</main>
    <footer>AtLeagueはAtCoder株式会社とは関係のない非公式サービスです</footer>
  </body></html>
}
