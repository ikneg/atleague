# 同期のトラブル対応

[初期設定とデプロイ](../README.md) · [利用ガイド](guide.md) · [設計](architecture.md)

## 成績が更新されない

「全員の成績を同期」は、登録済みのコンテストについて参加中の人の成績を更新します。画面上の「成績の最終更新」は、参加中の全員の `profiles.synced_at` が揃うと、そのうち最も古い時刻を表示します。未同期の人がいる場合や参加中の人がいない場合は「未同期」です。手動同期ではこの時刻は更新されません。

[定期ジョブ](../supabase/scripts/cron.sql) は毎時0分に Edge Function を呼び出します。対象プロジェクトの SQL Editor で次の読み取り専用 SQL を実行し、起動、処理結果、滞留の順に確認します。

```sql
select jobname, schedule, active
from cron.job where jobname = 'atleague-hourly';

select started_at, finished_at, status, processed_users, failed_users, error_summary
from public.sync_logs order by id desc limit 10;

select count(*) filter (where due_at <= now()) as due_users,
       min(due_at) as earliest_due
from public.sync_queue;

select now() as checked_at, lease_until, catalog_from, catalog_at, catalog_page
from public.sync_state;
```

| 観測結果 | 確認・対応 |
| --- | --- |
| ジョブがない、または無効 | 停止理由を確認し、README の Cron 設定と照合する |
| ジョブは動くが新しいログがない | 関数の呼び出し履歴を確認。401 なら POST、Vault の URL と同期用シークレット、関数側の `SYNC_SECRET` を確認。409 なら排他期間中なので `lease_until` を確認する |
| `partial` | `error_summary` を確認。ユーザー別の失敗が0件でも一覧取得や結果確認に失敗する場合がある |
| `interrupted` | 前回のログが実行中のまま残り、次の実行が中断扱いにした。該当時刻の関数ログを調べる |
| `success` だが期限を過ぎた人数が多い | 1回の処理対象は最大30人。時間制限でも繰り越すため、複数回にわたって最古の期限が進むか確認する |

AtCoder が HTTP 429 を返した場合は手動同期の連打を避けます。アクセス拒否や制限が続く場合は `atleague-hourly` を停止し、原因を確認してから再開してください。

## 「集計確定待ち」が続く

次の SQL の `<league-id>` を詳細ページの URL にある UUID に置き換えます。結果は対象コンテストごとに1行です。対象がない場合もリーグの期間を確認できます。

```sql
select l.start_at, l.end_at, l.finalized_at,
       c.contest_slug, c.end_at as contest_end,
       c.results_checked_at, c.results_confirmed_at
from public.leagues l
left join public.contests c
  on c.start_at >= l.start_at and c.start_at < l.end_at
 and c.contest_type = any(l.types)
where l.id = '<league-id>'::uuid
order by c.start_at;
```

[確定処理](../supabase/migrations/202612150002_sync.sql)は以下の条件が揃うまで確定を保留します。

1. **期間の網羅**。コンテスト一覧の取得範囲がリーグの全期間を含んでいること。過去に開始したリーグでは、定期同期がアーカイブをさかのぼる間、`catalog_from` が開始日時より後になる場合があります。
2. **結果の確認**。対象の全コンテストに `results_confirmed_at` があること。終了前のコンテスト、結果未公開、Rated の結果が1件もない場合は確認できません。1回に確認するのは最大5大会です。
3. **参加者の同期**。参加中の全員の `synced_at` が、リーグ終了時刻と最後の結果確認時刻の両方に達していること。
4. **成績の照合**。`contest_rated_members` に記録された参加中の競技者に、各大会の結果確認時刻以降に取得した Rated 成績があること。

一覧取得に失敗した回は確定処理をスキップします。復旧後は次の定期同期で `finalized_at` が設定され、画面が「終了済み」に変わったことを確認します。確定結果は同じトランザクションで保存されるため、日時だけを手動で書き換えないでください。
