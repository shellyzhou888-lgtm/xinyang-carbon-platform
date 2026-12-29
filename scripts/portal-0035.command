#!/bin/zsh
# 仅由管理员在自己的 Mac 终端执行。密码由 psql 在终端无回显读取。
set -eu
cd "${0:A:h}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v psql >/dev/null
node scripts/start-db-tunnel.mjs --background --if-needed
print '将核对 greensystem 正式库 0034 和万华绑定，并在单一事务内执行 0035。'
print '请输入 postgres 数据库管理员密码。输入时终端不会显示字符。'
psql -X -W -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 15432 -U postgres -d greensystem <<'SQL'
DO $guard$
BEGIN
 IF current_database() <> 'greensystem' OR current_user <> 'postgres'
   OR (SELECT max(version) FROM audit.schema_migration) IS DISTINCT FROM '0034'
   OR to_regnamespace('portal') IS NOT NULL
   OR NOT EXISTS (SELECT 1 FROM core.enterprise_directory d JOIN core.org_node n USING(node_id)
                  WHERE d.entry_id='WANHUA' AND n.code='E_WANHUA' AND n.is_active)
 THEN RAISE EXCEPTION '目标库、版本或万华绑定不符，已停止';
 END IF;
END $guard$;
\i database/migrations/0035_portal.sql
SELECT current_database(),max(version) FROM audit.schema_migration;
SELECT count(*) AS active_enterprises FROM portal.members WHERE node_type='enterprise' AND is_active;
SQL
print '数据库迁移已完成。终端未保存密码。'
