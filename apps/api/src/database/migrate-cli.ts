import 'dotenv/config';
import { migrate } from './migrate';

const owner = process.env.MIGRATION_DATABASE_URL;
const app = process.env.DATABASE_URL;
if (!owner || !app) {
  console.error('MIGRATION_DATABASE_URL and DATABASE_URL are required');
  process.exit(1);
}
migrate(owner, app)
  .then((applied) => console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database up to date'))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
