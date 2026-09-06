import { DatabaseSync, backup } from 'node:sqlite';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
const source=process.env.DB_PATH||'/data/mouselab.sqlite';
const target=process.argv[2];
if(!target)throw new Error('Usage: node server/backup.mjs /data/backup-YYYY-MM-DD.sqlite');
if(resolve(target)===resolve(source))throw new Error('Backup target must differ from the live database.');
try{await access(target);throw new Error('Backup target already exists. Choose a new filename.');}catch(e){if(e.code!=='ENOENT')throw e;}
const db=new DatabaseSync(source,{readOnly:true});
try{await backup(db,target);console.log('Database backup completed.');}finally{db.close();}
