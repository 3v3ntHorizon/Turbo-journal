/* Encrypted storage: every record is AES-GCM encrypted with a key derived from the PIN. */
const Store=(()=>{
let db,key=null;
const enc=new TextEncoder(),dec=new TextDecoder();
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const done=t=>new Promise((ok,no)=>{t.oncomplete=()=>ok();t.onerror=t.onabort=()=>no(t.error)});
const b64=u=>{u=new Uint8Array(u);let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)};
const un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function open(){
  if(db)return;
  const r=indexedDB.open('inkwell',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('items',{keyPath:'id'})};
  db=await req(r);
}
const tx=(s,m='readonly')=>db.transaction(s,m);
async function derive(pin,salt){
  const base=await crypto.subtle.importKey('raw',enc.encode(pin),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:310000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(obj,k=key){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(JSON.stringify(obj)));
  return{iv:b64(iv),data:b64(data)};
}
async function unseal(r,k=key){
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un(r.iv)},k,un(r.data))));
}
const meta=()=>req(tx('meta').objectStore('meta').get('lock'));
async function create(pin){
  const salt=crypto.getRandomValues(new Uint8Array(16));
  key=await derive(pin,salt);
  const m={salt:b64(salt),check:await seal('ok')};
  const t=tx('meta','readwrite');t.objectStore('meta').put(m,'lock');await done(t);
}
async function unlock(pin){
  const m=await meta(),k=await derive(pin,un(m.salt));
  try{await unseal(m.check,k)}catch{return false}
  key=k;return true;
}
async function all(){
  const rows=await req(tx('items').objectStore('items').getAll());
  return Promise.all(rows.map(r=>unseal(r)));
}
async function put(o){
  const r={id:o.id,...await seal(o)};
  const t=tx('items','readwrite');t.objectStore('items').put(r);await done(t);
}
async function remove(id){const t=tx('items','readwrite');t.objectStore('items').delete(id);await done(t)}
async function changePin(pin){
  const items=await all(),salt=crypto.getRandomValues(new Uint8Array(16)),k=await derive(pin,salt);
  const rows=await Promise.all(items.map(async o=>({id:o.id,...await seal(o,k)})));
  const m={salt:b64(salt),check:await seal('ok',k)};
  const t=db.transaction(['meta','items'],'readwrite');   // one transaction: all or nothing
  t.objectStore('meta').put(m,'lock');rows.forEach(r=>t.objectStore('items').put(r));
  await done(t);key=k;
}
async function backup(){
  const m=await meta(),records=await req(tx('items').objectStore('items').getAll());
  return JSON.stringify({app:'inkwell',version:1,...m,records});
}
async function readBackup(text,pin){
  const b=JSON.parse(text);
  if(b.app!=='inkwell')throw new Error('This is not an Inkwell backup file.');
  const k=await derive(pin,un(b.salt));
  try{await unseal(b.check,k)}catch{throw new Error('That PIN does not open this backup.')}
  return Promise.all(b.records.map(r=>unseal(r,k)));
}
return{open,meta,create,unlock,all,put,remove,changePin,backup,readBackup};
})();
