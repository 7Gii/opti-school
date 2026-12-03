import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';

import { closeRedis } from '../common/redis.js';
import { invitePlatformUser } from '../modules/atlas-auth/atlas-auth.service.js';
import { checkStorage } from '../modules/files/storage-check.js';
import { listSchools } from '../modules/schools/school.repository.js';
import { closePool } from './pool.js';
import { withPublic } from './tenant.js';

// Operations tool (npm run admin -- <command>, or node dist/db/admin-cli.js on Dokku).
const [command, ...rest] = process.argv.slice(2);

try {
  switch (command) {
    case 'list-schools': {
      const schools = await withPublic((db) => listSchools(db));
      for (const school of schools) console.log(`${school.code}\t${school.status}\t${school.name}`);
      break;
    }
    case 'create-platform-user': {
      const { values } = parseArgs({
        args: rest,
        options: {
          email: { type: 'string' },
          'first-name': { type: 'string' },
          'last-name': { type: 'string' },
        },
      });
      if (!values.email || !values['first-name'] || !values['last-name'])
        throw new Error('--email, --first-name and --last-name are required');
      const user = await invitePlatformUser(
        { email: values.email, firstName: values['first-name'], lastName: values['last-name'] },
        { correlationId: `admin-cli-${randomUUID()}` },
      );
      console.log(`Atlas operator ${user.platformUserId} invited: the link was sent by e-mail`);
      break;
    }
    case 'storage-check': {
      const check = await checkStorage('_platform');
      for (const step of check.steps) console.log(`${step.ok ? 'OK  ' : 'FAIL'} ${step.step}`);
      console.log(`Storage (${check.driver}): ${check.ok ? 'ready' : 'not ready, see the logs'}`);
      if (!check.ok) process.exitCode = 1;
      break;
    }
    default:
      console.log(
        'Usage: admin-cli <command>\n' +
          '  list-schools            code, status and name of every school\n' +
          '  create-platform-user    --email --first-name --last-name: invites an Atlas operator\n' +
          '  storage-check           configuration, access, write and read of the storage',
      );
      process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error('Command failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([closePool(), closeRedis()]);
}
