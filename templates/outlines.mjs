// Both generation paths require a titled outline, at least one page,
// and usable points on every page. Never label unstructured text as a lesson.
export function outline(text){
  const lines=String(text||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const title=/^#\s+(.+)$/.exec(lines.shift()||'')?.[1];
  if(!title||title.length>160)return null;
  const sections=[{type:'cover',title,text:''}];
  let current;
  for(const line of lines){
    if(/^##\s+/.test(line)){
      if(current&&!current.items.length)return null;
      const heading=line.replace(/^##\s+/,'');
      if(heading.length>160||sections.length>80)return null;
      current={type:'bullets',title:heading,items:[]};
      sections.push(current);
    }else if(current&&/^[-*]\s+/.test(line)){
      current.items.push(line.replace(/^[-*]\s+/,''));
    }else return null;
  }
  return current?.items.length?{title,sections}:null;
}

export function originalPages(content,title='原文排版'){
  const sections=[{type:'cover',title,text:'按原文分页，未采用模型大纲'}];
  const lines=String(content).trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const paragraphs=[];
  for(const line of lines){
    const chars=Array.from(line);
    for(let i=0;i<chars.length;i+=140)paragraphs.push(chars.slice(i,i+140).join(''));
  }
  let index=0;
  while(index<paragraphs.length){
    const items=[];let size=0;
    while(index<paragraphs.length&&items.length<6&&size+paragraphs[index].length<=480){
      items.push(paragraphs[index]);size+=paragraphs[index++].length;
    }
    sections.push({type:'bullets',title:'原文 · '+sections.length,items});
  }
  return {title,sections};
}
