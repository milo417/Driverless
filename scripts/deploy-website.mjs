import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

const {file,release}=JSON.parse(await readFile('outputs/latest-website-release.json','utf8'));
if (!/^website-[0-9TZ]+$/.test(release)) throw new Error('Invalid website release name');
if (resolve(file)!==resolve('outputs',`${release}.tgz`)) throw new Error('Website archive must be in outputs');
const host=process.env.MOUSELAB_SSH_HOST||'CX23';
function run(command,args,input) {
  const result=spawnSync(command,args,{stdio:input?['pipe','inherit','inherit']:'inherit',...(input?{input}: {})});
  if(result.status!==0) throw new Error(`${command} failed (${result.status})`);
}
// Only the website runtime archive and two small ingress modules cross SSH.
run('scp',['-o','BatchMode=yes','-q',file,`${host}:/tmp/${release}.tgz`]);
for (const name of ['vps.mjs','website-proxy.mjs']) run('scp',['-o','BatchMode=yes','-q',`server/${name}`,`${host}:/tmp/${release}-${name}`]);
run('scp',['-o','BatchMode=yes','-q','deployment/mouselab-website.service',`${host}:/tmp/${release}.service`]);
run('ssh',['-o','BatchMode=yes',host,'bash -s'],String.raw`set -eu
release='${release}'
previous_api=$(readlink /opt/mouselab/current)
previous_web=$(readlink /opt/mouselab/website-current || true)
backup=/tmp/$release-rollback
install -d -m 700 "$backup"
if [ -f /etc/systemd/system/mouselab-api.service.d/website.conf ]; then cp /etc/systemd/system/mouselab-api.service.d/website.conf "$backup/website.conf"; fi
if [ -f /etc/systemd/system/mouselab-website.service ]; then cp /etc/systemd/system/mouselab-website.service "$backup/website.service"; fi
if [ -f /etc/mouselab/website.env ]; then cp /etc/mouselab/website.env "$backup/website.env"; fi
rollback() {
  set +e
  ln -sfn "$previous_api" /opt/mouselab/current
  if [ -n "$previous_web" ]; then ln -sfn "$previous_web" /opt/mouselab/website-current; else rm -f /opt/mouselab/website-current; fi
  if [ -f "$backup/website.conf" ]; then cp "$backup/website.conf" /etc/systemd/system/mouselab-api.service.d/website.conf; else rm -f /etc/systemd/system/mouselab-api.service.d/website.conf; fi
  if [ -f "$backup/website.env" ]; then cp "$backup/website.env" /etc/mouselab/website.env; else rm -f /etc/mouselab/website.env; fi
  if [ -f "$backup/website.service" ]; then cp "$backup/website.service" /etc/systemd/system/mouselab-website.service; fi
  systemctl daemon-reload
  systemctl restart mouselab-api
  if [ -n "$previous_web" ]; then systemctl restart mouselab-website; else systemctl disable --now mouselab-website; rm -f /etc/systemd/system/mouselab-website.service; systemctl daemon-reload; fi
}
trap 'rollback; exit 1' ERR
install -d /opt/mouselab/website-releases/$release
tar --no-same-owner -xzf /tmp/$release.tgz -C /opt/mouselab/website-releases/$release
chown -R root:mouselab /opt/mouselab/website-releases/$release
chmod -R o-rwx /opt/mouselab/website-releases/$release
set -a
. /etc/mouselab/api.env
set +a
node --input-type=module <<'NODE'
import {writeFileSync,chmodSync} from 'node:fs';
const values={PUBLIC_ORIGIN:process.env.PUBLIC_ORIGIN,ORIGIN_SHARED_SECRET:process.env.ORIGIN_SHARED_SECRET,BACKEND_ORIGIN:'http://127.0.0.1:3000',HOST:'127.0.0.1',PORT:'3001'};
if(!values.ORIGIN_SHARED_SECRET||values.ORIGIN_SHARED_SECRET.length<32) throw new Error('Origin credential is missing');
writeFileSync('/etc/mouselab/website.env',Object.entries(values).map(([key,value])=>key+'='+JSON.stringify(value)).join('\n')+'\n',{mode:0o640});
chmodSync('/etc/mouselab/website.env',0o640);
NODE
chown root:mouselab /etc/mouselab/website.env
install -m 644 /tmp/$release.service /etc/systemd/system/mouselab-website.service
ln -sfn /opt/mouselab/website-releases/$release /opt/mouselab/website-current
systemctl daemon-reload
systemctl enable --now mouselab-website
systemctl restart mouselab-website
node --input-type=module <<'NODE'
for(let attempt=0;attempt<20;attempt++) {
  try {const r=await fetch('http://127.0.0.1:3001/',{headers:{'x-mouselab-origin-token':process.env.ORIGIN_SHARED_SECRET}});if(r.ok&&(await r.text()).includes('Driverless')){console.log('VPS website renders HTML');process.exit(0);}} catch {}
  await new Promise(resolve=>setTimeout(resolve,500));
}
throw new Error('Website startup failed');
NODE
# Preserve the installed API dependencies and data. Only add the page ingress;
# no database migration, catalog import or credential changes are performed.
gateway=/opt/mouselab/releases/gateway-$release
cp -a "$previous_api" "$gateway"
install -o root -g mouselab -m 640 /tmp/$release-vps.mjs "$gateway/server/vps.mjs"
install -o root -g mouselab -m 640 /tmp/$release-website-proxy.mjs "$gateway/server/website-proxy.mjs"
install -d /etc/systemd/system/mouselab-api.service.d
printf '%s\n' '[Service]' 'Environment=WEBSITE_ORIGIN=http://127.0.0.1:3001' > /etc/systemd/system/mouselab-api.service.d/website.conf
ln -sfn "$gateway" /opt/mouselab/current
systemctl daemon-reload
systemctl restart mouselab-api
node --input-type=module <<'NODE'
for(let attempt=0;attempt<20;attempt++) {
  try {
    const headers={'x-mouselab-origin-token':process.env.ORIGIN_SHARED_SECRET};
    const health=await fetch('http://127.0.0.1:3000/api/v1/health',{headers});
    const page=await fetch('http://127.0.0.1:3000/support',{headers});
    if(health.ok&&page.ok&&(await page.text()).includes('compatibility-record')){console.log('API and server-rendered catalog healthy');process.exit(0);}
  } catch {}
  await new Promise(resolve=>setTimeout(resolve,500));
}
throw new Error('Private website ingress failed');
NODE
trap - ERR
printf '%s\n' "$release"
`);
console.log('VPS website ready. Publish the gateway with the matching client assets.');
