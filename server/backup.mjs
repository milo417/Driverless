import { DatabaseSync, backup } from 'node:sqlite';
import { access, chmod, link, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
const source=process.env.DB_PATH||'/data/mouselab.sqlite';
const target=process.argv[2];
if(!target)throw new Error('Usage: node server/backup.mjs /data/backup-YYYY-MM-DD.sqlite');
if(resolve(target)===resolve(source))throw new Error('Backup target must differ from the live database.');
try{await access(target);throw new Error('Backup target already exists. Choose a new filename.');}catch(e){if(e.code!=='ENOENT')throw e;}
const db=new DatabaseSync(source,{readOnly:true});
let temporaryDirectory;
try {
  temporaryDirectory=await mkdtemp(join(dirname(resolve(target)),'.driverless-backup-'));
  const completed=join(temporaryDirectory,'backup.sqlite');
  await backup(db,completed);
  await chmod(completed,0o600);
  // Publish only complete bytes. link() atomically refuses a destination that
  // appeared after access(); rename() would overwrite that concurrent file.
  await link(completed,target);
  console.log('Database backup completed.');
} finally {
  try { db.close(); }
  finally { if(temporaryDirectory)await rm(temporaryDirectory,{recursive:true,force:true}); }
}
