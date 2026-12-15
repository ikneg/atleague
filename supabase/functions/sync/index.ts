import {ratingTimeline} from '../_shared/ratings.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.90.0'
import { load } from 'npm:cheerio@1.1.2'
import { atcoder, classify, history, pause, userPath, type Contest } from '../_shared/atcoder.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth:{persistSession:false}})
function checked<T>(result: {data:T;error:{message:string}|null}): T {
  if (result.error) throw Error(result.error.message)
  return result.data
}
function catalog(html: string) {
  const $ = load(html)
  const all: string[] = []
  const contests: Contest[] = []
  $('tr').each((_, row) => {
    const cells = $(row).children('td')
    const link = cells.eq(1).find('a[href^="/contests/"]').first()
    const slug = link.attr('href')?.match(/^\/contests\/([a-z0-9][a-z0-9_-]{0,79})$/)?.[1]
    if (!slug) return
    const date = cells.eq(0).find('time').text().trim().match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)([+-]\d\d)(\d\d)$/)
    const duration = cells.eq(2).text().trim().match(/^(\d+):(\d\d)$/)
    if (!date || !duration) throw Error('unexpected contest catalog markup')
    const start = new Date(date[1]+'T'+date[2]+date[3]+':'+date[4])
    all.push(start.toISOString())
    const name = link.text().trim()
    const kind = classify(name, slug)
    if (kind) contests.push({contest_slug:slug,contest_name:name,contest_type:kind,start_at:start.toISOString(),
      end_at:new Date(+start+(Number(duration[1])*60+Number(duration[2]))*60000).toISOString()})
  })
  return {all,contests}
}

