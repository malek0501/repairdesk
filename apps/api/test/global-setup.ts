import './env';
import { migrate } from '../src/database/migrate';

export default async function globalSetup() {
  await migrate(process.env.MIGRATION_DATABASE_URL!, process.env.DATABASE_URL!);
}
