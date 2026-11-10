// Loaded before every test file (jest setupFiles) and by global-setup.
// Tests use a separate database so they never touch dev data.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-secret-test-secret-test-secret-123456';
process.env.DATA_ENCRYPTION_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
process.env.DATABASE_URL ??= 'postgres://repairdesk_app_test:app_test_password@localhost:5432/repairdesk_test';
process.env.MIGRATION_DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/repairdesk_test';
process.env.NOTIFY_DRIVER = 'console';
process.env.NOTIFICATIONS_WORKER_ENABLED = 'false'; // tests drive the worker explicitly
