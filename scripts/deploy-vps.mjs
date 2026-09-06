import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const {file,release}=JSON.parse(await readFile('outputs/latest-api-release.json','utf8'));
if(!/^api-[0-9TZ]+$/.test(release))throw new Error('Invalid release name');
const host=process.env.MOUSELAB_SSH_HOST||'CX23';
function run(cmd,args,opts={}){const r=spawnSync(cmd,args,{stdio:opts.input ? ['pipe','inherit','inherit'] : 'inherit',...opts});if(r.status)process.exit(r.status);}
run('scp',['-q',file,`${host}:/tmp/${release}.tgz`]);
const script=`set -eu
install -d /opt/mouselab/releases/${release}
tar --no-same-owner -xzf /tmp/${release}.tgz -C /opt/mouselab/releases/${release}
chown -R root:mouselab /opt/mouselab/releases/${release}
chmod -R o-rwx /opt/mouselab/releases/${release}
set -a
. /etc/mouselab/api.env
set +a
cd /opt/mouselab/releases/${release}
runuser -u mouselab --preserve-environment -- node server/import-compatibility.mjs data/upstream/openmouse-catalog.json
runuser -u mouselab --preserve-environment -- node server/import-compatibility.mjs data/upstream/vendor-catalog.json
previous=$(readlink /opt/mouselab/current || true)
ln -sfn /opt/mouselab/releases/${release} /opt/mouselab/current
systemctl enable --now mouselab-api
systemctl restart mouselab-api
if ! node --input-type=module -e 'for(let i=0;i<12;i++){try{const r=await fetch("http://127.0.0.1:3000/api/v1/health",{headers:{"x-mouselab-origin-token":process.env.ORIGIN_SHARED_SECRET}});if(r.ok){console.log("API healthy");process.exit(0);}}catch{}await new Promise(r=>setTimeout(r,500));}process.exit(1);'; then
  if [ -n "$previous" ]; then ln -sfn "$previous" /opt/mouselab/current; systemctl restart mouselab-api; fi
  exit 1
fi
printf '%s\\n' '${release}'
`;
run('ssh',['-o','BatchMode=yes',host,'bash -s'],{input:script});
