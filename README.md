# AtLeague

AtCoderのRatedコンテストの平均パフォーマンスで競う非公式リーグです。画面の日時はJST、データベースの日時はタイムゾーン付きで管理します。

## ドキュメント

- [利用ガイド](docs/guide.md)で、本人確認、参加・主催の手順、順位の計算例を確認できます。
- [設計と実装の対応](docs/architecture.md)には、認証、データ構造、成績の更新経路をまとめています。
- [同期のトラブル対応](docs/operations.md)には、更新が遅いときや集計が確定しないときの確認手順と SQL があります。

## ローカル開発

Node.js 22または24、npm、Supabase CLIを用意します。ローカルSupabaseを利用する場合はDockerも必要です。

```sh
npm install
cp .env.example .env.local
supabase start
supabase db reset
supabase status
npm run dev
```

`supabase status` のAPI URL、anon key、service role keyを対応する環境変数に設定します。ブラウザーで `http://localhost:3000` を開きます。ローカルのSupabaseでGoogle認証を試す場合は、Googleの承認済みリダイレクトURIに `http://127.0.0.1:54321/auth/v1/callback` を追加し、CLI用の環境変数 `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` と `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` を設定してから起動します。

## Supabase認証とVercel

1. Supabaseプロジェクトを用意し、`supabase link --project-ref <ref>` で紐づけます。`supabase db push --remote --dry-run` で適用予定のマイグレーションを確認し、`supabase db push --remote` で適用します。CLIが `--remote` に対応していない場合は `--linked` を使います。`127.0.0.1:54322` への接続エラーが出た場合は、コマンドの接続先がローカルDBになっています。 [ローカルとホスト済みプロジェクトの指定](https://supabase.com/docs/guides/local-development/local-and-hosted-projects)
2. Google Cloudでウェブアプリ用のOAuthクライアントを作成し、承認済みリダイレクトURIに `https://<project-ref>.supabase.co/auth/v1/callback` を登録します。SupabaseのAuthentication → ProvidersでGoogleを有効にしてクライアントIDとシークレットを保存します。新規登録を許可し、Googleでログインできることを確認してからEmailを無効にします。 [Google認証の設定](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. Authentication → URL ConfigurationでSite URLを公開アプリのオリジンに設定し、Redirect URLsに `https://<app>/auth/callback` を追加します。ローカルから同じプロジェクトを使う場合は `http://localhost:3000/auth/callback` も追加します。
4. Vercelにリポジトリを取り込み、Next.jsプリセットとNode.js 22または24を選択します。`.env.example` の4変数を登録し、`NEXT_PUBLIC_APP_URL` を公開オリジンに設定してデプロイします。Service Role Keyはサーバー専用変数です。 [VercelのNext.js設定](https://vercel.com/docs/frameworks/full-stack/nextjs)

## 同期とCron

`openssl rand -hex 32` などで同期専用シークレットを生成します。Supabase Edge FunctionsのSecretsで `SYNC_SECRET` に設定し、`supabase functions deploy sync` を実行します。関数は専用シークレットをBearerヘッダーで検証します。Vaultで `atleague_project_url` にプロジェクトのAPI URL、`atleague_sync_secret` に同じ同期用シークレットを登録し、SQL Editorで `supabase/scripts/cron.sql` を実行します。1時間ごとの実行記録を Cron の履歴と `sync_logs` で確認します。 [Supabaseの関数スケジュール](https://supabase.com/docs/guides/functions/schedule-functions)

同期は直列の取得、タイムアウト、バックオフ、永続キュー、3分間の排他リースを使用します。実行枠に収まらない対象は次回に繰り越します。失敗時は保存済み成績を維持します。運用時はキュー最古の期日と失敗件数、DBと関数の使用量を監視します。 [Edge Functionsの制限](https://supabase.com/docs/guides/functions/limits)

## AtCoderデータ

AtCoderへの接続は `https://atcoder.jp` に固定します。公開プロフィールの所属欄、コンテスト一覧、非公式の履歴・結果JSONを使用します。サイト側から形式が変更された場合や結果が公開されない場合は、集計が遅れる可能性があります。AtCoderの利用条件に従い、アクセス拒否や継続的な制限がある場合はCronを停止してください。 [AtCoderの利用規約](https://atcoder.jp/tos) · [公開プロフィール例](https://atcoder.jp/users/tourist?lang=en) · [履歴JSONの公開レスポンス例](https://qiita.com/anqooqie/items/92005e337a0d2569bdbd)

## 検証

```sh
npm run lint
npm run typecheck
npm test
npm run build
psql "$ATLEAGUE_TEST_DB_URL" -v ON_ERROR_STOP=1 -f tests/database.sql
```

DBテストにはマイグレーションを適用したテスト専用Supabaseを使ってください。テストデータはトランザクションの最後でロールバックします。
