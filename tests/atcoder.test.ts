import {expect,it} from 'vitest'
import {history,classify,validUsername,userPath,atcoder} from '../supabase/functions/_shared/atcoder'
import fixture from './fixtures/history.json'
it('履歴を検証してRatedフラグとUTC日時を保持する',()=>{
 expect(history(fixture)).toMatchObject([{contest_slug:'abc108',performance:1600,is_rated:true,end_at:'2018-09-01T13:40:00.000Z'},
  {contest_slug:'arc110',is_rated:false}])
 expect(()=>history([...fixture,fixture[0]])).toThrow()
 expect(()=>history([{...fixture[0],Performance:'1600'}])).toThrow()
})
it('シリーズ名、ID、接続先を検証する',async()=>{
 expect(classify('Sponsored AtCoder Grand Contest 005','event005')).toBe('AGC')
 expect(classify('AtCoder Heuristic Contest 005','ahc005')).toBeNull()
 expect(validUsername('User01')).toBe(true)
 expect(validUsername('Legacy_User')).toBe(true)
 expect(validUsername('a/../x')).toBe(false)
 expect(()=>userPath('..')).toThrow()
 expect(userPath('名前-#?')).toBe('/users/%E5%90%8D%E5%89%8D-%23%3F')
 await expect(atcoder('//example.org')).rejects.toThrow('invalid AtCoder origin')
})

it('公開プロフィールの所属とレートを読み取り、別IDのページを拒否する', async ()=>{
 const {parseProfile}=await import('../lib/profile')
 const html='<title>Legacy-User - AtCoder</title><table><tr><th>Affiliation</th><td>Team AtLeague-test</td></tr><tr><th>Rating</th><td><span>1200</span></td></tr></table>'
 expect(parseProfile(html,'legacy-user')).toEqual({username:'Legacy-User',affiliation:'Team AtLeague-test',rating:1200})
 expect(()=>parseProfile(html,'otheruser')).toThrow()
})

it('未レートの案内が出るプロフィールから所属を読み取る', async ()=>{
 const {parseProfile}=await import('../lib/profile')
 const profile='<title>NewUser - AtCoder</title><table><tr><th>Affiliation</th><td>AtLeague-test</td></tr></table>'
 const notice='<p>This user has not competed in a rated contest yet.</p>'
 expect(parseProfile(profile+notice,'NewUser')).toEqual({username:'NewUser',affiliation:'AtLeague-test',rating:null})
 expect(()=>parseProfile(profile,'NewUser')).toThrow('レートを確認できません')
})