Deno.serve(async req => {
  const secret = Deno.env.get('SYNC_SECRET')
  if (req.method !== 'POST' || !secret || req.headers.get('Authorization') !== 'Bearer '+secret) return new Response(null,{status:401})
  if (!checked(await db.rpc('claim_sync'))) return new Response(null,{status:409})
  const started = Date.now()
  const errors: string[] = []
  let processed = 0
  let failed = 0
  let log: number | undefined
  try {
    log = checked(await db.from('sync_logs').insert({}).select('id').single()).id
    const previous = checked(await db.from('sync_state').select('catalog_from,catalog_at,catalog_page,catalog_floor').single())
    const observed = new Date().toISOString()
    let coveredFrom: string | null = previous.catalog_from
    try {
      const present = catalog(await atcoder('/contests/?lang=en',1))
      await pause(500)
      const archive = catalog(await atcoder('/contests/archive?lang=en&page=1',1))
      if (!archive.all.length) throw Error('empty contest archive')
      const floor = archive.all.reduce((a,b)=>a<b?a:b)
      const latest = [...archive.contests,...present.contests]
      if (latest.length) checked(await db.from('contests').upsert([...new Map(latest.map(c=>[c.contest_slug,c])).values()]))
      coveredFrom = previous.catalog_at && floor <= previous.catalog_at ? previous.catalog_from ?? floor : floor
      const pending = checked(await db.from('leagues').select('start_at').is('finalized_at',null).order('start_at').limit(1))[0]
      let page = previous.catalog_at && floor <= previous.catalog_at ? Number(previous.catalog_page) : 2
      if (pending && coveredFrom && pending.start_at < coveredFrom) {
        await pause(500)
        const older = catalog(await atcoder('/contests/archive?lang=en&page='+page,1))
        const olderFloor = older.all.reduce<string|null>((a,b)=>!a||b<a?b:a,null)
        if (older.contests.length) checked(await db.from('contests').upsert(older.contests,{ignoreDuplicates:true}))
        if (olderFloor && olderFloor < coveredFrom && (!previous.catalog_floor || olderFloor < previous.catalog_floor)) coveredFrom=olderFloor
        page = olderFloor ? page+1 : 2
        checked(await db.from('sync_state').update({catalog_page:page,catalog_floor:olderFloor}).eq('singleton',true))
      }
      checked(await db.from('sync_state').update({catalog_from:coveredFrom,catalog_at:observed}).eq('singleton',true))
    } catch (e) {
      coveredFrom=null
      errors.push(String(e).slice(0,160))
      if (/AtCoder (HTTP 429|retry deferred)/.test(String(e))) throw e
    }
    const needed = checked(await db.rpc('contests_to_confirm'))
    for (const c of needed ?? []) {
      if (Date.now()-started>35000) break
      try {
        await pause(500)
        const rows: unknown = JSON.parse(await atcoder('/contests/'+c.contest_slug+'/results/json',1))
        if (!Array.isArray(rows) || !rows.length || !rows.every(r=>typeof r?.IsRated==='boolean' && typeof r.UserScreenName==='string') ||
            !rows.some(r=>r.IsRated)) throw Error('Rated results unavailable')
        checked(await db.rpc('confirm_contest',{slug:c.contest_slug,usernames:rows.filter(r=>r.IsRated).map(r=>r.UserScreenName.toLowerCase())}))
      } catch(e) {
        errors.push(String(e).slice(0,160))
        checked(await db.from('contests').update({results_checked_at:new Date().toISOString()}).eq('contest_slug',c.contest_slug))
        if (/AtCoder (HTTP 429|retry deferred)/.test(String(e))) throw e
      }
    }
    const due = checked(await db.from('sync_queue').select('user_id,profiles!inner(atcoder_username,current_rating)').lte('due_at',observed).order('due_at').order('user_id').limit(30))
    const windows = checked(await db.from('leagues').select('start_at,end_at,types,scoring').lte('start_at',observed).is('finalized_at',null))
    const needRatings = windows.some(l=>['growth','handicap','difference','penalty','finalRating'].includes(l.scoring))
    const earliest = windows.reduce((min,l)=>Math.min(min,Date.parse(l.start_at)),Infinity)
    for (const job of due) {
      if (Date.now()-started>93000) break
      const p = Array.isArray(job.profiles) ? job.profiles[0] : job.profiles
      try {
        await pause(500)
        const readAt = new Date().toISOString()
        const rows = history(JSON.parse(await atcoder(userPath(p.atcoder_username)+'/history/json',1))).filter(r=>r.is_rated)
        const relevant = rows.filter(r=>Date.parse(r.end_at)>earliest)
        const cached = new Set<string>()
        for (let i=0;i<relevant.length;i+=100) {
          const slugs = relevant.slice(i,i+100).map(r=>r.contest_slug)
          for (const c of checked(await db.from('contests').select('contest_slug').in('contest_slug',slugs))) cached.add(c.contest_slug)
        }
        // A catalog gap must not turn a Rated result into an apparent absence.
        if (relevant.some(r=>classify(r.contest_name,r.contest_slug) && !cached.has(r.contest_slug))) throw Error('contest metadata unavailable')
        const latest = rows.reduce<(typeof rows)[number]|null>((a,b)=>!a||a.end_at<b.end_at?b:a,null)
        if (!latest && p.current_rating !== null && p.current_rating > 0) throw Error('missing Rated history')
        if (needRatings) checked(await db.rpc('cache_ratings',{uid:job.user_id,timeline:ratingTimeline(rows),observed:readAt}))
        checked(await db.rpc('store_history',{uid:job.user_id,entries:relevant.filter(r=>cached.has(r.contest_slug)),
          rating:latest?.new_rating ?? p.current_rating,observed:readAt}))
        processed++
      } catch(e) {
        failed++
        errors.push(String(e).slice(0,160))
        checked(await db.from('sync_queue').update({due_at:new Date(Date.now()+3600000).toISOString()}).eq('user_id',job.user_id))
        if (/AtCoder (HTTP 429|retry deferred)/.test(String(e))) throw e
      }
    }
    if (coveredFrom) checked(await db.rpc('freeze_leagues',{covered_from:coveredFrom,covered_to:observed}))
  } catch(e) {
    errors.push(String(e).slice(0,160))
  } finally {
    if (log !== undefined) await db.from('sync_logs').update({finished_at:new Date().toISOString(),processed_users:processed,
      failed_users:failed,status:errors.length?'partial':'success',error_summary:errors.join('\n').slice(0,4000)||null}).eq('id',log)
    await db.from('sync_state').update({lease_until:new Date().toISOString()}).eq('singleton',true)
  }
  return Response.json({processed,failed,ok:!errors.length})
})
