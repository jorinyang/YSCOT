import fs from 'node:fs';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';

const ZIP_CRC=(function(){const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xEDB88320^(c>>>1)):(c>>>1);t[n]=c>>>0;}return t;})();
function zipCrc32(buf){let c=0xFFFFFFFF;for(let i=0;i<buf.length;i++)c=ZIP_CRC[(c^buf[i])&0xFF]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
function zipDosTime(d){const y=Math.max(1980,d.getFullYear());return {time:((d.getHours()&31)<<11)|((d.getMinutes()&63)<<5)|((d.getSeconds()/2)&31),date:(((y-1980)&127)<<9)|(((d.getMonth()+1)&15)<<5)|(d.getDate()&31)};}
// Read one attachment at a time and respect response backpressure, even for a large class.
async function* makeZip(entries){
  const central=[];let offset=0;const dt=zipDosTime(new Date());
  for(const e of entries){
    const name=Buffer.from(e.name,'utf8');
    const data=e.data??await fs.promises.readFile(e.path);
    if(data.length!==e.size)throw Error('附件已变化，请重新下载');
    const crc=zipCrc32(data); const lh=Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50,0);lh.writeUInt16LE(20,4);lh.writeUInt16LE(0x0800,6);lh.writeUInt16LE(0,8);lh.writeUInt16LE(dt.time,10);lh.writeUInt16LE(dt.date,12);lh.writeUInt32LE(crc,14);lh.writeUInt32LE(data.length,18);lh.writeUInt32LE(data.length,22);lh.writeUInt16LE(name.length,26);lh.writeUInt16LE(0,28);
    yield lh; yield name; yield data;
    const ch=Buffer.alloc(46);ch.writeUInt32LE(0x02014b50,0);ch.writeUInt16LE(20,4);ch.writeUInt16LE(20,6);ch.writeUInt16LE(0x0800,8);ch.writeUInt16LE(0,10);ch.writeUInt16LE(dt.time,12);ch.writeUInt16LE(dt.date,14);ch.writeUInt32LE(crc,16);ch.writeUInt32LE(data.length,20);ch.writeUInt32LE(data.length,24);ch.writeUInt16LE(name.length,28);ch.writeUInt16LE(0,30);ch.writeUInt16LE(0,32);ch.writeUInt16LE(0,34);ch.writeUInt16LE(0,36);ch.writeUInt32LE(0,38);ch.writeUInt32LE(offset,42);
    central.push(ch,name); offset+=lh.length+name.length+data.length;
  }
  const cd=Buffer.concat(central);const eocd=Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(0,4);eocd.writeUInt16LE(0,6);eocd.writeUInt16LE(entries.length,8);eocd.writeUInt16LE(entries.length,10);eocd.writeUInt32LE(cd.length,12);eocd.writeUInt32LE(offset,16);eocd.writeUInt16LE(0,20);
  yield cd; yield eocd;
}
function zipSafe(s){return String(s==null?'':s).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+/,'').slice(0,100)||'file';}
export function csvCell(s){const v=String(s==null?'':s);return /[",\n\r]/.test(v)?('"'+v.replace(/"/g,'""')+'"'):v;}

function uniqueName(used,folder,base){
  let file=folder+'/'+base, i=1;
  const ext=path.extname(base);
  while(used.has(file.toLowerCase()))file=folder+'/'+base.slice(0,base.length-ext.length)+'-'+(i++)+ext;
  used.add(file.toLowerCase());
  return file;
}

import {readWork,classroomMetrics} from './metrics.mjs';

export function homeworkPack(state,dir,task,student,scope){
  const {current,work}=readWork(state,scope);
  const entries=[], used=new Set();
  const rows=[['姓名','尾号','任务','文件','字节','提交时间','状态','包内路径']];
  let skipped=0;
  for(const [k,sub] of Object.entries(state.submissions||{})){
    const [sk,tk]=k.split('||');
    if((task&&tk!==task)||(student&&sk!==student)||(work.scope!=='all'&&!current.has(tk)))continue;
    const st=state.students[sk]||{};
    const nm=st.name||sk.split('|')[0]||'学员', tail=st.tail||sk.split('|')[1]||'';
    const folder=zipSafe(nm+'-'+tail)+'/'+zipSafe(tk), files=sub.files||[];
    // When there are attachments, text contains a machine excerpt, not the author's note.
    const body=[sub.note,!files.length?sub.text:'',sub.q1,sub.q2,sub.q3].filter(Boolean).join('\n\n');
    if(body){
      const data=Buffer.from(body,'utf8'), name=uniqueName(used,folder,'作业正文.txt');
      entries.push({data,name,size:data.length});
      rows.push([nm,tail,tk,'作业正文.txt',data.length,sub.at||'','学员正文',name]);
    }
    for(const f of files){
      const fp=path.join(dir(sub,sk),String(f.path||''));
      const stat=fs.statSync(fp,{throwIfNoEntry:false}), label=f.name||'附件';
      if(!stat?.isFile()){
        skipped++;
        rows.push([nm,tail,tk,label,'',sub.at||f.at||'','原件未找到','']);
        continue;
      }
      const name=uniqueName(used,folder,zipSafe(label));
      entries.push({name,path:fp,size:stat.size});
      rows.push([nm,tail,tk,label,stat.size,sub.at||f.at||'','附件',name]);
    }
  }
  const manifest=Buffer.from('\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n');
  entries.unshift({name:'_提交清单.csv',data:manifest,size:manifest.length});
  const length=entries.reduce((n,e)=>n+e.size+76+2*Buffer.byteLength(e.name),22);
  if(entries.length>=65535||length>=0xffffffff)throw Object.assign(Error('作业包超过 ZIP 容量，请按任务分批下载'),{status:413});
  return {length,count:entries.length-1,skipped,send:res=>pipeline(makeZip(entries),res)};
}

export function classCSV(state,scope){
  const {members,work,records}=classroomMetrics(state,scope);
  const grades=new Map(records.map(r=>[r.key,r]));
  const rows=[['姓名','尾号','小组','投票','抢答','作业数','已评份数','待评份数','已评作业合计','本次考试','考试得分','试卷满分',
    '作业范围','个人积分','小组表现分','小组作业合计','小组积分',...work.byTask.flatMap(t=>{
      const label=t.id+' '+t.title+' 第'+t.versionNo+'版';
      return [label+' 得分',label+' 满分',label+' 得分率'];
    })]];
  for(const [k,s] of Object.entries(state.students)){
    const g=members.get(k),a=state.quiz?.answers?.[k];
    const breakdown=work.byTask.flatMap(t=>{
      const r=grades.get(k+'||'+t.id);
      return r?[r.scored?r.total:'待评',r.max??'',r.rate==null?'':r.rate+'%']:['','',''];
    });
    rows.push([s.name,s.tail,s.group||'',s.votes||0,s.buzzes||0,g.hwCount,g.hwGraded,g.hwCount-g.hwGraded,g.hwGraded?g.hwScore:'',
      a?(a.pending?'待阅卷':'已评分'):(state.quiz?.paper?'未交卷':'未开考'),g.quizScore??'',a?.total??'',
      work.scope==='all'?'全部轮次':'当前任务',g.individualScore,g.groupPerf??'',g.groupHomework??'',g.groupScore??'',...breakdown]);
  }
  return '\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
