import {expect,it} from 'vitest'
import {proofHash,verificationState} from '../lib/verification'

const now=Date.parse('2026-12-15T12:00:00Z')
const token={atcoder_username:'example',token_hash:proofHash('code'),expires_at:new Date(now+1800000).toISOString(),last_attempt_at:null}

it('発行済みのIDを保持し、初回はすぐ確認できる',()=>{
  expect(verificationState(token,'code',now)).toMatchObject({username:'example',wait:0})
})
it('期限切れ、再発行前、別アカウントのコードは表示しない',()=>{
  expect(verificationState(token,'code',now+1800000)).toBeNull()
  expect(verificationState(token,'old',now)).toBeNull()
  expect(verificationState(null,'code',now)).toBeNull()
})
it('再試行までの残り秒数を切り上げ、30秒後に確認を許可する',()=>{
  const tried={...token,last_attempt_at:new Date(now).toISOString()}
  expect(verificationState(tried,'code',now+1)?.wait).toBe(30)
  expect(verificationState(tried,'code',now+29999)?.wait).toBe(1)
  expect(verificationState(tried,'code',now+30000)?.wait).toBe(0)
})
