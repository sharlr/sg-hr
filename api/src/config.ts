export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  role: (process.env.PROCESS_ROLE || 'api') as 'api' | 'worker' | 'test',
  controlDbUrl: process.env.CONTROL_DATABASE_URL || '',
  pgHost: process.env.PG_HOST || 'postgres',
  pgPort: parseInt(process.env.PG_PORT || '5432', 10),
  pgUser: process.env.PG_USER || 's3admin',
  pgPassword: process.env.PG_PASSWORD || '',
  tenantDbPrefix: process.env.TENANT_DB_PREFIX || 's3_t_',
  tenantConnLimit: parseInt(process.env.TENANT_CONNECTION_LIMIT || '5', 10),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtTtl: process.env.JWT_TTL || '8h',
  redisUrl: process.env.REDIS_URL || 'redis://redis:6379',
  platformToken: process.env.PLATFORM_ADMIN_TOKEN || '',
  demoTenant: (process.env.DEMO_TENANT || 'true') === 'true',
  demoPassword: process.env.DEMO_PASSWORD || 'Demo@2026!',
  filesDir: process.env.FILES_DIR || '/data/files',
  timezone: process.env.APP_TIMEZONE || 'Africa/Djibouti',
};

export function tenantDbUrl(dbName: string): string {
  const u = encodeURIComponent(config.pgUser);
  const p = encodeURIComponent(config.pgPassword);
  return `postgresql://${u}:${p}@${config.pgHost}:${config.pgPort}/${dbName}?connection_limit=${config.tenantConnLimit}&pool_timeout=20`;
}

export function assertConfig() {
  const missing = ['CONTROL_DATABASE_URL', 'PG_PASSWORD', 'JWT_SECRET'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
}
