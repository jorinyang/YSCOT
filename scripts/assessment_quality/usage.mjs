// Used only by this paid, opt-in test process. No request data, private
// reasoning, credentials, answers or identifiers go into the usage log.
import {appendFileSync} from 'node:fs';
const send=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
  if(String(url)!=='https://api.deepseek.com/chat/completions'||!process.env.DEEPSEEK_API_KEY)
    throw Error('External calls disabled');
  const start=Date.now();
  const res=await send(url,{...opts,redirect:'error'});
  const out=await res.clone().json().catch(()=>({}));
  appendFileSync('../usage.jsonl',JSON.stringify({
    status:res.status,model:out.model,ms:Date.now()-start,stop:out.choices?.[0]?.finish_reason,
    input:out.usage?.prompt_tokens,output:out.usage?.completion_tokens
  })+'\n');
  return res;
};
