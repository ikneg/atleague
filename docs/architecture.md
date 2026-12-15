# 設計と実装の対応

[README](../README.md) · [利用ガイド](guide.md) · [同期のトラブル対応](operations.md)

## リクエストの流れ

1. [認証コールバック](../app/auth/callback/route.ts)で Google ログイン後のセッションを確立します。[認証と DB 接続](../lib/db.ts)はログインユーザーの取得とサーバー専用の DB 操作を分けています。
2. [Server Actions](../app/actions.ts) が入力を検証し、本人確認や加入時には [AtCoder プロフィール](../lib/profile.ts)を取得します。本人確認コードの原文はブラウザーの HttpOnly Cookie に、ハッシュと期限は DB に保存します。
3. PostgreSQL の `manage_league` が認証 ID を競技者 ID に変換します。既存リーグの更新では対象行をロックし、権限や定員を確認して参加状態と操作履歴を更新します。
4. [リーグ詳細画面](../app/league/%5Bid%5D/page.tsx) は `league_detail` の返す閲覧可能なデータを表示します。確定前は [rankings](../lib/model.ts) が順位を計算し、確定後は保存済みの順位を参照します。

## ID とデータの関係

| テーブル | 役割 |
| --- | --- |
| `profiles` | 競技者ごとに1行。代理追加時は `auth_user_id` が空で、本人確認後に認証ユーザーと結び付く。AtCoder ID の一意性は大小文字を区別しない |
| `leagues` / `league_members` | 主催者と参加者はどちらも `profiles.id` を参照。`status` は競技への参加状態、`self_joined` は本人が参加手続きを済ませたかを表す |
| `league_audit_logs` | 代理追加、棄権、再参加、除名を記録 |
| `contests` / `performances` | コンテスト情報と競技者ごとの成績をリーグ間で共有。成績の主キーは `(user_id, contest_slug)` |
| `contest_rated_members` | 結果確認時に照合できた Rated 参加者。履歴の取りこぼしを確定前に検出する |
| `league_final_results` | 確定時のルール、参加者、成績、順位などをリーグ単位で保存 |

## 成績の更新経路

| 契機 | 更新範囲 |
| --- | --- |
| 参加・代理追加 | 対象者の履歴から登録済みの対象コンテストの不足分を補完。既存の成績は保持 |
| 主催者の手動同期 | 参加中の全員について登録済みの対象コンテストの成績を `cache_performances` で更新 |
| [定期同期](../supabase/functions/sync/index.ts) | 大会一覧と結果を確認し、`store_history` で成績・現在レート・同期時刻・次回予定を更新。`freeze_leagues` で確定可能なリーグを保存 |

手動同期と定期同期は取得時刻を比較し、新しい成績を古い取得結果で上書きしないようにしています。画面の「成績の最終更新」の算出元は `league_snapshot` です。

## 変更時に確認する箇所

[マイグレーション](../supabase/migrations/)は番号順に適用します。初期定義の後に関数を置き換えているため、変更時は最後の定義を確認してください。

- **参加条件・権限** は `005` の `manage_league` と `001` の更新制限トリガー、`league_detail` を併せて確認します。
- **集計ルール** は `001` の `league_snapshot`、TypeScript の `rankings`、`002` の `freeze_leagues` を揃えます。平均の比較には合計と回数の交差積を使います。[順位テスト](../tests/ranking.test.ts)と [DB テスト](../tests/database.sql)で確認します。
- **AtCoder の形式変更** は [共通パーサー](../supabase/functions/_shared/atcoder.ts)、Edge Function 内の `catalog`、[取得処理のテスト](../tests/atcoder.test.ts)を確認します。履歴の保存処理は `006` にあります。
