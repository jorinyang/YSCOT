// The directory gives a job role. An invitation gives it a scope, never a new job role.
export const roles = ['admin','teacher','assistant','viewer'];
export const assignable = ['assistant','viewer'];
export const instructor = t => ['admin','teacher'].includes(t?.role);
export function roomRole(t,code,meta={}) {
  if(!t?.id)return '';
  if(t.role==='admin')return 'manager';
  if(code==='ROOM0')return '';
  if(t.role==='teacher'&&meta.owner===t.id)return 'manager';
  if(assignable.includes(t.role)&&Array.isArray(meta.collaborators)&&meta.collaborators.includes(t.id))return t.role;
  return '';
}
export function allows(role,action) {
  if(role==='manager')return true;
  if(role==='assistant')return action==='operate'||action==='read';
  if(role==='viewer')return action==='read';
  return false;
}
export function mcpAction(name){
  if(name==='room.list')return 'account';
  if(name==='room.create')return 'instructor';
  if(['homework.download','report.export'].includes(name))return 'export';
  if(['screen.url','room.state'].includes(name))return 'read';
  return 'operate';
}
export function routeAction(p,view) {
  if(p==='/api/rooms')return 'account';
  if(p==='/api/rooms/create')return 'instructor';
  if(p.startsWith('/api/rooms/'))return 'target';
  if(p==='/api/teachers'||p.startsWith('/api/teachers/'))return 'admin';
  if(p.startsWith('/api/dingtalk/'))return 'account';
  if(p==='/api/report')return 'read';
  if(['/api/report.csv','/api/quiz-export.csv','/api/admin/homework/zip','/api/admin/reviews.json'].includes(p))return 'export';
  if(p.startsWith('/api/room/')&&!['/api/room/file','/api/room/asset'].includes(p))return 'manage';
  if(['/api/admin/model','/api/admin/reset','/api/admin/team','/api/admin/package-impact'].includes(p))return 'manage';
  if(p==='/api/admin/state'&&view==='settings')return 'manage';
  if(p.startsWith('/api/admin/')||p==='/api/file'||p==='/api/screen/perf'||p==='/api/screen/tab')return 'operate';
  if(p.startsWith('/api/generate/')||p==='/api/packages/ai')return 'manage';
  if(p.startsWith('/api/package')||p==='/api/extract')return 'instructor';
  return '';
}
export const staffPages=new Set(['/hw-setup','/ops','/admin','/grader','/shell','/teachers','/packages','/report',
  '/remote','/package-edit','/room','/home','/room-setup']);
export function pageAction(page){
  if(page==='/teachers')return 'admin';
  if(['/packages','/shell','/package-edit'].includes(page))return 'instructor';
  if(['/home','/room'].includes(page))return 'account';
  if(page==='/room-setup')return 'manage';
  if(page==='/report')return 'read';
  return 'operate';
}
export function granted(t,action,getRoomRole){
  if(action==='account'||action==='target')return !!t;
  if(action==='admin')return t?.role==='admin';
  if(action==='instructor')return instructor(t);
  return !!t&&allows(getRoomRole(),action);
}
