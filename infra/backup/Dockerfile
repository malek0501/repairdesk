# Backup / restore tooling. Same Postgres major version as the database, so pg_dump/pg_restore always match.
FROM postgres:17

# age: modern file encryption (public-key; the server only ever holds the PUBLIC key, so a stolen server
#      cannot decrypt old backups). rclone: optional off-site copy to any provider (SFTP, S3, ...).
RUN apt-get update \
 && apt-get install -y --no-install-recommends age rclone curl ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /backups && chown postgres:postgres /backups

COPY infra/backup/backup.sh infra/backup/entrypoint.sh infra/backup/healthcheck.sh infra/backup/restore-test.sh infra/backup/restore.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/backup.sh /usr/local/bin/entrypoint.sh /usr/local/bin/healthcheck.sh /usr/local/bin/restore-test.sh /usr/local/bin/restore.sh

USER postgres
ENTRYPOINT ["entrypoint.sh"]
