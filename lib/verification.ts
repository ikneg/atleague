import {createHash} from 'node:crypto'

export const proofHash=(code:string)=>createHash('sha256').update(code).digest('hex')

type Token={atcoder_username:string;token_hash:string;expires_at:string;last_attempt_at:string|null}

export function verificationState(token:Token|null,code:string,now=Date.now()) {
  if (!token || token.token_hash!==proofHash(code) || Date.parse(token.expires_at)<=now) return null
  const retryAt=token.last_attempt_at?Date.parse(token.last_attempt_at)+30000:0
  return {retryAt,username:token.atcoder_username,code,expiresAt:token.expires_at,wait:Math.max(0,Math.ceil((retryAt-now)/1000))}
}
