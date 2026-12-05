import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/decodeur.js';
import { suggestReplies } from '../lib/decoder-models.mjs';

const sample = {replies:[
 {style:'Simple', text:'Avec plaisir !'},
 {style:'Direct', text:'Jeudi à 18 h ?'},
 {style:'Chaleureux', text:'Ça me ferait plaisir de te voir.'}
]};
const content=JSON.stringify(sample);
const example={conversation:'Ça te dit de prendre un café ?',instruction:'Answer in French; return JSON.'};
const config={CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_AI_TOKEN:'fixture',DECODER_GROQ_FALLBACK:'1',GROQ_API_KEY:'fixture'};
const json=(value,status=200) => new Response(JSON.stringify(value),{status});
const primary=()=>json({success:true,result:{choices:[{message:{content}}]}});
const backup=()=>json({choices:[{message:{content}}]});
const maxed=()=>json({success:false,errors:[{code:3036}]},429);

test('Cloudflare serves first and validates all three replies',async()=>{
 let seen=[];
 const r=await suggestReplies({...example,env:config,fetcher:async(u,i)=>{seen.push(new URL(u).hostname);assert.equal(JSON.parse(i.body).response_format.type,'json_object');return primary();}});
 assert.deepEqual(seen,['api.cloudflare.com']);
 assert.deepEqual(r.replies,sample.replies);
});
test('quota and transient failure use Groq only when fallback is enabled',async()=>{
 for(const bad of [maxed,()=>json({},503),()=>{throw new Error('network');}]){
  let seen=[];
  const r=await suggestReplies({...example,env:config,fetcher:async u=>{const h=new URL(u).hostname;seen.push(h);return h==='api.cloudflare.com'?bad():backup();}});
  assert.deepEqual(seen,['api.cloudflare.com','api.groq.com']);
  assert.deepEqual(r.replies,sample.replies);
 }
 for(const [env,bad,code] of [[{...config,DECODER_GROQ_FALLBACK:'0'},maxed,429],[config,()=>json({},401),401]]){
  let called=0;
  const r=await suggestReplies({...example,env,fetcher:async()=>{called++;return bad();}});
  assert.equal(r.status,code);assert.equal(called,1);
 }
});
test('fallback costs one daily slot; fourth success blocked; failed request releases slot',async()=>{
 const savedFetch=globalThis.fetch;const keys={...config,UPSTASH_REDIS_REST_URL:'https://redis.invalid',UPSTASH_REDIS_REST_TOKEN:'fixture',QUOTA_SALT:'fixture'};
 const previous=Object.fromEntries(Object.keys(keys).map(k=>[k,process.env[k]]));Object.assign(process.env,keys);
 const quota=new Map();let seen=[],down=false;
 globalThis.fetch=async (u,i)=>{
   const host=new URL(u).hostname;
   if(host==='redis.invalid'){
     const [cmd,script,n,k,lim]=JSON.parse(i.body);
     if(cmd==='GET')return json({result:quota.get(script)??0});
     let v=quota.get(k)??0;
     if(lim!==undefined){ if(v>=Number(lim))return json({result:0});quota.set(k,++v); }
     else {v=Math.max(0,v-1);quota.set(k,v);}
     return json({result:v});
   }
   seen.push(host);
   return host==='api.cloudflare.com'?maxed():(down?json({},503):backup());
 };
 const ask=async (method='GET')=>{
   let status,body;
   await handler({method,headers:{'x-vercel-forwarded-for':'192.0.2.7'},body:{conversation:example.conversation,tone:'naturel',language:'fr'}},{
     setHeader(){},status(c){status=c;return this},json(r){body=r;return this}
   });return {status,body};
 };
 try{
   assert.equal((await ask()).body.limit,3);
   down=true;
   assert.equal((await ask('POST')).status,503);
   assert.equal((await ask()).body.remaining,3);
   down=false;seen=[];
   for(let left=2;left>=0;left--){const r=await ask('POST');assert.equal(r.status,200);assert.equal(r.body.remaining,left);}
   const stopped=await ask('POST');assert.equal(stopped.status,429);
   assert.equal(seen.length,6);
 }finally{globalThis.fetch=savedFetch;for(const k of Object.keys(keys)){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}
});
