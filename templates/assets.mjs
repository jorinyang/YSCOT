// The library groups references in rooms the current instructor manages.
// The same asset can have several immutable snapshots and display names.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {checkVersion,version,requireValid} from './assessment.mjs';
import {visible} from './integrity.mjs';
import Rules from './assessment-rules.js';

function publicLink(value){
  let url;
  try{url=new URL(value);}catch{}
  requireValid(url&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&url.href.length<=2048,
    '请填写完整的 HTTP 或 HTTPS 公开链接');
  return url.href;
}

export function library(rooms,target){
  const rows=[],index=new Map(),groups=new Map();
  for(const {code,title,meta,st,directory} of rooms){
    function add(raw,link,retired=false){
      const id=link?raw.id:raw.stored;
      if(!id)return;
      const assetId=raw.assetId||version(['asset',code,id]);
      const snapshot=raw.assetVersion||raw.digest||version(['original',assetId,raw.size,raw.at,link?raw.url:null]);
      const token=version([code,id,snapshot,retired]);
      const projectable=!link&&raw.projectable!==false&&/\.(pptx?|html?)$/i.test(raw.name||'');
      const ref={room:code,title,id,token,name:raw.name,assetId,snapshot,retired,link,
        source:raw.origin?.title||raw.referencedFrom?.title||title,
        type:link?'外链':raw.type||path.extname(raw.name||'').slice(1),size:raw.size||0,
        projectable:!retired&&projectable,projecting:!retired&&projectable&&st.config?.courseFile===id,
        selected:!retired&&visible(raw),visible:!retired&&!!st.config?.materialOpen&&visible(raw),
        at:raw.at,removedAt:raw.removedAt,batch:raw.batch||0};
      index.set(token,{raw,ref,directory});
      rows.push(ref);
      if(!groups.has(assetId))groups.set(assetId,[]);
      groups.get(assetId).push(ref);
    }
    for(const f of meta.files||[])add(f,false);
    for(const f of st.materials||[])add(f,true);
    for(const f of meta.retiredFiles||[])add(f,false,true);
    for(const f of st.retiredLinks||[])add(f,true,true);
  }
  rows.sort((a,b)=>a.token.localeCompare(b.token));
  return {rows,index,groups,revision:version([target,rows])};
}

export function importReferences(target,st,meta,lib,b){
  checkVersion(b.revision,lib.revision,true);
  const tokens=Array.from(new Set(Array.isArray(b.selected)?b.selected:[]));
  requireValid(tokens.length&&tokens.length<=20,'请选择 1 至 20 项资产');
  const files=[...meta.files||[]],materials=[...st.materials||[]],copies=[],selected=new Set();
  for(const token of tokens){
    const item=lib.index.get(token);
    requireValid(item,'可引用范围已变化，请重新选择',409);
    const {raw,ref,directory}=item;
    const pair=ref.assetId+'|'+ref.snapshot;
    requireValid(!selected.has(pair),'同一版本只需选择一次');
    requireValid(!lib.groups.get(ref.assetId).some(x=>x.room===target&&!x.retired&&x.snapshot===ref.snapshot),
      '该版本已经在本场使用，请刷新',409);
    selected.add(pair);
    const common={name:ref.name,assetId:ref.assetId,assetVersion:ref.snapshot,origin:raw.origin,
      referencedFrom:{room:ref.room,title:ref.title,id:ref.id},at:new Date().toISOString(),
      batch:0,released:false,projectable:false};
    if(ref.link){
      materials.push({...common,id:'m-'+randomUUID(),type:'link',url:publicLink(raw.url),description:raw.description});
    }else{
      const file=path.resolve(directory,ref.id);
      requireValid(path.dirname(file)===path.resolve(directory)&&fs.lstatSync(file,{throwIfNoEntry:false})?.isFile(),
        '源文件未找到，请核对原件',409);
      const stored=randomUUID()+path.extname(file);
      const entry={...common,stored,source:raw.source||'material',type:raw.type,size:fs.statSync(file).size,
        digest:raw.digest,pages:raw.pages};
      files.push(entry);copies.push({from:file,file:entry});
    }
  }
  return {copies,meta:{...meta,files},patch:{materials}};
}

export function editReference(target,st,meta,lib,b){
  checkVersion(b.revision,lib.revision,true);
  const name=Rules.text(b.name);
  const at=new Date().toISOString(),links=[...st.materials||[]];
  if(b.action==='link'){
    requireValid(name&&name.length<=120,'链接名称应为 1 至 120 字');
    const url=publicLink(b.url);
    requireValid(!links.some(x=>x.url===url),'本场已登记该链接');
    const link={id:'m-'+randomUUID(),name,url,type:'link',at,released:false,assetId:randomUUID()};
    return {patch:{materials:[...links,link]}};
  }
  const {raw,ref}=lib.index.get(b.token)||{};
  requireValid(raw&&ref.room===target&&!ref.retired,'请选择本场正在使用的引用',409);
  const id=ref.id,patch={};
  if(b.action==='remove'){
    if(ref.link){
      patch.materials=links.filter(x=>x.id!==id);
      patch.retiredLinks=[...(st.retiredLinks||[]),{...raw,removedAt:at}];
    }else{
      meta={...meta,files:meta.files.filter(x=>x.stored!==id),retiredFiles:[...(meta.retiredFiles||[]),{...raw,removedAt:at}]};
    }
  }else{
    requireValid(b.action==='rename','请选择改名或移出');
    requireValid(name&&name.length<=120&&!/[\x00-\x1f/\\]/.test(name),'请输入有效名称，最多 120 字');
    if(ref.link){
      patch.materials=links.map(x=>x.id===id?{...x,name}:x);
    }else{
      requireValid(path.extname(raw.name).toLowerCase()===path.extname(name).toLowerCase(),'请保留原来的扩展名');
      const projectable=typeof b.projectable==='boolean'?b.projectable:raw.projectable;
      meta={...meta,files:meta.files.map(x=>x.stored===id?{...x,name,projectable}:x)};
    }
  }
  if(!ref.link&&st.config?.courseFile===id&&(b.action==='remove'||b.projectable===false)){
    patch.config={...st.config,courseFile:'',coursePages:0,slide:0,courseRevision:(st.config.courseRevision||0)+1};
  }
  return {patch,meta};
}
