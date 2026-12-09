import { spawnSync } from 'node:child_process';
for (const command of ['python3','python']) {
  const probe=spawnSync(command,['--version']);
  if(probe.error?.code==='ENOENT')continue;
  const result=spawnSync(command,['-m','unittest','discover','-s','tests','-p','test_*.py'],{stdio:'inherit'});
  process.exit(result.status ?? 1);
}
console.error('Python 3 is required. Install python3 to run the subtitle tests.');process.exit(1);
